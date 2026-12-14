import { ArrowRight, PenLine } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Focus, passageQuestion, topicQuestion } from "../../shared/edition";
import type { Excerpt } from "../../shared/reader-sources";
import type { Lesson, Shelf } from "../../shared/reading";
import { apiPost } from "../utils/api";
import { audienceLabel } from "./preferences";
import { useResearch } from "./useResearch";

export type BuilderProps = {
  choices: Focus[];
  state: Shelf;
  lessons: Lesson[];
  canResearch: boolean;
  paused: boolean;
  canSchedule: boolean;
  saving: boolean;
};

const kinds = { interest: "Interests", note: "Notes", source: "Sources" };

export function LessonBuilder(props: BuilderProps) {
  const { choices } = props;
  const [selected, select] = useState(choices[0]?.id);
  const focus = choices.find((item) => item.id === selected) ?? choices[0];
  if (!focus) return null;
  // Reset a drafted question if the watched passage changes while this tab sleeps.
  const key = focus.kind === "source" && focus.excerpt ? focus.id + "|" + focus.excerpt.text : focus.id;
  return <Builder key={key} focus={focus} select={select} {...props} />;
}

function Builder({
  focus,
  select,
  choices,
  state,
  lessons,
  canResearch,
  paused,
  saving,
  canSchedule,
}: BuilderProps & { focus: Focus; select: (id: string) => void }) {
  const { busy, block, error, research, setError } = useResearch();
  const [preview, setPreview] = useState<Excerpt[]>();
  const [index, setIndex] = useState(0);
  const [checking, setChecking] = useState(false);
  const [custom, edit] = useState<string>();
  const excerpt = focus.kind === "source" ? (preview ? preview[index] : focus.excerpt) : undefined;
  const note = focus.kind === "note" ? focus.note : undefined;
  const text = note?.text ?? excerpt?.text;
  const question =
    custom ??
    (focus.kind === "interest" ? topicQuestion(focus.label, lessons) : passageQuestion(text ?? "", state.interests));
  const existing = lessons.find(
    (l) =>
      l.generated &&
      (l.audience ?? "general") === state.audience &&
      !state.muted.includes(l.id) &&
      l.passage === text &&
      l.origin === question.trim(),
  );
  const writingFor = audienceLabel(state.audience);
  const locked = checking || busy;
  async function check() {
    if (focus.kind !== "source") return;
    setChecking(true);
    setError("");
    try {
      const res = await apiPost<{ excerpts: Excerpt[] }>(
        "/reader/sources/" + encodeURIComponent(focus.source.id) + "/preview",
      );
      if (!res.excerpts.length) return setError("No readable excerpts found. Try another source or add a passage.");
      edit(undefined);
      setIndex(0);
      setPreview(res.excerpts);
    } catch {
      setError("Couldn’t read this source. Check its connection in Following.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="builder">
      <div>
        <span className="eyebrow">
          {focus.kind === "interest"
            ? "From your interests"
            : focus.kind === "source"
              ? "From Following"
              : "From your notebook"}
        </span>
        <div className="focus-counts">
          {(["interest", "note", "source"] as const).map((kind) => {
            const items = choices.filter((i) => i.kind === kind);
            if (!items.length || items.length === choices.length) return null;
            return (
              <button
                key={kind}
                disabled={locked}
                type="button"
                aria-pressed={focus.kind === kind}
                onClick={() => select(items[0].id)}
              >
                {kinds[kind]} ({items.length})
              </button>
            );
          })}
        </div>
        {focus.kind === "source" && !excerpt ? (
          <>
            <h2>{focus.label}</h2>
            <p>
              {focus.source.failed
                ? "The last daily check failed."
                : focus.source.daily
                  ? "The next check runs at 10:00 UTC."
                  : "This source is set to on demand."}{" "}
              Choose an excerpt to make a lesson.
            </p>
          </>
        ) : custom === undefined ? (
          <h2>
            {focus.kind === "interest" && custom === undefined
              ? "What’s worth discovering about " + focus.label + "?"
              : question}
          </h2>
        ) : (
          <textarea
            aria-label="Lesson question"
            rows={3}
            maxLength={350}
            disabled={locked}
            value={question}
            onChange={(e) => {
              edit(e.target.value);
              setError("");
            }}
          />
        )}
        {text && (
          <details>
            <summary>{excerpt?.title ?? note?.source?.label ?? "Read the passage"}</summary>
            <p>{text}</p>
          </details>
        )}
        {focus.kind === "source" && (
          <>
            {preview && preview.length > 1 && (
              <select
                aria-label="Choose an excerpt"
                disabled={locked}
                value={index}
                onChange={(e) => {
                  setIndex(Number(e.target.value));
                  edit(undefined);
                  setError("");
                }}
              >
                {preview.map((item, i) => (
                  <option key={item.title + i} value={i}>
                    {item.title}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="under" disabled={locked} onClick={check}>
              {checking ? "Checking…" : excerpt ? "See other excerpts" : "See excerpts now"}
              <ArrowRight />
            </button>
          </>
        )}
        {(text || focus.kind === "interest") && custom === undefined && canResearch && !paused && (
          <button type="button" className="under" disabled={locked} onClick={() => edit(question)}>
            <PenLine /> Edit question
          </button>
        )}
      </div>
      <div>
        {writingFor && (
          <Link className="under hint" to="/world#audience">
            Audience · {writingFor}
          </Link>
        )}
        <label>
          Learn from
          <select value={focus.id} disabled={locked} onChange={(e) => select(e.target.value)}>
            {(["interest", "note", "source"] as const).map((kind) => {
              const group = choices.filter((c) => c.kind === kind);
              return (
                group.length > 0 && (
                  <optgroup key={kind} label={kinds[kind]}>
                    {group.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </select>
        </label>
        {existing ? (
          <Link className="action" to={"/read/" + existing.id}>
            Read your lesson <ArrowRight />
          </Link>
        ) : paused ? (
          <Link className="under" to="/world#ai-usage">
            Cloud AI is paused
          </Link>
        ) : !canResearch ? (
          <small>Lesson creation is unavailable. You can still read the collection.</small>
        ) : text && text.trim().length < 80 ? (
          <p>
            Too short for a lesson. Choose at least 80 characters or{" "}
            <Link className="under" to="/sources">
              add a longer note
            </Link>
            .
          </p>
        ) : (
          (focus.kind === "interest" || text) && (
            <>
              <small>
                {focus.kind === "interest"
                  ? "Public topics only. Primer checks public references and research. Keep personal details out of your question."
                  : "Cloudflare AI uses only this passage and question. No web search. A copy stays with the lesson."}
              </small>
              <button
                className="action"
                type="button"
                disabled={locked || !!block || saving || question.trim().length < 2}
                onClick={() =>
                  research({
                    interest: focus.kind === "interest" ? focus.label : undefined,
                    question: question.trim(),
                    audience: state.audience,
                    noteId: note?.id,
                    excerpt,
                  })
                }
              >
                {busy ? "Reading and checking sources…" : "Create lesson"} {!busy && <ArrowRight />}
              </button>
              {block && (
                <p role="status">
                  {block}{" "}
                  <Link className="under" to="/world#ai-usage">
                    See AI usage
                  </Link>
                </p>
              )}
            </>
          )
        )}
        {error && <p role="alert">{error}</p>}
        {canSchedule && canResearch && !paused && (
          <Link to="/world#morning" className="under">
            {state.morning && state.morning !== "off"
              ? "Morning lesson on · 10:00 UTC"
              : "Run or schedule a morning lesson"}
          </Link>
        )}
      </div>
    </div>
  );
}
