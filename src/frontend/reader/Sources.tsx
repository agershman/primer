import { BookOpen, NotebookPen, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import type { Discovery } from "../../shared/reader-sources";
import type { Shelf } from "../../shared/reading";
import { Following } from "./Following";
import { Art } from "./Illustration";
import { type Draft, Notes } from "./Notes";
import { Capture } from "./sources/Capture";
import type { Suggestion } from "./sources/links";
import { ServiceCatalog } from "./sources/ServiceCatalog";
import type { Update } from "./useShelf";
import "./sources/sources.css";

export type SourceProps = { state: Shelf; update: Update; today: string; canResearch: boolean };
type Tab = "add" | "following" | "services";
export function Sources({
  canManageSources,
  canConnect,
  discoveries,
  refreshDaily,
  ...props
}: SourceProps & {
  canConnect: boolean;
  canManageSources: boolean;
  discoveries: Discovery[];
  refreshDaily: () => void;
}) {
  const { hash, search } = useLocation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [epoch, setEpoch] = useState(0);
  const allowFeeds = canManageSources && props.state.audience !== "young";
  const [suggestion, setSuggestion] = useState<Suggestion>();
  function showCatalog(selection?: Suggestion) {
    setSuggestion(selection);
    setTab("services");
    window.scrollTo(0, 0);
  }
  const [tab, setTab] = useState<Tab>(
    allowFeeds && search === "?following" ? "following" : allowFeeds && search === "?services" ? "services" : "add",
  );
  const [draft, setDraft] = useState<Draft>(() => {
    const from = new URLSearchParams(search).get("from");
    const pick = discoveries.find((item) => item.id === from);
    if (pick) return { text: pick.text, source: pick.url ? { url: pick.url, label: pick.title } : undefined };
    return { text: new URLSearchParams(hash.slice(1)).get("inbox")?.slice(0, 4000) ?? "" };
  });
  function choose(next: Draft) {
    if (draft.text.trim() && !window.confirm("Replace your unsaved note with this passage?")) return;
    setEpoch((n) => n + 1);
    setDraft(next);
    setTab("add");
    window.scrollTo(0, 0);
  }
  return (
    <main className="measure">
      <div className="source-intro">
        <div>
          <div className="eyebrow">Field notes</div>
          <h1>Your sources</h1>
        </div>
        <Art index={8} />
      </div>
      <p>Bring something you read, heard or saw. Choose Add note to save a passage. A preview alone won’t save it.</p>
      <div className="source-tabs">
        <button type="button" aria-pressed={tab === "add"} onClick={() => setTab("add")}>
          <Plus />
          Add source
        </button>
        {allowFeeds && (
          <button type="button" aria-pressed={tab === "following"} onClick={() => setTab("following")}>
            <BookOpen />
            Following
          </button>
        )}
        {props.state.notes.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setTab("add");
              requestAnimationFrame(() => document.getElementById("notebook")?.scrollIntoView({ behavior: "smooth" }));
            }}
          >
            <NotebookPen />
            Notes ({props.state.notes.length})
          </button>
        )}
      </div>
      <div hidden={tab !== "add"}>
        <Notes
          {...props}
          draft={draft}
          clear={() => {
            setDraft({ text: "" });
            setEpoch((n) => n + 1);
          }}
        >
          <Capture
            key={epoch}
            draft={draft}
            setDraft={setDraft}
            onFollow={refreshDaily}
            allowFeeds={allowFeeds}
            canConvert={allowFeeds && props.canResearch}
            services={showCatalog}
            canConnect={canConnect}
            fileInput={fileInput}
            shared={epoch === 0 ? hash : ""}
          />
        </Notes>
      </div>
      {allowFeeds && tab === "services" && (
        <ServiceCatalog
          canConnect={canConnect}
          suggestion={suggestion}
          connected={() => {
            refreshDaily();
            setTab("following");
            window.scrollTo(0, 0);
          }}
          choose={(action) => {
            setTab("add");
            window.scrollTo(0, 0);
            if (action === "file") fileInput.current?.click();
            else requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".capture textarea")?.focus());
          }}
        />
      )}
      {allowFeeds && tab === "following" && (
        <Following refreshDaily={refreshDaily} onChoose={choose} connect={() => showCatalog()} />
      )}
    </main>
  );
}
