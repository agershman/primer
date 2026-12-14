import { ArrowLeft, Bookmark } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { proseWords } from "../../shared/learning";
import type { Lesson, Shelf } from "../../shared/reading";
import { LessonArt, Preview } from "./Illustration";
import { Listen } from "./Listen";
import { Prose, ReferencesList } from "./Prose";
import { audienceLabel, levels } from "./preferences";
import { Recall } from "./Recall";
import { useResearch } from "./useResearch";
import type { Update } from "./useShelf";

type Props = { canResearch: boolean; canManage: boolean; lesson: Lesson; state: Shelf; update: Update; today: string };
export function Article({ canResearch, canManage, lesson: l, state, update, today, next }: Props & { next?: Lesson }) {
  const { hash } = useLocation();
  const [level, setLevel] = useState<Shelf["level"]>(l.generated ? "regular" : state.level);
  const run = useResearch();
  const [expanded, expand] = useState(hash === "#deeper");
  useEffect(() => {
    if (hash === "#deeper" && l.dive) {
      expand(true);
      requestAnimationFrame(() => document.getElementById("deeper")?.scrollIntoView());
    }
  }, [hash, l.dive]);
  const deeper = expanded && !!l.dive;
  const writtenFor = audienceLabel(l.audience);
  const diveAudience = audienceLabel(l.dive ? l.dive.audience : state.audience);
  const saved = state.saved.includes(l.id);
  const followed = state.interests.includes(l.trail);
  const muted = state.muted.includes(l.id);
  useEffect(() => {
    if (l.generated && (state.first || state.last !== today))
      update({ first: false, last: today, featured: l.id, edition: today });
  }, [l.generated, l.id, state.first, state.last, today, update]);
  return (
    <main className="measure article">
      <div className="spread">
        <Link to="/">
          <ArrowLeft /> Today
        </Link>
        <Listen lesson={l} level={deeper ? "deep" : level} />
        <button
          type="button"
          aria-pressed={saved}
          onClick={() => update({ saved: saved ? state.saved.filter((k) => k !== l.id) : [l.id, ...state.saved] })}
        >
          <Bookmark fill={saved ? "currentColor" : "none"} />
          {saved ? "Saved" : "Save"}
        </button>
      </div>
      <section>
        <div className="eyebrow">
          {!l.generated && "Sample lesson · "}
          {writtenFor && writtenFor + " · "}
          {l.trail} {l.generated ? " · " + Math.max(1, Math.ceil(proseWords(l.body) / 200)) + " min read" : ""}
        </div>
        <h1>{l.title}</h1>
        <p className="lead">{l.intro}</p>
        <LessonArt lesson={l} />
        {!l.generated && (
          <div className="choice">
            {levels.map(([id, label]) => (
              <button key={id} type="button" onClick={() => setLevel(id)} aria-pressed={level === id}>
                {label}
              </button>
            ))}
          </div>
        )}
        {l.generated && (
          <small>
            AI drafted this lesson on {l.date} and checked it against{" "}
            {l.passage ? "your passage only. Its accuracy is unverified." : "the sources below."} It can still make
            mistakes.
          </small>
        )}
        <Prose
          body={level === "simple" ? l.simple : l.body}
          sources={l.sources}
          diagram={level === "simple" ? undefined : l.diagram}
        />
        {level === "deep" && !l.generated && (
          <>
            <h3>A closer look</h3>
            <p>{l.deep}</p>
          </>
        )}
        {l.generated && l.simple && (
          <details>
            <summary>In simpler terms</summary>
            <p>{l.simple}</p>
          </details>
        )}
        <div className="experiment">
          <span className="eyebrow">Try this</span>
          <p>{l.tryIt}</p>
        </div>
        <details>
          <summary>
            How do we know? ·{" "}
            {l.passage ? "Your passage" : l.sources.length + (l.sources.length === 1 ? " source" : " sources")}
          </summary>
          {l.passage && <blockquote>{l.passage}</blockquote>}
          <ReferencesList sources={l.sources} />
          {l.origin && <p>From your question “{l.origin}”</p>}
        </details>
      </section>
      {l.generated && (
        <section id="deeper" className="deeper">
          <span className="eyebrow">
            Further reading
            {diveAudience && " · " + diveAudience}
          </span>
          {l.dive ? (
            <>
              <h2>{l.dive.title}</h2>
              <button type="button" className="under" aria-expanded={deeper} onClick={() => expand(!expanded)}>
                {deeper
                  ? "Collapse deep dive"
                  : "Read deep dive · " + Math.ceil(proseWords(l.dive.body) / 200) + " min"}
              </button>
              {deeper && (
                <>
                  <Prose {...l.dive} />
                  <details>
                    <summary>Sources for this deep dive</summary>
                    {l.passage && <blockquote>{l.passage}</blockquote>}
                    <ReferencesList sources={l.dive.sources} />
                  </details>
                </>
              )}
            </>
          ) : canResearch ? (
            <>
              <p>Explore how it works in more detail. Your new article stays here to read again.</p>
              <button
                type="button"
                className="action"
                disabled={run.busy || !!run.block}
                onClick={() => run.research({ lessonId: l.id })}
              >
                Go deeper
              </button>
              {run.block && <p role="status">{run.block}</p>}
              {run.error && <p role="alert">{run.error}</p>}
            </>
          ) : (
            <p>Enable research in Your world to go deeper.</p>
          )}
          {l.followUp && !l.passage && (
            <Link className="related-question" to={"/ask?topic=" + encodeURIComponent(l.followUp)}>
              <span className="eyebrow">Explore a related idea</span>
              {l.followUp}
            </Link>
          )}
        </section>
      )}
      <Recall lesson={l} state={state} update={update} today={today} />
      <section>
        <div className="spread">
          <button
            className="under"
            type="button"
            disabled={!followed && state.interests.length >= 50}
            onClick={() =>
              update({
                interests: followed ? state.interests.filter((t) => t !== l.trail) : [...state.interests, l.trail],
              })
            }
          >
            {followed ? "Unfollow" : "Follow"} {l.trail}
          </button>
          {l.generated ? (
            <button
              type="button"
              onClick={() =>
                update({
                  muted: muted ? state.muted.filter((k) => k !== l.id) : [...state.muted, l.id],
                  ...(state.featured === l.id ? { edition: null } : {}),
                })
              }
            >
              {muted ? "Show in Today" : "Skip in Today"}
            </button>
          ) : (
            <Link className="under" to="/collection">
              Sample lessons
            </Link>
          )}
        </div>
        {canManage && l.generated && (
          <Link className="under" to="/world#morning">
            Manage generated lessons
          </Link>
        )}
        {next && <Preview lesson={next} label="Next in this trail" />}
        <Link to="/ask" className="under">
          Ask another question
        </Link>
      </section>
    </main>
  );
}
