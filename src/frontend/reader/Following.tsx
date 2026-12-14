import { ArrowRight, ArrowUpRight, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { type Excerpt, isSourceLink, type ReadingSource, type SourceList } from "../../shared/reader-sources";
import { apiDelete, apiGet, apiPatch, apiPost } from "../utils/api";
import type { Draft } from "./Notes";

const path = "/reader/sources";

function Passages({ excerpts, onChoose }: { excerpts: Excerpt[]; onChoose: (draft: Draft) => void }) {
  if (!excerpts.length) return <p>No readable excerpts were found. Check the feed address or try again later.</p>;
  return (
    <div className="excerpts">
      {excerpts.map(({ title, text, url }) => (
        <div key={url || title} className="note">
          <h3>{title}</h3>
          {text.length > title.length && (
            <p>
              {text.slice(title.length).trim().slice(0, 300)}
              {text.length > title.length + 302 ? "…" : ""}
            </p>
          )}
          <div className="source-actions">
            <button type="button" onClick={() => onChoose({ text, source: url ? { url, label: title } : undefined })}>
              Use this passage <ArrowRight />
            </button>
            {url && (
              <a href={url} className="under" target="_blank" rel="noreferrer">
                Original <ArrowUpRight />
              </a>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Following({
  onChoose,
  connect,
  refreshDaily,
}: {
  refreshDaily: () => void;
  connect: () => void;
  onChoose: (draft: Draft) => void;
}) {
  const [list, setList] = useState<SourceList>();
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState<string>();
  const [added, setAdded] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ id: string; excerpts: Excerpt[] }>();
  useEffect(() => {
    let active = true;
    apiGet<SourceList>(path)
      .then((data) => {
        if (active) setList(data);
      })
      .catch(() => {
        if (active) setError("Couldn’t load your sources. Reopen Following to try again.");
      });
    return () => {
      active = false;
    };
  }, []);
  async function change(action: () => Promise<unknown>, conflict = "You already follow this publication.") {
    setBusy(true);
    setAdded("");
    setError("");
    setPreview(undefined);
    try {
      await action();
      refreshDaily();
      setList(await apiGet<SourceList>(path));
    } catch (e) {
      setError(
        String(e).includes("409") ? conflict : "Couldn’t update your sources. Reopen Following to check your list.",
      );
    } finally {
      setChanging(undefined);
      setBusy(false);
    }
  }
  async function show(source: ReadingSource) {
    setAdded("");
    setError("");
    setPreview(undefined);
    if (preview?.id === source.id) return;
    setBusy(true);
    try {
      const result = await apiPost<{ excerpts: Excerpt[] }>(`${path}/${encodeURIComponent(source.id)}/preview`);
      setPreview({ id: source.id, excerpts: result.excerpts });
    } catch {
      setError("Couldn’t read this source. Check its address or try again later.");
    } finally {
      setBusy(false);
    }
  }
  function toggle(source: ReadingSource) {
    if (source.kind === "account")
      return apiPatch("/reader/accounts/" + encodeURIComponent(source.id), { enabled: !source.enabled });
    if (source.kind === "publication")
      return apiPatch(path + "/" + encodeURIComponent(source.id), { enabled: !source.enabled });
    return apiPatch("/reader/connections/" + encodeURIComponent(source.id), { enabled: !source.enabled });
  }
  if (!list) return error ? <p role="alert">{error}</p> : <p role="status">Opening your sources…</p>;
  if (!list.canManage)
    return (
      <p>
        Following is available to the owner of a connected edition. You can still add passages in Notes &amp; links.
      </p>
    );
  return (
    <>
      <div className="spread">
        <h2>Following</h2>
        <button type="button" className="under" onClick={connect}>
          Find a service
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {list.sources.length === 0 && <p>Follow a publication or connect an account to see excerpts here.</p>}
      {list.sources.map((source) => (
        <div className="note" key={source.id}>
          <div className="eyebrow">
            {source.kind === "publication" ? "Publication" : "Connection"}
            {!source.enabled && " · Paused"}
          </div>
          <h3>{source.label}</h3>
          <div className="source-actions">
            {source.enabled && (
              <button
                type="button"
                aria-expanded={preview?.id === source.id}
                disabled={busy}
                onClick={() => show(source)}
              >
                {preview?.id === source.id ? "Close excerpts" : "See excerpts"}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => change(() => toggle(source))}>
              {source.enabled ? "Pause" : "Resume"}
            </button>
            {source.kind !== "connection" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Stop following ${source.label}? Your saved passages will stay.`))
                    void change(() =>
                      apiDelete(
                        (source.kind === "account" ? "/reader/accounts" : path) + "/" + encodeURIComponent(source.id),
                      ),
                    );
                }}
              >
                {source.kind === "account" ? "Disconnect" : "Unfollow"}
              </button>
            )}
          </div>
          {list.accountsEnabled && source.enabled && source.kind !== "connection" && (
            <div className="daily-control">
              <label>
                <input
                  type="checkbox"
                  checked={changing === source.id ? !source.daily : !!source.daily}
                  disabled={busy}
                  onChange={() => {
                    setChanging(source.id);
                    void change(
                      () => apiPatch("/reader/daily/" + encodeURIComponent(source.id), { enabled: !source.daily }),
                      "Choose up to eight daily sources.",
                    );
                  }}
                />{" "}
                Keep me up to date
              </label>
              <small>
                {changing === source.id
                  ? "Saving daily preference…"
                  : source.failed
                    ? "Couldn’t check this source. Check access or preview it again."
                    : source.daily
                      ? "Checked at 10:00 UTC. Morning lessons can use it if you opt in under Your world."
                      : "Off means on demand. Turn on to save an encrypted excerpt for Today at 10:00 UTC each day. AI uses it only if you ask or opt into morning lessons from daily sources."}
              </small>
            </div>
          )}
          {preview?.id === source.id && <Passages excerpts={preview.excerpts} onChoose={onChoose} />}
        </div>
      ))}
      <section className="add-publication">
        <h2>Already have a feed?</h2>
        <p>
          Bring in writing from a museum, a favorite author or a journal. Daily checks start off. You decide what to
          keep.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fields = new FormData(form);
            const url = String(fields.get("url")).trim();
            if (!isSourceLink(url)) {
              setError("Use a public HTTPS address for an RSS or Atom feed.");
              return;
            }
            void change(async () => {
              await apiPost(path, { url, label: fields.get("label") });
              form.reset();
              setAdded("Publication added. Choose See excerpts to start reading.");
            });
          }}
        >
          <label>
            RSS or Atom feed
            <input
              type="url"
              name="url"
              required
              maxLength={2048}
              placeholder="https://example.org/feed.xml"
              disabled={busy}
            />
          </label>
          <label>
            Publication name <small>(optional)</small>
            <input type="text" name="label" maxLength={100} placeholder="The garden journal" disabled={busy} />
          </label>
          <button type="submit" className="action" disabled={busy}>
            Follow <Plus />
          </button>
        </form>
        {busy && <p role="status">One moment…</p>}
        {!busy && !error && added && <p role="status">{added}</p>}
      </section>
    </>
  );
}
