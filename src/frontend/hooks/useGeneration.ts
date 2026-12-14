import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet, apiPost } from "../utils/api";

export interface GenerationStatus {
  step: string | null;
  stepLabel: string | null;
  details: string[];
  waitingOnAi: boolean;
  stepStartedAt: string | null;
  startedAt: string | null;
  updatedAt: string | null;
  averageDurationSeconds: number | null;
  cancelRequested: boolean;
  stuck: boolean;
}

const INITIAL_STATUS: GenerationStatus = {
  step: null,
  stepLabel: null,
  details: [],
  waitingOnAi: false,
  stepStartedAt: null,
  startedAt: null,
  updatedAt: null,
  averageDurationSeconds: null,
  cancelRequested: false,
  stuck: false,
};

export type GenerationOutcome =
  | { kind: "added"; addedPieces: number }
  | { kind: "no_new_content"; reason: string }
  | { kind: "failed"; reason: string };

export interface UseGenerationResult {
  generating: boolean;
  cancelling: boolean;
  status: GenerationStatus;
  generate: () => Promise<void>;
  cancel: () => Promise<void>;
  forceReset: () => Promise<void>;
  /**
   * Outcome of the most recent completed run. Consumers should clear
   * this with `clearOutcome()` once they've surfaced it (toast, etc.)
   * so the same outcome doesn't fire twice.
   */
  lastOutcome: GenerationOutcome | null;
  lastFailure: string | null;
  clearOutcome: () => void;
  /**
   * Bumps each time a run completes (success or failure). Consumers
   * (e.g. the feed) watch this to refetch their data after generation.
   */
  completionTick: number;
}

interface RunResult {
  status: string;
  reason?: string | null;
  addedPieces?: number | null;
}

interface StatusResponse extends RunResult {
  step: string | null;
  stepLabel: string | null;
  details: string[];
  waitingOnAi: boolean;
  stepStartedAt: string | null;
  startedAt: string | null;
  updatedAt?: string | null;
  averageDurationSeconds: number | null;
  cancelRequested?: boolean;
  stuck?: boolean;
}

/**
 * Generation lifecycle hook, decoupled from any specific briefing
 * date. Owns "kick off a run / poll its status / surface its outcome".
 *
 * Why this is separate from `useBriefing(date)`: generation always
 * acts on the user's *today*, regardless of which briefing the user
 * happens to be looking at. Tying generation to a date hook lets you
 * view May 10 and accidentally regenerate May 12 — which was the
 * "refresh wiped my content" bug.
 */
export function useGeneration(): UseGenerationResult {
  const [generating, setGenerating] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [status, setStatus] = useState<GenerationStatus>(INITIAL_STATUS);
  const [lastOutcome, setLastOutcome] = useState<GenerationOutcome | null>(null);
  const [completionTick, setCompletionTick] = useState(0);
  // The POST and a poll can finish in either order. Scope both to one
  // attempt so late responses cannot complete a second run or reset it.
  const active = useRef<{ observed: boolean; disconnected: boolean; misses: number } | null>(null);
  const [lastFailure, setLastFailure] = useState<string | null>(null);

  const finish = useCallback((result: RunResult) => {
    if (!active.current) return;
    active.current = null;
    setGenerating(false);
    setCancelling(false);
    setStatus(INITIAL_STATUS);
    const reason = result.reason ?? "unknown";
    if (result.status === "failed") {
      if (reason !== "cancelled") setLastFailure(reason);
      setLastOutcome({ kind: "failed", reason });
    } else if (result.addedPieces) {
      setLastOutcome({ kind: "added", addedPieces: result.addedPieces });
    } else {
      setLastOutcome({ kind: "no_new_content", reason: result.reason ?? "no_candidates" });
    }
    setCompletionTick((t) => t + 1);
  }, []);

  const pollStatus = useCallback(async () => {
    const attempt = active.current;
    if (!attempt) return;
    try {
      const s = await apiGet<StatusResponse>("/api/briefing/status");
      if (attempt !== active.current) return;
      if (s.status !== "generating") {
        // An idle response may predate the POST. Once the stream has
        // broken, check the server again before reporting a lost request.
        if (attempt.observed) finish(s);
        else if (attempt.disconnected && ++attempt.misses >= 2) {
          finish({ status: "failed", reason: "connection_lost" });
        }
        return;
      }
      attempt.observed = true;
      attempt.misses = 0;
      setStatus({
        step: s.step,
        stepLabel: s.stepLabel,
        details: s.details ?? [],
        waitingOnAi: s.waitingOnAi ?? false,
        stepStartedAt: s.stepStartedAt ?? null,
        startedAt: s.startedAt ?? null,
        updatedAt: s.updatedAt ?? null,
        averageDurationSeconds: s.averageDurationSeconds ?? null,
        cancelRequested: s.cancelRequested ?? false,
        stuck: s.stuck ?? false,
      });
    } catch {
      if (attempt === active.current && attempt.disconnected && ++attempt.misses >= 3) {
        finish({ status: "failed", reason: "connection_lost" });
      }
    }
  }, [finish]);

  useEffect(() => {
    if (!generating) return;
    const timer = setInterval(pollStatus, 2000);
    void pollStatus();
    return () => clearInterval(timer);
  }, [generating, pollStatus]);

  useEffect(() => {
    let cancelled = false;
    apiGet<RunResult>("/api/briefing/status")
      .then((s) => {
        if (cancelled || active.current) return;
        if (s.status === "generating") {
          active.current = { observed: true, disconnected: false, misses: 0 };
          setGenerating(true);
        } else if (s.status === "failed" && s.reason !== "cancelled") {
          setLastFailure(s.reason ?? "unknown");
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      active.current = null;
    };
  }, []);

  const generate = useCallback(async () => {
    if (active.current) return;
    const attempt = { observed: false, disconnected: false, misses: 0 };
    active.current = attempt;
    setLastFailure(null);
    setGenerating(true);
    try {
      const result = await apiPost<RunResult>("/api/briefing/generate");
      if (attempt !== active.current) return;
      // A complete stream is authoritative even if no poll ever saw
      // "generating". A 202 means another request already owns this run.
      if (result.status !== "generating") return finish(result);
      attempt.observed = true;
      attempt.disconnected = true;
      await pollStatus();
    } catch {
      if (attempt !== active.current) return;
      attempt.disconnected = true;
      await pollStatus();
    }
  }, [finish, pollStatus]);

  const cancel = useCallback(async () => {
    setCancelling(true);
    setStatus((prev) => ({ ...prev, cancelRequested: true }));
    try {
      await apiPost("/api/briefing/cancel");
    } catch {
      setCancelling(false);
      setStatus((prev) => ({ ...prev, cancelRequested: false }));
    }
  }, []);

  const forceReset = useCallback(async () => {
    setCancelling(true);
    try {
      await apiPost("/api/briefing/reset");
      setGenerating(false);
      setCancelling(false);
      setStatus(INITIAL_STATUS);
      active.current = null;
      setLastFailure(null);
      setLastOutcome(null);
    } catch {
      setCancelling(false);
    }
  }, []);

  const clearOutcome = useCallback(() => setLastOutcome(null), []);

  return {
    generating,
    cancelling,
    status,
    generate,
    cancel,
    forceReset,
    lastOutcome,
    lastFailure,
    clearOutcome,
    completionTick,
  };
}
