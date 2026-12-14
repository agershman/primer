import { useEffect, useState } from "react";
import type { ReaderUsage } from "../../shared/reader-sources";
import { apiGet, apiPatch } from "../utils/api";

export function Usage() {
  const [data, setData] = useState<ReaderUsage>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    apiGet<ReaderUsage>("/reader/usage")
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setMessage("Couldn’t load this month’s estimate.");
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <section className="usage">
      <h2>AI usage</h2>
      {data && (
        <>
          <p>
            About ${data.estimated.toFixed(3)} of your ${data.limit.toFixed(2)} monthly limit.
          </p>
          <small>
            Primer estimates model use before free allowances. Your bill can differ. At the limit, new research and
            cloud narration pause. You can keep reading and reviewing.
          </small>
          {data.canManage && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const limit = Number(new FormData(e.currentTarget).get("limit"));
                setSaving(true);
                try {
                  await apiPatch("/reader/usage", { limit });
                  setData({ ...data, limit });
                  setMessage("Monthly limit saved.");
                } catch {
                  setMessage("Couldn’t save the limit. Please try again.");
                } finally {
                  setSaving(false);
                }
              }}
            >
              <label htmlFor="limit">Monthly limit in US dollars</label>
              <div className="spread">
                <input name="limit" id="limit" type="number" required min="0" step="0.01" defaultValue={data.limit} />
                <button type="submit" className="action" disabled={saving}>
                  Save limit
                </button>
              </div>
            </form>
          )}
        </>
      )}
      <small role="status">{message}</small>
    </section>
  );
}
