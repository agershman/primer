import { ArrowUpRight, Camera, Check, FileUp, Link2, Plug } from "lucide-react";
import { useRef, useState } from "react";
import type { LinkPreview } from "../../../shared/reader-sources";
import { services as catalog } from "../../../shared/source-catalog";
import { DictationButton } from "../../components/DictationButton";
import { apiPost } from "../../utils/api";
import type { Draft } from "../Notes";
import { FilePicker } from "./FilePicker";
import { findLink, type Suggestion, suggestAccount } from "./links";

type Props = {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  allowFeeds: boolean;
  canConvert: boolean;
  services: (selection?: Suggestion) => void;
  onFollow: () => void;
  canConnect: boolean;
  fileInput: React.RefObject<HTMLInputElement | null>;
  shared: string;
};

export function Capture({
  onFollow,
  draft,
  setDraft,
  allowFeeds,
  canConvert,
  canConnect,
  services,
  fileInput,
  shared,
}: Props) {
  const camera = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [link, setLink] = useState<LinkPreview>();
  const [status, setStatus] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [followed, setFollowed] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const candidate = allowFeeds && !draft.source ? findLink(draft.text) : undefined;
  const suggestion = candidate ? suggestAccount(candidate) : undefined;
  const { text } = draft;
  function reset() {
    setPages([]);
    setPage(0);
    setLink(undefined);
    setFollowed(false);
    setStatus("");
    setError("");
    setShowLink(false);
  }
  function fill(content: string, source?: Draft["source"]) {
    const slices: string[] = [];
    let start = 0;
    while (start < content.length) {
      let end = Math.min(start + 4000, content.length);
      const last = content.charCodeAt(end - 1);
      if (end < content.length && last >= 0xd800 && last <= 0xdbff) end--;
      slices.push(content.slice(start, end));
      start = end;
    }
    setPages(slices);
    setPage(0);
    setDraft({ text: slices[0] ?? "", source });
  }
  async function inspect() {
    if (!candidate) return;
    reset();
    setBusy("Looking for the article and updates…");
    try {
      const info = await apiPost<LinkPreview>("/reader/inspect", { url: candidate });
      setLink(info);
      if (info.text)
        setStatus(
          info.kind === "media"
            ? "This is the publisher’s description, not a transcript."
            : "Preview only. Use this passage to prepare a note, or follow the publication if available.",
        );
      else if (!info.feed) setStatus("No readable text was found. Paste a selection or transcript.");
    } catch {
      setError("Couldn’t open this page. For a private or restricted page, paste an excerpt instead.");
    } finally {
      setBusy("");
    }
  }
  async function follow() {
    if (!link?.feed) return;
    setBusy("Adding the publication…");
    setError("");
    try {
      await apiPost("/reader/sources", {
        url: link.feed,
        label:
          new URL(link.feed).hostname === new URL(link.url).hostname && link.kind === "article"
            ? new URL(link.url).hostname
            : link.title.slice(0, 100),
      });
      setFollowed(true);
      onFollow();
    } catch (e) {
      if (String(e).includes("409")) setFollowed(true);
      else setError("Couldn’t follow this publication.");
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="capture">
      <div className="source-tools">
        {allowFeeds && (
          <button
            type="button"
            onClick={() => {
              setShowLink(true);
              field.current?.focus();
            }}
          >
            <Link2 />
            Link
          </button>
        )}
        <button type="button" disabled={!!busy} onClick={() => fileInput.current?.click()}>
          <FileUp />
          Upload
        </button>
        {canConvert && (
          <button type="button" disabled={!!busy} onClick={() => camera.current?.click()}>
            <Camera />
            Photo
          </button>
        )}
        {allowFeeds && (
          <button type="button" onClick={() => services()}>
            <Plug />
            Services
          </button>
        )}
      </div>
      <FilePicker
        fileInput={fileInput}
        camera={camera}
        shared={shared}
        canConvert={canConvert}
        text={text}
        busy={!!busy}
        setBusy={setBusy}
        onRead={(content) => {
          reset();
          fill(content);
        }}
      />
      {draft.source && (
        <div className="spread credit">
          <a className="under" target="_blank" rel="noreferrer" href={draft.source.url}>
            {draft.source.label}
            <ArrowUpRight />
          </a>
          <button type="button" onClick={() => setDraft({ text })}>
            Remove credit
          </button>
        </div>
      )}
      <div className="capture-input">
        <textarea
          ref={field}
          maxLength={4000}
          rows={text.length > 240 ? 7 : 3}
          disabled={!!busy}
          aria-label="Add a note"
          value={text}
          placeholder={
            showLink
              ? "Paste a public https:// link…"
              : "Paste a link or a passage, or tell me what caught your attention…"
          }
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text/plain");
            if (!text && pasted.length > 4000) {
              event.preventDefault();
              reset();
              fill(pasted.slice(0, 80000));
              if (pasted.length > 80000) setStatus("Showing the first 80,000 characters.");
            }
          }}
          onChange={(e) => {
            if (!e.target.value) {
              reset();
              setDraft({ text: "" });
              return;
            }
            if (!draft.source && link) {
              setLink(undefined);
              setFollowed(false);
              setStatus("");
            }
            setDraft({ ...draft, text: e.target.value });
            setError("");
          }}
        />
        <div className="spread">
          <small>{text.length.toLocaleString()} / 4,000</small>
          {!busy && (
            <DictationButton
              onTranscript={(words) => setDraft({ ...draft, text: (text + " " + words).trim().slice(0, 4000) })}
            />
          )}
        </div>
      </div>
      {pages.length > 1 && (
        <label>
          Choose one excerpt to save
          <select
            aria-label="Choose an excerpt"
            value={page}
            onChange={(e) => {
              const index = Number(e.target.value);
              setPage(index);
              setDraft({ ...draft, text: pages[index] });
            }}
          >
            {pages.map((part, index) => (
              <option key={part.slice(0, 24) + index} value={index}>
                {index + 1} of {pages.length} · {part.slice(0, 38)}…
              </option>
            ))}
          </select>
        </label>
      )}
      {candidate && !link && (
        <div className="source-inset">
          <strong>{new URL(candidate).hostname}</strong>
          {suggestion && canConnect && (
            <button type="button" className="under" disabled={!!busy} onClick={() => services(suggestion)}>
              Connect {catalog.find((item) => item.id === suggestion.service)?.name}
            </button>
          )}
          {suggestion?.private ? (
            <small>For a single item, paste the part you have permission to share.</small>
          ) : (
            <>
              <small>Open only public links. Primer will check this page for text and a feed.</small>
              <button type="button" className="under" onClick={inspect} disabled={!!busy}>
                Read link &amp; find updates
              </button>
            </>
          )}
        </div>
      )}
      {link && (
        <div className="source-inset">
          <strong>{link.title}</strong>
          {link.text && !draft.source && (
            <>
              <p>
                {link.text.slice(0, 250)}
                {link.text.length > 250 ? "…" : ""}
              </p>
              <button
                type="button"
                className="under"
                onClick={() => {
                  fill(link.text, { url: link.url, label: link.title });
                  setStatus("Passage selected. Choose Add note below to save it.");
                }}
              >
                Use this {link.kind === "media" ? "description" : "passage"}
              </button>
            </>
          )}
          {link.feed &&
            (followed ? (
              <p role="status">
                <Check /> Added to Following
              </p>
            ) : (
              <button className="under" type="button" disabled={!!busy} onClick={follow}>
                Follow {new URL(link.feed).hostname}
              </button>
            ))}
        </div>
      )}
      {(busy || status) && <small role="status">{busy || status}</small>}
      {error && <p role="alert">{error}</p>}
      {!link && !candidate && !pages.length && !busy && (
        <small>
          {canConvert ? "Text, PDF, Word, Excel, images or audio up to 8 MB. " : "Text and Markdown files up to 8 MB. "}
          Review before saving.
        </small>
      )}
    </div>
  );
}
