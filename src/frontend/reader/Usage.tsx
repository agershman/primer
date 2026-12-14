import { Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import type { ReaderUsage } from "../../shared/reader-sources";
import { apiPatch } from "../utils/api";
import { localReset } from "./useReaderBudget";
import { useResearch } from "./useResearch";

export function Usage() {
  const {
    budget: { usage: data, stale, refresh, update, block },
  } = useResearch();
  const [error, setError] = useState("");
  const ready = !!data;
  const { hash } = useLocation();
  useEffect(() => {
    if ((ready || stale || error) && hash === "#ai-usage") document.getElementById("ai-usage")?.scrollIntoView();
  }, [ready, hash, error, stale]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function change(patch: { paused: boolean } | { limit: number }) {
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const result = await apiPatch<ReaderUsage>("/reader/usage", patch);
      update(result);
      setMessage(
        "limit" in patch
          ? "Monthly limit saved."
          : result.paused
            ? "Cloud AI paused."
            : "Cloud AI resumed. Your limits still apply.",
      );
    } catch {
      setError("Couldn’t confirm that change. Reload to check your settings.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="usage" id="ai-usage">
      <div className="spread">
        <h2>AI usage</h2>
        {data?.canManage && (
          <button type="button" className="under" disabled={saving} onClick={() => change({ paused: !data.paused })}>
            {data.paused ? (
              <>
                <Play /> Resume cloud AI
              </>
            ) : (
              <>
                <Pause /> Pause cloud AI
              </>
            )}
          </button>
        )}
      </div>
      {data && (
        <>
          <p>{block ?? "Cloud AI is on. You can pause new requests here."}</p>
          <div className="budget-summary">
            <div>
              <strong>
                ${data.estimated.toFixed(3)} of ${data.limit.toFixed(2)}
              </strong>
              <small>Estimated this month</small>
            </div>
            <div>
              <strong>
                {data.narrations} of {data.narrationLimit}
              </strong>
              <small>Cloud narrations today</small>
            </div>
          </div>
          <p>
            {data.research} of {data.researchLimit} research attempts used today.{" "}
            {data.researchFailed > 0 && <>{data.researchFailed} failed. </>}
            Manual, scheduled and deeper lessons count, even when they fail.
          </p>
          {data.neuronLimit && (
            <small>
              Primer estimates {data.neurons?.toLocaleString()} of {data.neuronLimit.toLocaleString()} AI neurons used
              today. Cloudflare also counts activity outside Primer toward the account’s free allowance.
            </small>
          )}
          {data.held > 0 && (
            <small>Includes ${data.held.toFixed(3)} reserved for requests in progress or missing usage reports.</small>
          )}
          <small>
            Daily limits reset on {localReset(data)}. The monthly limit resets on the first (UTC). The estimate includes
            free usage. It isn’t a bill.
          </small>
          {data.canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void change({ limit: Number(new FormData(e.currentTarget).get("limit")) });
              }}
            >
              <label htmlFor="limit">Monthly limit in US dollars (up to ${data.maximum})</label>
              <div className="spread">
                <input
                  key={data.limit}
                  name="limit"
                  id="limit"
                  type="number"
                  disabled={saving}
                  required
                  min="0"
                  max={data.maximum}
                  step="0.01"
                  defaultValue={data.limit}
                />
                <button type="submit" className="action" disabled={saving}>
                  Save limit
                </button>
              </div>
            </form>
          )}
        </>
      )}
      <small role="status">{message}</small>
      {stale && (
        <p role="alert">
          Couldn’t refresh usage.{" "}
          <button type="button" className="under" onClick={() => void refresh()}>
            Try again
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
