import { ArrowRight, ArrowUpRight, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { nextDay, type Shelf } from "../../shared/reading";
import { purposes } from "./preferences";
import type { SourceProps } from "./Sources";

type Note = Shelf["notes"][number];
export type Draft = Pick<Note, "text" | "source">;

export function Notes({
  state: s,
  update,
  today,
  canResearch,
  draft,
  clear,
  children,
}: SourceProps & { draft: Draft; clear: () => void; children: React.ReactNode }) {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { text } = draft;
  const [purpose, setPurpose] = useState<Note["purpose"]>("context");
  const [days, setDays] = useState("0");
  const [message, setMessage] = useState("");
  const [addedToToday, setAddedToToday] = useState(false);
  const [visible, setVisible] = useState(5);
  return (
    <div className="notebook">
      {children}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          const id = crypto.randomUUID();
          const teach = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "teach";
          update({
            first: purpose === "reference" ? s.first : false,
            notes: [
              {
                id,
                text: text.trim(),
                source: draft.source,
                purpose,
                added: today,
                until: purpose === "reference" || days === "0" ? null : nextDay(today, Number(days) - 1),
              },
              ...s.notes,
            ],
            edition: null,
          });
          clear();
          setMessage("Note added.");
          setAddedToToday(purpose !== "reference" && s.audience !== "young");
          if (teach) navigate("/ask?note=" + id, { replace: !!hash });
          else if (hash || location.search) navigate("/sources", { replace: true });
        }}
      >
        <div className="choice">
          {purposes.map(([id, label]) => (
            <button type="button" aria-pressed={purpose === id} onClick={() => setPurpose(id)} key={id}>
              {label}
            </button>
          ))}
        </div>
        <small>
          {purpose === "context"
            ? "Today will suggest related reading. With at least 80 characters you can also create a lesson from this note."
            : purpose === "reference"
              ? "Keep this in your notebook without changing daily picks."
              : "Keep a question for later and look for related lessons."}
        </small>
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
        {canResearch && s.audience !== "young" && text.trim().length >= 80 && (
          <button type="submit" value="teach" disabled={s.notes.length >= 160} className="under">
            Save &amp; ask about this <ArrowRight />
          </button>
        )}
        <small role="status">{s.notes.length >= 160 ? "Remove a note to add more." : message}</small>
        {message === "Note added." && addedToToday && !text && (
          <Link className="under" to="/">
            See it on Today <ArrowRight />
          </Link>
        )}
      </form>
      {s.notes.length > 0 && <h2 id="notebook">Your notebook</h2>}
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
          {n.source && (
            <a href={n.source.url} target="_blank" rel="noreferrer" className="under">
              {n.source.label} <ArrowUpRight />
            </a>
          )}
          <p>{n.text}</p>
          {canResearch && s.audience !== "young" && n.text.length < 80 && (
            <small>To ask a question about a passage, add at least 80 characters.</small>
          )}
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
    </div>
  );
}
