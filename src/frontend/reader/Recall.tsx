import { Check } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Lesson, reviewResult, type Shelf } from "../../shared/reading";
import type { Update } from "./useShelf";

type Props = { lesson: Lesson; state: Shelf; update: Update; today: string };
export function Recall({ lesson: l, state, update, today, practice }: Props & { practice?: boolean }) {
  const [answer, setAnswer] = useState("");
  const [revealed, reveal] = useState(false);
  const [done, setDone] = useState(false);
  const old = state.history[l.id];
  function rate(remembered: boolean) {
    update({
      history: { ...state.history, [l.id]: reviewResult(old, today, remembered, answer) },
      first: false,
      last: today,
    });
    setDone(true);
  }
  return (
    <section className="recall">
      <div className="eyebrow">{practice ? l.trail : "A question to take away"}</div>
      <h2>{l.question}</h2>
      {practice && (
        <Link className="under" to={"/read/" + l.id}>
          Revisit the lesson
        </Link>
      )}
      {!revealed ? (
        <>
          <textarea
            rows={3}
            value={answer}
            maxLength={1500}
            aria-label="Your answer"
            placeholder="Think it through, or write it here…"
            onChange={(e) => setAnswer(e.target.value)}
          />
          <button className="action" type="button" onClick={() => reveal(true)}>
            Show the answer
          </button>
          {old?.answer && (
            <details>
              <summary>My previous answer</summary>
              <p>{old.answer}</p>
            </details>
          )}
        </>
      ) : (
        <>
          {answer && <p className="hint">You wrote “{answer}”</p>}
          <p>{l.answer}</p>
          {done ? (
            <div role="status">
              <Check /> Next review on {old?.due} ·{" "}
              <Link className="under" to="/review">
                See reviews
              </Link>
            </div>
          ) : (
            <>
              <small>How did it go? This sets your next review.</small>
              <div className="choice">
                <button type="button" onClick={() => rate(false)}>
                  Try tomorrow
                </button>
                <button type="button" onClick={() => rate(true)}>
                  I remembered
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
