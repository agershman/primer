import { BookOpen, NotebookPen } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import type { Shelf } from "../../shared/reading";
import { Following } from "./Following";
import { Art } from "./Illustration";
import { type Draft, Notes } from "./Notes";
import type { Update } from "./useShelf";

export type SourceProps = { state: Shelf; update: Update; today: string; canResearch: boolean };

export function Sources({ canManageSources, ...props }: SourceProps & { canManageSources: boolean }) {
  const { hash } = useLocation();
  const [draft, setDraft] = useState<Draft>(() => ({
    text: new URLSearchParams(hash.slice(1)).get("inbox")?.slice(0, 4000) ?? "",
  }));
  const allowFeeds = canManageSources && props.state.audience !== "young";
  const [following, setFollowing] = useState(false);
  return (
    <main className="measure">
      <div className="source-intro">
        <div>
          <div className="eyebrow">Field notes</div>
          <h1>Your sources</h1>
        </div>
        <Art index={8} />
      </div>
      <p>What have you been reading, wondering about or trying to understand?</p>
      {allowFeeds && (
        <div className="source-tabs">
          <button type="button" aria-pressed={!following} onClick={() => setFollowing(false)}>
            <NotebookPen /> Notes &amp; links
          </button>
          <button type="button" aria-pressed={following} onClick={() => setFollowing(true)}>
            <BookOpen /> Following
          </button>
        </div>
      )}
      <div hidden={following}>
        <Notes {...props} draft={draft} setDraft={setDraft} />
      </div>
      {allowFeeds && following && (
        <Following
          onChoose={(next) => {
            if (draft.text.trim() && !window.confirm("Replace your unsaved note with this passage?")) return;
            setDraft(next);
            setFollowing(false);
            window.scrollTo(0, 0);
          }}
        />
      )}
    </main>
  );
}
