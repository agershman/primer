import { Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import type { ReaderUsage } from "../../shared/reader-sources";
import { apiGet, apiPatch } from "../utils/api";

type Props = { onPaused: (paused: boolean) => void };
export function Usage({ onPaused }: Props) {
  const [data, setData] = useState<ReaderUsage>();
  const [error, setError] = useState("");
  const ready = !!data;
  const { hash } = useLocation();
  useEffect(() => {
    if ((ready || error) && hash === "#ai-usage") document.getElementById("ai-usage")?.scrollIntoView();
  }, [ready, hash, error]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    apiGet<ReaderUsage>("/reader/usage")
      .then((result) => {
        if (!active) return;
        setData(result);
        onPaused(result.paused);
      })
      .catch(() => {
        if (active) setError("Couldn’t load this month’s estimate. Reload to check the current limits.");
      });
    return () => {
      active = false;
    };
  }, [onPaused]);

  async function change(patch: { paused: boolean } | { limit: number }) {
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const result = await apiPatch<ReaderUsage>("/reader/usage", patch);
      setData(result);
      onPaused(result.paused);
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
          <p>
            {data.paused
              ? "Cloud AI is paused. You can still read, take notes and review."
              : data.estimated >= data.limit
                ? "Your monthly limit has been reached. You can still read, take notes and review."
                : "Pause new research, cloud narration and file conversions. Requests in progress may finish."}
          </p>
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
            {data.research} of {data.researchLimit} research attempts used today. Manual and scheduled lessons share
            this limit. It resets at 00:00 UTC.
          </p>
          {data.neuronLimit && (
            <small>
              About {data.neurons?.toLocaleString()} of {data.neuronLimit.toLocaleString()} AI neurons allocated today.
              Lessons, deeper reading, art, narration and imports share this allowance.
            </small>
          )}
          {data.held > 0 && (
            <small>Includes ${data.held.toFixed(3)} reserved for requests in progress or missing usage reports.</small>
          )}
          <small>
            Primer reserves costs before each request. Estimates exclude free allowances. Daily limits reset at midnight
            UTC and the monthly limit resets on the first.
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
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
