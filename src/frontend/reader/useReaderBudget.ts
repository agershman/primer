import { useCallback, useEffect, useRef, useState } from "react";
import { researchBlock } from "../../shared/reader-limits";
import type { ReaderUsage } from "../../shared/reader-sources";
import { apiGet } from "../utils/api";

export function localReset(usage: ReaderUsage) {
  if (!usage.resetsAt) return "00:00 UTC";
  return new Date(usage.resetsAt).toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

// Keep the controls and the explanation on the same snapshot. Only the
// Worker can admit work. Refreshing here never starts a new inference.
export function useReaderBudget(initial?: ReaderUsage) {
  const [latest, setLatest] = useState<ReaderUsage>();
  const [stale, setStale] = useState(false);
  const sequence = useRef(0);
  const usage = latest ?? initial;
  const update = useCallback((result: ReaderUsage) => {
    sequence.current++;
    setLatest(result);
    setStale(false);
  }, []);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const result = await apiGet<ReaderUsage>("/reader/usage");
      if (request === sequence.current) update(result);
      return result;
    } catch {
      if (request === sequence.current) setStale(true);
    }
  }, [update]);
  useEffect(() => {
    if (!usage?.resetsAt) return;
    const wake = () => {
      if (!document.hidden) void refresh();
    };
    const delay = Date.parse(usage.resetsAt) - Date.now();
    // Give D1 time to cross midnight, even if the device clock runs fast.
    const timer = window.setTimeout(wake, delay > 0 ? delay + 1000 : 60000);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [usage, refresh]);
  const block = usage && researchBlock(usage) ? researchBlock(usage, localReset(usage)) : undefined;
  return { usage, stale, update, refresh, block };
}
