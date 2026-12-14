import { ArrowLeft, Bookmark, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Lesson, Shelf } from "../../shared/reading";

import { Art, Preview } from "./Illustration";
import { Listen } from "./Listen";
import { levels } from "./preferences";
import { Recall } from "./Recall";
import type { Update } from "./useShelf";

type Props = { canManage: boolean; lesson: Lesson; state: Shelf; update: Update; today: string };
export function Article({ canManage, lesson: l, state, update, today, next }: Props & { next?: Lesson }) {
  const [level, setLevel] = useState(state.level);
  const saved = state.saved.includes(l.id);
  const followed = state.interests.includes(l.trail);
  const muted = state.muted.includes(l.id);
  useEffect(() => {
    if (state.first || state.last !== today) update({ first: false, last: today, featured: l.id, edition: today });
  }, [l.id, state.first, state.last, today, update]);
  return (
    <main className="measure article">
      <div className="spread">
        <Link to="/">
          <ArrowLeft /> Today
        </Link>
        <Listen lesson={l} level={level} />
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
          {l.trail} {l.generated ? " · AI assisted" : ""}
        </div>
        <h1>{l.title}</h1>
        <p className="lead">{l.intro}</p>
        <Art index={l.art} />
        <div className="choice">
          {levels.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setLevel(id)} aria-pressed={level === id}>
              {label}
            </button>
          ))}
        </div>
        {l.generated && (
          <small>
            AI drafted this lesson on {l.date} and checked it against{" "}
            {l.passage ? "your passage only. Its accuracy is unverified." : "the sources below."} It can still make
            mistakes.
          </small>
        )}
        <div className="prose">
          {(level === "simple" ? l.simple : l.body).split(/\n+/).map((t) => (
            <p key={t}>{t}</p>
          ))}
          {level === "deep" && (
            <>
              <h3>A closer look</h3>
              <p>{l.deep}</p>
            </>
          )}
        </div>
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
          {l.sources.map((s) => (
            <a className="source" key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">
              {s.label}
              <ExternalLink />
            </a>
          ))}
          {l.origin && <p>From your question “{l.origin}”</p>}
        </details>
      </section>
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
