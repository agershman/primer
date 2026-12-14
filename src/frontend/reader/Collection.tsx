import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { Lesson, Shelf } from "../../shared/reading";
import { Preview } from "./Illustration";
import { Recall } from "./Recall";
import type { Update } from "./useShelf";
export function Trails({
  lessons,
  state: s,
  trailNames,
  samples,
}: {
  samples: boolean;
  lessons: Lesson[];
  state: Shelf;
  trailNames: string[];
}) {
  return (
    <main className="measure">
      <div className="eyebrow">{samples ? "Illustrated collection" : "Your library"}</div>
      <h1>{samples ? "Sample lessons" : "Learning trails"}</h1>
      {samples ? (
        <p>These examples are separate from your personal lessons.</p>
      ) : (
        <p>
          Follow a subject, or{" "}
          <Link className="under" to="/ask">
            start with a question
          </Link>
          .
        </p>
      )}
      {!samples && (
        <section>
          <h2>Recent lessons</h2>
          {lessons.length ? (
            lessons.slice(0, 5).map((l) => (
              <Link key={l.id} className="recent-row" to={"/read/" + l.id}>
                <span>
                  {l.title}
                  <small>
                    {l.trail} · {l.date}
                  </small>
                </span>
                <ArrowRight />
              </Link>
            ))
          ) : (
            <p>Your lessons will appear here automatically. You can bookmark favorites in Saved.</p>
          )}
        </section>
      )}
      {trailNames.map((trail) => {
        const items = lessons.filter((l) => l.trail === trail);
        const count = items.filter((l) => s.history[l.id]).length;
        return (
          <section key={trail}>
            <div className="spread">
              <h2>{trail}</h2>
              <small>
                {count} of {items.length} reviewed
              </small>
            </div>
            {items.map((l) => (
              <Preview
                key={l.id}
                lesson={l}
                label={s.history[l.id] ? "Reviewed" : l.generated ? "From your question" : "Explore"}
              />
            ))}
          </section>
        );
      })}
      {!samples && (
        <Link className="under" to="/collection">
          Browse sample lessons
        </Link>
      )}
    </main>
  );
}
export function Saved({ saved }: { saved: Lesson[] }) {
  return (
    <main className="measure">
      <h1>Saved</h1>
      {saved.length ? (
        saved.map((l) => <Preview key={l.id} lesson={l} label={l.generated ? l.trail : "Sample lesson · " + l.trail} />)
      ) : (
        <>
          <p>Tap the bookmark on a lesson to keep it here.</p>
          <Link className="action" to="/trails">
            Browse your trails <ArrowRight />
          </Link>
        </>
      )}
      <Link className="under" to="/sources">
        Your notes and links
      </Link>
    </main>
  );
}
export function Review({
  state: s,
  lessons,
  today,
  due,
  update,
}: {
  state: Shelf;
  lessons: Lesson[];
  today: string;
  due: Lesson[];
  update: Update;
}) {
  const review = lessons
    .filter((l) => s.history[l.id])
    .sort((a, b) => s.history[a.id].due.localeCompare(s.history[b.id].due));
  return (
    <main className="measure">
      <div className="eyebrow">In your own words</div>
      <h1>Review</h1>
      {due.length ? (
        <>
          <p>{due.length} ready to revisit</p>
          <Recall key={due[0].id} lesson={due[0]} state={s} update={update} today={today} practice />
        </>
      ) : (
        <p>
          {review.length
            ? "You’re caught up for today."
            : "Try the question at the end of a lesson. Primer will bring it back here."}
        </p>
      )}
      {review.length > 0 && (
        <section>
          <h2>On your shelf</h2>
          {review.map((lesson) => (
            <Preview
              key={lesson.id}
              lesson={lesson}
              label={s.history[lesson.id].due <= today ? "Ready now" : "Next · " + s.history[lesson.id].due}
            />
          ))}
        </section>
      )}
      <Link className="under" to="/trails">
        Find another lesson
      </Link>
    </main>
  );
}
