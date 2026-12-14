import { Link } from "react-router-dom";
import type { Lesson } from "../../shared/reading";
export function Art({ index }: { index: number }) {
  return (
    <div aria-hidden="true" className="plate">
      <div style={{ backgroundPosition: `${(index % 3) * 50}% ${Math.floor(index / 3) * 50}%` }} />
    </div>
  );
}
export function Preview({ lesson, label }: { lesson: Lesson; label: string }) {
  return (
    <Link className="teaser" to={"/read/" + lesson.id}>
      <div>
        <span className="eyebrow">{label}</span>
        <h3>{lesson.title}</h3>
      </div>
      <Art index={lesson.art} />
    </Link>
  );
}
