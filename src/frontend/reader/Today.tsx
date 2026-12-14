import { ArrowRight, Check, Compass } from "lucide-react";
import { Link } from "react-router-dom";
import type { Discovery } from "../../shared/reader-sources";
import { chooseLesson, type Lesson, pickEdition, preferences } from "../../shared/reading";
import { Art, LessonArt, Preview } from "./Illustration";
import { type BuilderProps, LessonBuilder } from "./LessonBuilder";
import { Listen } from "./Listen";
import type { Update } from "./useShelf";

type Props = BuilderProps & {
  discoveries: Discovery[];
  morning?: Lesson;
  recent?: Lesson;
  feature?: Lesson;
  today: string;
  update: Update;
  back: boolean;
  onChoose: () => void;
};
export function Today(props: Props) {
  const { discoveries, recent, feature, lessons, state, today, update, back, onChoose, choices } = props;
  const alternatives = lessons.filter(
    (l) => l.id !== props.morning?.id && l.id !== feature?.id && !state.muted.includes(l.id),
  );
  const next = alternatives.find((l) => l.trail === feature?.trail && !state.history[l.id]);
  const change =
    alternatives.find((l) => l.trail !== feature?.trail && !state.history[l.id]) ??
    alternatives.find((l) => l.trail !== feature?.trail);
  const relevant = chooseLesson(
    lessons,
    preferences(state, today) + " " + discoveries.map((d) => d.title + " " + d.text).join(" "),
  );
  const personalized = choices.length > 0;
  const prominent = feature && (!personalized || feature.generated || relevant?.id === feature.id);
  if (!feature && !personalized && !props.morning)
    return (
      <main className="measure">
        <h1>Find a new subject</h1>
        <Link className="action" to="/trails">
          Explore trails <ArrowRight />
        </Link>
      </main>
    );
  return (
    <main>
      {back && (
        <div className="return">
          <h1>Welcome back.</h1>
          {recent && (
            <p>
              You were exploring {recent.trail.toLowerCase()}.{" "}
              <Link className="under" to={"/read/" + recent.id}>
                Pick up there
              </Link>
            </p>
          )}
        </div>
      )}
      {props.morning && props.morning.id !== feature?.id && (
        <Preview lesson={props.morning} label="Your morning lesson" />
      )}
      {personalized && <LessonBuilder {...props} />}
      {feature && prominent && (
        <div className="feature">
          <div className="heading">
            <div className="spread">
              <span className="eyebrow">
                {feature.id === props.morning?.id
                  ? "Your morning lesson"
                  : feature.generated
                    ? feature.passage
                      ? "From a passage"
                      : "Researched for you"
                    : "Illustrated collection"}
              </span>
              <Listen lesson={feature} level={state.level} />
            </div>
            <h1>{feature.title}</h1>
            <div className="meta">
              {feature.trail}　·　{Math.max(1, Math.ceil((feature.body.length + feature.intro.length) / 900))} min read
            </div>
          </div>
          <Link className="picture" to={"/read/" + feature.id} aria-label={"Read " + feature.title}>
            <LessonArt lesson={feature} />
          </Link>
          <div className="deck">
            <p>{feature.intro}</p>
            <Link className="action" to={"/read/" + feature.id}>
              Read the lesson <ArrowRight />
            </Link>
            <div className="spread hint">
              <small>
                {state.history[feature.id] ? (
                  <>
                    <Check /> Reviewed
                  </>
                ) : feature.generated ? (
                  feature.date
                ) : relevant?.id === feature.id ? (
                  "A topic match"
                ) : (
                  "Today’s pick"
                )}
              </small>
              <button
                type="button"
                onClick={() => {
                  onChoose();
                  update({ featured: pickEdition(alternatives, state, today)?.id ?? feature.id });
                }}
                disabled={!alternatives.length}
              >
                <Compass /> Another pick
              </button>
            </div>
          </div>
        </div>
      )}
      {discoveries.length > 0 && (
        <section className="dispatch">
          <div className="spread">
            <h2>From your sources</h2>
            <Link className="under" to="/sources?following">
              Manage
            </Link>
          </div>
          <small>Recent excerpts, selected by your subscriptions. Check the original before relying on a claim.</small>
          {discoveries.map((p) => (
            <Link className="directory-item" key={p.id} to={"/sources?from=" + encodeURIComponent(p.id)}>
              <span>
                <span className="eyebrow">{p.publication}</span>
                <h3>{p.title}</h3>
                <small>{p.text.slice(p.title.length).trim().slice(0, 170)}</small>
              </span>
              <ArrowRight />
            </Link>
          ))}
        </section>
      )}
      {state.audience !== "young" ? (
        <>
          {alternatives.length > 0 && (
            <section className="recent">
              <div className="spread">
                <h2>Recent lessons</h2>
                <Link to="/trails" className="under">
                  All lessons
                </Link>
              </div>
              {alternatives.slice(0, 3).map((l) => (
                <Preview key={l.id} lesson={l} label={l.trail} />
              ))}
            </section>
          )}
          <Link to="/ask" className="under">
            Ask another question <ArrowRight />
          </Link>
        </>
      ) : (
        <div className="pair">
          {feature && !prominent ? (
            <Preview lesson={feature} label="Illustrated collection" />
          ) : (
            change && <Preview lesson={change} label="A change of subject" />
          )}
          {next && feature && prominent ? (
            <Preview lesson={next} label={"More in " + feature.trail} />
          ) : (
            <Link to="/ask" className="teaser">
              <div>
                <span className="eyebrow">Ask Primer</span>
                <h3>What else are you curious about?</h3>
              </div>
              <Art index={8} />
            </Link>
          )}
        </div>
      )}
    </main>
  );
}
