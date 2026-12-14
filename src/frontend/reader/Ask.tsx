import { ArrowRight, Compass, NotebookPen } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { chooseLesson, type Lesson, type Shelf } from "../../shared/reading";
import { DictationButton } from "../components/DictationButton";
import { Art } from "./Illustration";
import { audienceLabel } from "./preferences";
import { useResearch } from "./useResearch";

type AskProps = {
  state: Shelf;
  lessons: Lesson[];
  canResearch: boolean;
  open: (lesson: Lesson) => void;
  surprise?: () => void;
};
export function Ask({ state, lessons, canResearch, open, surprise }: AskProps) {
  const { search } = useLocation();
  const noteId = new URLSearchParams(search).get("note");
  const note = state.notes.find((n) => n.id === noteId);
  const [question, setQuestion] = useState(new URLSearchParams(search).get("topic")?.slice(0, 310) ?? "");
  const [result, setResult] = useState(false);
  const { busy, block, error, setError, research } = useResearch();
  if (noteId !== null && (!note || !canResearch || note.text.length < 80))
    return (
      <main className="measure">
        <h1>Passage unavailable</h1>
        <p>Choose a saved passage of at least 80 characters with research turned on.</p>
        <Link to="/sources" className="under">
          Back to your notes
        </Link>
      </main>
    );
  const writingFor = audienceLabel(state.audience);
  const typed = question.trim();
  const matching = chooseLesson(lessons, typed);

  function edit(t: string) {
    setResult(false);
    setError("");
    setQuestion(t.slice(0, 350));
  }
  return (
    <main className="welcome">
      <Art index={note ? 8 : 0} />
      <div>
        {writingFor && (
          <Link className="under hint" to="/world#audience">
            Audience · {writingFor}
          </Link>
        )}
        <h1>{note ? "Ask about this passage" : "What are you curious about?"}</h1>
        {note ? (
          <blockquote>
            {note.text.slice(0, 260)}
            {note.text.length > 260 ? "…" : ""}
          </blockquote>
        ) : (
          <p>Start with a question, big or small.</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.length < 2 || busy) return;
            setResult(true);
          }}
        >
          <div className="question">
            <textarea
              rows={2}
              maxLength={350}
              aria-label="Your question"
              value={question}
              disabled={busy}
              placeholder={note ? "What’s the main idea?" : "What would you like to learn?"}
              onChange={(e) => edit(e.target.value)}
            />
            {!busy && <DictationButton onTranscript={(text) => edit(question + " " + text)} />}
          </div>
          {!result && typed && (
            <button type="submit" className="action" disabled={busy || typed.length === 1}>
              Explore this question
              <ArrowRight />
            </button>
          )}
        </form>
        {!typed && !note && (
          <Link className="action browse" to="/world#interests">
            Choose your interests <ArrowRight />
          </Link>
        )}
        {result && (
          <div className="results" aria-live="polite">
            {!note &&
              (matching ? (
                <button className="related" type="button" onClick={() => open(matching)}>
                  <span className="eyebrow">Related lesson</span>
                  <h3>
                    {matching.title} <ArrowRight />
                  </h3>
                </button>
              ) : (
                <p>No close match in your lessons.</p>
              ))}
            {canResearch ? (
              <>
                <small>
                  {note
                    ? "Cloudflare AI will use this passage and your question. No web lookup. A copy of the passage stays with the lesson."
                    : "For public questions only. Cloudflare AI reads your question and looks up public references and research."}
                </small>
                <button
                  type="button"
                  className="action"
                  disabled={busy || !!block}
                  onClick={() => research({ question: typed, audience: state.audience, noteId: note?.id })}
                >
                  {busy ? "Reading and checking sources…" : note ? "Learn from this passage" : "Research this question"}{" "}
                  {!busy && <ArrowRight />}
                </button>
                {block && <p role="status">{block}</p>}
                {note && !busy && (
                  <>
                    <Link className="under" to="/ask">
                      Check a claim against public sources <ArrowRight />
                    </Link>
                    <small>Start a separate public question. Your passage stays here.</small>
                  </>
                )}
              </>
            ) : (
              <Link className="under" to="/collection">
                Browse sample lessons
              </Link>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        )}
        {!busy && (
          <div className="center">
            {note ? (
              <Link to="/sources" className="under">
                Back to your notes
              </Link>
            ) : (
              <div className="ask-options">
                {surprise && (
                  <button className="under" type="button" onClick={surprise}>
                    <Compass /> Surprise me
                  </button>
                )}
                {!typed && (
                  <Link to="/sources" className="under">
                    <NotebookPen /> Bring a source
                  </Link>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
