import { ArrowRight, Check, FileText, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { nextDay, type Shelf } from "../../shared/reading";
import { levels, profiles, purposes } from "./preferences";
import type { Update } from "./useShelf";

type Purpose = Shelf["notes"][number]["purpose"];

export function World({
  state: s,
  update,
  today,
  trails,
  canResearch,
}: {
  state: Shelf;
  update: Update;
  today: string;
  trails: string[];
  canResearch: boolean;
}) {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [text, setText] = useState(() => new URLSearchParams(hash.slice(1)).get("inbox")?.slice(0, 4000) ?? "");
  const [purpose, setPurpose] = useState<Purpose>("context");
  const [days, setDays] = useState("0");
  const [interest, setInterest] = useState("");
  const [message, setMessage] = useState("");
  const choices = [...new Set([...s.interests, ...trails])];
  const [visible, setVisible] = useState(5);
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
      <div className="eyebrow">Preferences &amp; sources</div>
      <h1>Your world</h1>
      <p>Tell Primer what’s on your mind. Interests and notes help pick the next edition.</p>
      <section>
        <h2>Notes &amp; links</h2>
        <small>
          Paste an idea, a passage or a link. Links aren’t opened automatically. Notes stay private unless you choose to
          use one for an AI lesson.
        </small>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            update({
              first: purpose === "reference" ? s.first : false,
              notes: [
                {
                  id: crypto.randomUUID(),
                  text: text.trim(),
                  purpose,
                  added: today,
                  until: purpose === "reference" || days === "0" ? null : nextDay(today, Number(days) - 1),
                },
                ...s.notes,
              ],
              edition: null,
            });
            setText("");
            setMessage("Note added.");
            if (hash) navigate("/world", { replace: true });
          }}
        >
          <textarea
            rows={4}
            maxLength={4000}
            aria-label="Add a note"
            placeholder="I’m learning how to photograph birds…"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setMessage("");
            }}
          />
          <div className="spread">
            <label className="under">
              <FileText /> Import text
              <input
                className="sr-only"
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                onChange={async (e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (!file) return;
                  try {
                    const t = await file.slice(0, 16000).text();
                    setText(t.slice(0, 4000));
                    setMessage(
                      t.length > 4000
                        ? "Only the first 4,000 characters are shown. Check before saving."
                        : "Check the passage before saving.",
                    );
                  } catch {
                    setMessage("Couldn’t read the file. Try pasting the text.");
                  }
                }}
              />
            </label>
            <small>{text.length} / 4,000</small>
          </div>
          <div className="choice">
            {purposes.map(([id, label]) => (
              <button type="button" aria-pressed={purpose === id} onClick={() => setPurpose(id)} key={id}>
                {label}
              </button>
            ))}
          </div>
          {purpose !== "reference" && (
            <label>
              Use for{" "}
              <select value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="0">As long as I keep it</option>
                <option value="7">A week</option>
                <option value="30">30 days</option>
              </select>
            </label>
          )}
          <button type="submit" disabled={!text.trim() || s.notes.length >= 160} className="action">
            Add note <Plus />
          </button>
          <small role="status">{s.notes.length >= 160 ? "Remove a note to add more." : message}</small>
        </form>
        {s.notes.slice(0, visible).map((n) => (
          <div className="note" key={n.id}>
            <div className="spread">
              <span className="eyebrow">
                {purposes.find(([id]) => id === n.purpose)?.[1]}{" "}
                {n.until && n.purpose !== "reference" ? " · through " + n.until : ""}
              </span>
              <button
                type="button"
                aria-label="Remove note"
                onClick={() => {
                  update({ notes: s.notes.filter((m) => n.id !== m.id), edition: null });
                  setMessage("Note removed.");
                }}
              >
                <Trash2 />
              </button>
            </div>
            <p>{n.text}</p>
            {canResearch && s.audience !== "young" && n.text.length >= 80 && (
              <Link className="under" to={"/ask?note=" + n.id}>
                Ask about this passage <ArrowRight />
              </Link>
            )}
          </div>
        ))}
        {visible < s.notes.length && (
          <button type="button" onClick={() => setVisible(visible + 5)}>
            More notes
          </button>
        )}
      </section>
      <section>
        <h2>Interests</h2>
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
      <section>
        <h2>Reading preferences</h2>
        <p>Choose a starting point. You can change depth on any lesson.</p>
        <div className="choice">
          {levels.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={s.level === id} onClick={() => update({ level: id })}>
              {label}
            </button>
          ))}
        </div>
        <label>
          Audience{" "}
          <select
            value={s.audience}
            onChange={(e) => {
              const audience = e.target.value as Shelf["audience"];
              update({ audience, level: audience === "young" ? "simple" : s.level, edition: null });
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
          Optional. Young reader starts with simpler text and shows the edited collection only. This is a reading
          preference, not a parental lock.
        </small>
      </section>
      {s.audience !== "young" && (
        <section>
          <h2>Work sources</h2>
          <p>Keep the original work briefing separate. Manage your feeds, connected services and budget there.</p>
          <Link to="/work" className="under">
            Open Work <ArrowRight />
          </Link>
          　
          <Link to="/admin/sources" className="under">
            Manage sources
          </Link>
        </section>
      )}
    </main>
  );
}
