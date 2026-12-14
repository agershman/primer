import { ArrowRight, Check, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Shelf } from "../../shared/reading";
import { Art } from "./Illustration";
import { Install } from "./Install";
import { Morning, type MorningOptions } from "./Morning";
import { levels, profiles } from "./preferences";
import { Usage } from "./Usage";
import type { Update } from "./useShelf";

export function World({
  state: s,
  update,
  today,
  trails,
  canResearch,
  canManageSources,
  onPaused,
  morning,
}: {
  state: Shelf;
  update: Update;
  today: string;
  trails: string[];
  canResearch: boolean;
  morning?: MorningOptions;
  onPaused: (paused: boolean) => void;
  canManageSources: boolean;
}) {
  const [usageRevision, refreshUsage] = useState(0);
  const [interest, setInterest] = useState("");
  const choices = [...new Set([...s.interests, ...trails])];
  const history = Object.values(s.history);
  const attempts = history.reduce((sum, item) => sum + item.tries, 0);
  const due = history.filter((item) => item.due <= today).length;
  function toggle(t: string) {
    if (!t) return;
    update({
      first: false,
      interests: s.interests.includes(t) ? s.interests.filter((i) => i !== t) : [...s.interests, t],
      edition: null,
    });
  }
  return (
    <main className="measure">
      <div className="eyebrow">Your reading life</div>
      <h1>Your world</h1>
      <p>Choose what you’d like to learn and how you like to read.</p>
      <Install />
      {canResearch && canManageSources && (
        <a href="#ai-usage" className="under">
          AI usage and controls
        </a>
      )}
      <Link className="teaser" to="/sources">
        <div>
          <span className="eyebrow">
            {s.notes.length} {s.notes.length === 1 ? "note" : "notes"}
          </span>
          <h2>
            Your sources <ArrowRight />
          </h2>
          <small>
            {!canManageSources || s.audience === "young"
              ? "Bring a note or a question."
              : "Bring a link, photo or file, or connect a service."}
          </small>
        </div>
        <Art index={8} />
      </Link>
      <section>
        <h2 id="interests">Interests</h2>
        {s.audience !== "young" && (
          <p>
            See a suggested question on{" "}
            <Link className="under" to="/">
              Today
            </Link>{" "}
            as soon as you add an interest. Choose Create lesson to research it.
          </p>
        )}
        <div className="chips">
          {choices.map((t) => (
            <button
              type="button"
              key={t}
              disabled={!s.interests.includes(t) && s.interests.length >= 50}
              aria-pressed={s.interests.includes(t)}
              onClick={() => toggle(t)}
            >
              {s.interests.includes(t) && <Check />}
              {t}
            </button>
          ))}
        </div>
        <form
          className="spread"
          onSubmit={(e) => {
            e.preventDefault();
            if (!s.interests.includes(interest.trim())) toggle(interest.trim());
            setInterest("");
          }}
        >
          <input
            type="text"
            placeholder="Add an interest"
            aria-label="New interest"
            maxLength={80}
            value={interest}
            onChange={(e) => setInterest(e.target.value)}
          />
          <button type="submit" disabled={!interest.trim() || s.interests.length >= 50}>
            Add <Plus />
          </button>
        </form>
        {s.muted.length > 0 && (
          <button type="button" className="under" onClick={() => update({ muted: [], edition: null })}>
            Restore skipped lessons ({s.muted.length})
          </button>
        )}
      </section>
      {morning && canManageSources && s.audience !== "young" && (
        <Morning
          {...morning}
          state={s}
          update={update}
          canResearch={canResearch}
          onRun={() => refreshUsage((v) => v + 1)}
        />
      )}
      <section>
        <h2>Reading preferences</h2>
        {s.audience !== "young" && (
          <>
            <p>How well do you know each subject? Leave it on Automatic to adapt as you review lessons.</p>
            {s.interests.map((topic) => (
              <label className="familiarity" key={topic}>
                {topic}
                <select
                  value={s.familiarity?.find((f) => f.topic === topic)?.level ?? ""}
                  onChange={(e) => {
                    const level = e.currentTarget.value;
                    const keep = (s.familiarity ?? []).filter((f) => f.topic !== topic);
                    if (level === "new" || level === "familiar" || level === "experienced") keep.push({ topic, level });
                    update({ familiarity: keep.slice(-100) });
                  }}
                >
                  <option value="">Automatic</option>
                  <option value="new">New to this</option>
                  <option value="familiar">I know the basics</option>
                  <option value="experienced">Experienced</option>
                </select>
              </label>
            ))}
          </>
        )}
        {s.audience === "young" && (
          <>
            {" "}
            <p>Starting level for the illustrated collection</p>
            <div className="choice">
              {levels.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={s.level === id} onClick={() => update({ level: id })}>
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        <label>
          Audience{" "}
          <select
            id="audience"
            value={s.audience}
            onChange={(e) => {
              const audience = e.target.value as Shelf["audience"];
              update({
                audience,
                morning: audience === "young" ? "off" : s.morning,
                level: audience === "young" ? "simple" : s.level,
                edition: null,
              });
            }}
          >
            {profiles.map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <small>
          {s.audience === "young"
            ? "Young reader hides personal lessons and turns off AI lesson creation and morning lessons. Your interests stay saved."
            : "Young reader uses simpler text, hides personal lessons and turns off AI lesson creation and morning lessons."}{" "}
          Anyone with access can change this preference.
        </small>
      </section>
      {s.audience !== "young" && (
        <p>
          <Link className="under" to="/">
            Back to Today <ArrowRight />
          </Link>
        </p>
      )}
      {history.length > 0 && (
        <section>
          <h2>Looking back</h2>
          <p>
            You’ve reviewed {history.length} {history.length === 1 ? "lesson" : "lessons"} and practiced recall{" "}
            {attempts === 1 ? "once" : attempts + " times"}.
          </p>
          <Link className="under" to="/review">
            {due ? `${due} ready for review` : "Your review schedule"} <ArrowRight />
          </Link>
        </section>
      )}
      {canResearch && (s.audience !== "young" || canManageSources) && <Usage key={usageRevision} onPaused={onPaused} />}
    </main>
  );
}
