import { useState } from "react";
import { Link } from "react-router-dom";
import type { Lesson } from "../../shared/reading";
export function Art({ index }: { index: number }) {
  return (
    <div aria-hidden="true" className="plate">
      <div style={{ backgroundPosition: `${(index % 3) * 50}% ${Math.floor(index / 3) * 50}%` }} />
    </div>
  );
}
export function LessonArt({ lesson }: { lesson: Lesson }) {
  const [failed, fail] = useState(false);
  if (!lesson.generated) return <Art index={lesson.art} />;
  if (lesson.illustrated && !failed)
    return (
      <img
        alt=""
        className="editorial-art"
        loading="lazy"
        src={"/api/reader/art/" + lesson.id}
        onError={() => fail(true)}
      />
    );
  return null;
}
export function Preview({ lesson, label }: { lesson: Lesson; label: string }) {
  return (
    <Link className="teaser" to={"/read/" + lesson.id}>
      <div>
        <span className="eyebrow">{label}</span>
        <h3>{lesson.title}</h3>
      </div>
      <LessonArt lesson={lesson} />
    </Link>
  );
}
