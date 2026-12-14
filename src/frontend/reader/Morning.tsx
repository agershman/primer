import { ArrowRight, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Lesson, Shelf } from "../../shared/reading";
import { useResearch } from "./useResearch";
import type { ClearLessons, Update } from "./useShelf";

export type MorningOptions = {
  open: (lesson: Lesson) => void;
  lessons: Lesson[];
  clear: ClearLessons;
  busy: boolean;
  paused: boolean;
  dailyCount: number;
  refreshDaily: () => void;
};

export function Morning({
  state,
  update,
  open,
  lessons,
  clear,
  busy,
  paused,
  canResearch,
  dailyCount,
  refreshDaily,
  onRun,
}: MorningOptions & { state: Shelf; update: Update; canResearch: boolean; onRun: () => void }) {
  const run = useResearch(open);
  const [include, setInclude] = useState<boolean>();
  const [message, setMessage] = useState("");
  const withSources = dailyCount > 0 && (include ?? (state.morning === "daily" || !state.interests.length));
  const locked = busy || run.busy;
  const ready = withSources || state.interests.length > 0;
  return (
    <section id="morning">
      <h2>Morning lesson</h2>
      {canResearch && (
        <>
          <label>
            When should Primer write?
            <select
              disabled={locked}
              value={state.morning ?? "off"}
              onChange={(e) => {
                setInclude(undefined);
                update({ morning: e.target.value as Shelf["morning"] });
              }}
            >
              <option value="off">Only when I ask</option>
              <option value="interests">Daily from public interests</option>
              <option value="daily">Daily from interests and daily sources</option>
            </select>
          </label>
          <small>
            Daily runs start at 10:00 UTC. Cloudflare AI uses public interests to look up Wikipedia articles. With daily
            sources, it can use a new excerpt instead. That copy stays with the lesson and skips web search. Private
            notes are excluded.
          </small>
          <div className="run-now">
            <h3>Try it now</h3>
            <p>
              Create one lesson without changing your schedule. Manual and scheduled attempts share a daily limit of
              ten.
            </p>
            {dailyCount > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={withSources}
                  disabled={locked}
                  onChange={(e) => setInclude(e.target.checked)}
                />{" "}
                Check my daily sources now ({dailyCount})
              </label>
            )}
            {withSources && (
              <small>
                Primer checks only sources marked Keep me up to date. If no new excerpt is usable, it tries a public
                interest.
              </small>
            )}
            {!ready && (
              <p>
                Pick an interest above or{" "}
                <Link className="under" to="/sources?following">
                  choose a daily source
                </Link>
                .
              </p>
            )}
            {paused ? (
              <a href="#ai-usage" className="under">
                Cloud AI is paused
              </a>
            ) : (
              <button
                className="action"
                type="button"
                disabled={locked || !ready}
                onClick={async () => {
                  setMessage("");
                  await run.research({ mode: withSources ? "daily" : "interests" });
                  onRun();
                  if (withSources) refreshDaily();
                }}
              >
                {run.busy ? "Reading and checking sources…" : "Generate now"} <ArrowRight />
              </button>
            )}
            {run.error && <p role="alert">{run.error}</p>}
          </div>
        </>
      )}
      <div className="manage-lessons">
        <h3>Generated lessons</h3>
        {lessons.length > 0 ? (
          <ManageLessons
            key={lessons.map((l) => l.id).join(",")}
            lessons={lessons}
            state={state}
            busy={locked}
            clear={clear}
            done={(n) => {
              setMessage(n === 1 ? "One lesson cleared." : n + " lessons cleared.");
              run.setError("");
            }}
          />
        ) : (
          <p>No generated lessons yet.</p>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </section>
  );
}

function ManageLessons({
  lessons,
  state,
  busy,
  clear,
  done,
}: {
  lessons: Lesson[];
  state: Shelf;
  busy: boolean;
  clear: ClearLessons;
  done: (count: number) => void;
}) {
  const unsaved = lessons.filter((l) => !state.saved.includes(l.id));
  const [selection, setSelection] = useState(unsaved.length ? "unsaved" : "all");
  const chosen =
    selection === "unsaved" ? unsaved : selection === "all" ? lessons : lessons.filter((l) => l.id === selection);
  const savedCount = chosen.filter((l) => state.saved.includes(l.id)).length;
  return (
    <>
      <label>
        Choose what to clear
        <select value={selection} disabled={busy} onChange={(e) => setSelection(e.target.value)}>
          {unsaved.length > 0 && <option value="unsaved">Unsaved lessons ({unsaved.length})</option>}
          <option value="all">All generated lessons ({lessons.length})</option>
          <optgroup label="One lesson">
            {lessons.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
                {state.saved.includes(l.id) ? " · Saved" : ""}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <small>
        Removes the selected lessons, their passage copies and review history. Interests, notes, connected sources, the
        illustrated collection and usage counters stay.
      </small>
      <button
        type="button"
        disabled={busy || !chosen.length}
        className="under clear-lessons"
        onClick={async () => {
          const title = chosen.length === 1 ? "“" + chosen[0].title + "”" : chosen.length + " generated lessons";
          const saved = savedCount ? " This includes " + savedCount + " saved." : "";
          if (
            !window.confirm(
              "Permanently remove " + title + " and its review history?" + saved + " This cannot be undone.",
            )
          )
            return;
          if (await clear(chosen.map((l) => l.id))) done(chosen.length);
        }}
      >
        <Trash2 /> Clear {chosen.length === 1 ? "lesson" : chosen.length + " lessons"}
      </button>
    </>
  );
}
