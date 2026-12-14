import { ArrowRight, ArrowUpRight, FileText, Plus, Trash2 } from "lucide-react";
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
  setDraft,
}: SourceProps & { draft: Draft; setDraft: (draft: Draft) => void }) {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { text } = draft;
  const [purpose, setPurpose] = useState<Note["purpose"]>("context");
  const [days, setDays] = useState("0");
  const [message, setMessage] = useState("");
  const [visible, setVisible] = useState(5);
  return (
    <div className="notebook">
      <small>
        Paste a thought, a link or a passage. Primer never opens links in notes.{" "}
        {canResearch && s.audience !== "young" && "Only passages you choose for a lesson go to AI."}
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
                source: draft.source,
                purpose,
                added: today,
                until: purpose === "reference" || days === "0" ? null : nextDay(today, Number(days) - 1),
              },
              ...s.notes,
            ],
            edition: null,
          });
          setDraft({ text: "" });
          setMessage("Note added.");
          if (hash) navigate("/sources", { replace: true });
        }}
      >
        {draft.source && (
          <div className="spread credit">
            <a href={draft.source.url} className="under" target="_blank" rel="noreferrer">
              {draft.source.label} <ArrowUpRight />
            </a>
            <button type="button" onClick={() => setDraft({ text })}>
              Remove credit
            </button>
          </div>
        )}
        <textarea
          rows={4}
          maxLength={4000}
          aria-label="Add a note"
          placeholder="I’m learning how to photograph birds…"
          value={text}
          onChange={(e) => {
            setDraft({ ...draft, text: e.target.value });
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
                  setDraft({ text: t.slice(0, 4000) });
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
        <small>
          {purpose === "context"
            ? "Primer looks for lessons that match the words in this note."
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
