import { ArrowRight, Bookmark, BookOpen, Layers, NotebookPen, PenLine, Route, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { collection } from "../../shared/collection";
import { editionChoices } from "../../shared/edition";
import { subjectOf } from "../../shared/learning";
import { type Lesson, nextDay, pickEdition, type Shelf } from "../../shared/reading";
import { Article } from "./Article";
import { Ask } from "./Ask";
import { Review, Saved, Trails, YoungReader } from "./Collection";
import { readerDestination } from "./navigation";
import { Sources } from "./Sources";
import { Today } from "./Today";
import { ResearchContext, useEditionJob } from "./useResearch";
import { useShelf } from "./useShelf";
import { World } from "./World";
import "./reader.css";

function calendarDay() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const tabs = [
  ["/", "Today", BookOpen],
  ["/trails", "Trails", Route],
  ["/review", "Review", Layers],
  ["/saved", "Saved", Bookmark],
] as const;

export function Reader() {
  const { data, update, include, error, pending, refreshDaily, setAiPaused, clear, clearing } = useShelf();
  const navigate = useNavigate();
  const { pathname, hash, search } = useLocation();
  const path = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const [today, setToday] = useState(calendarDay);
  const [back, setBack] = useState(false);
  const state = data?.state;
  const discoveries = state?.audience === "young" ? [] : (data?.discoveries ?? []);
  const choices = state ? editionChoices(state, today, data?.following, discoveries) : [];
  const young = state?.audience === "young";
  const samples = path === "/collection";
  const personal = (young ? [] : (data?.lessons ?? [])).map((l) => ({
    ...l,
    trail: subjectOf(l, state?.interests ?? []),
  }));
  const lessons = samples ? collection : personal;
  // Resolve explicit bookmarks, reviews and direct links without seeding the personal edition.
  const library = [...personal, ...collection];
  const morning = personal.find(
    (l) => l.generated && l.date === today && l.id.startsWith("morning-") && !state?.muted.includes(l.id),
  );
  const welcome = !young && !choices.length && !personal.length;
  const byId = (id: string | null) => library.find((l) => l.id === id);
  const due = library
    .filter((l) => state?.history[l.id] && state.history[l.id].due <= today)
    .sort((a, b) => (state?.history[a.id]?.due ?? "").localeCompare(state?.history[b.id]?.due ?? ""));

  useEffect(() => {
    const wake = () => setToday(calendarDay());
    document.addEventListener("visibilitychange", wake);
    const timer = window.setInterval(wake, 60000);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (path === "/world" && (hash === "#audience" || hash === "#interests")) {
      requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "center" }));
    } else if (path === "/world" && hash === "#morning" && data?.canManageSources) {
      requestAnimationFrame(() => document.getElementById("morning")?.scrollIntoView());
    } else if (hash === "#deeper") requestAnimationFrame(() => document.getElementById("deeper")?.scrollIntoView());
    else if (path !== "/world" || hash !== "#ai-usage") window.scrollTo(0, 0);
    document.title =
      path === "/"
        ? "Primer"
        : (path.startsWith("/read/") ? "Read" : path[1].toUpperCase() + path.slice(2)) + " · Primer";
  }, [path, hash, data?.canManageSources]);
  const recent =
    state &&
    Object.entries(state.history)
      .sort((a, b) => b[1].seen.localeCompare(a[1].seen))
      .map(([key]) => byId(key))
      .find((l) => l?.generated);
  useEffect(() => {
    if (path !== "/" || !state || young || welcome || state.edition === today) return;

    const away = !!(state.last && nextDay(state.last, 21) <= today);
    setBack(away);
    const next =
      away &&
      recent &&
      lessons.find((l) => l.trail === recent.trail && !state.history[l.id] && !state.muted.includes(l.id));
    update({
      last: today,
      edition: today,
      featured:
        (next || pickEdition(lessons, state, today, discoveries.map((d) => d.title + " " + d.text).join(" ")))?.id ??
        null,
    });
  }, [path, state, lessons, recent, today, update, discoveries, welcome, young]);
  function open(l: Lesson, deeper = false) {
    if (!l.generated) return navigate("/read/" + l.id);
    include(l);
    setBack(false);
    update({
      first: false,
      featured: l.id,
      last: today,
      edition: today,
      muted: state?.muted.filter((id) => id !== l.id) ?? [],
    });
    navigate("/read/" + l.id + (deeper ? "#deeper" : ""));
  }
  const options = personal.filter((l) => !state?.muted.includes(l.id) && l.id !== state?.featured);
  function surprise() {
    const fresh = options.filter((l) => !state?.history[l.id]);
    const pool = fresh.length ? fresh : options;
    open(pool[Math.floor(Math.random() * pool.length)]);
  }
  const feature =
    personal.find((l) => l.id === state?.featured && !state?.muted.includes(l.id)) ??
    personal.find((l) => !state?.muted.includes(l.id));
  const job = useEditionJob(open, include, !!state && state.audience !== "young", data?.activeJob);
  const ready = job.result && personal.some((l) => l.id === job.result?.lesson.id) ? job.result : undefined;
  const notice = error && (
    <aside className="notice" role="alert">
      {error}{" "}
      <button type="button" onClick={() => window.location.reload()}>
        Reload
      </button>
    </aside>
  );
  const destination = readerDestination(path, hash);
  if (destination) return <Navigate replace to={destination} />;
  if (!data || !state)
    return (
      <div className="edition">
        <div className="paper">
          <header>
            <div className="mast">
              Primer<b>.</b>
            </div>
            <nav aria-hidden="true">
              {tabs.map(([url, label, Icon]) => (
                <Link tabIndex={-1} to={url} key={url} aria-current={path === url ? "page" : undefined}>
                  <Icon />
                  {label}
                </Link>
              ))}
            </nav>
          </header>
          <main className="measure opening" aria-busy={!notice}>
            {notice || (
              <>
                <span className="eyebrow" role="status">
                  Opening your edition…
                </span>
                <div aria-hidden="true" className="skeleton" />
              </>
            )}
          </main>
        </div>
      </div>
    );
  const asking = path === "/ask" || (path === "/" && welcome);
  const current = /^\/read\/[a-z0-9-]+$/.test(path) ? byId(path.split("/")[2]) : undefined;
  const trailNames = Array.from(new Set(lessons.map((l) => l.trail)));
  function content(s: Shelf) {
    if (asking)
      return (
        <Ask
          key={search}
          state={s}
          lessons={young ? collection : personal}
          canResearch={!!data?.canResearch && !data.aiPaused}
          open={open}
          surprise={options.length ? surprise : undefined}
        />
      );
    if (path === "/sources")
      return (
        <Sources
          canConnect={!!data?.canConnect}
          refreshDaily={refreshDaily}
          discoveries={discoveries}
          canManageSources={!!data?.canManageSources}
          state={s}
          today={today}
          update={update}
          canResearch={!!data?.canResearch && !data.aiPaused}
        />
      );
    if (path === "/world")
      return (
        <World
          morning={
            data && {
              paused: !!data.aiPaused,
              busy: job.busy || pending > 0 || !!error,
              clear,
              lessons: data.lessons,
              refreshDaily,
              dailyCount: data.following?.filter((f) => f.enabled && f.daily).length ?? 0,
            }
          }
          onPaused={setAiPaused}
          canManageSources={!!data?.canManageSources}
          canResearch={data?.canResearch ?? false}
          state={s}
          update={update}
          today={today}
          trails={trailNames}
        />
      );
    if (young && (path === "/" || path === "/trails"))
      return <YoungReader interests={s.interests} trails={path === "/trails"} />;
    if (path === "/trails" || path === "/collection")
      return <Trails samples={samples} lessons={lessons} state={s} trailNames={trailNames} />;
    if (path === "/saved") return <Saved saved={s.saved.map(byId).filter((l): l is Lesson => !!l)} />;
    if (path === "/review") return <Review today={today} state={s} update={update} due={due} lessons={library} />;
    if (current)
      return (
        <Article
          key={current.id}
          canManage={!!data?.canManageSources}
          canResearch={!!data?.canResearch && !data.aiPaused}
          lesson={current}
          state={s}
          today={today}
          update={update}
          next={lessons.find(
            (l) => l.trail === current.trail && l.id !== current.id && !s.history[l.id] && !s.muted.includes(l.id),
          )}
        />
      );
    if (path === "/")
      return (
        <Today
          morning={morning}
          choices={choices}
          canResearch={!!data?.canResearch}
          paused={!!data?.aiPaused}
          canSchedule={!!data?.canManageSources}
          saving={pending > 0 || !!error}
          discoveries={discoveries}
          recent={recent}
          feature={feature}
          lessons={lessons}
          state={s}
          today={today}
          update={update}
          back={back}
          onChoose={() => setBack(false)}
        />
      );
    return (
      <main className="measure">
        <h1>{path.startsWith("/read/") ? "Lesson unavailable" : "We couldn’t find that page"}</h1>
        <Link to="/trails" className="under">
          Open Trails
        </Link>
      </main>
    );
  }
  return (
    <div className="edition">
      {clearing && (
        <p role="status" className="notice">
          Clearing selected lessons…
        </p>
      )}
      <div className="paper" inert={clearing}>
        <header>
          <Link to="/" className="mast">
            Primer<b>.</b>
          </Link>
          <nav aria-label="Reader">
            {tabs.map(([url, label, Icon]) => (
              <Link key={url} to={url} aria-current={path === url ? "page" : undefined}>
                <Icon />
                {label}
                {url === "/review" && due.length > 0 && <sup>{due.length}</sup>}
              </Link>
            ))}
          </nav>
          <div className="tools">
            {pending > 0 && <small role="status">Saving…</small>}
            {!asking && (
              <Link to="/ask" aria-label={young ? "Search sample lessons" : "Ask Primer"}>
                <PenLine />
                <span>{young ? "Search samples" : "Ask Primer"}</span>
              </Link>
            )}
            <Link to="/world" className="profile" aria-label="Your world">
              <UserRound />
              <span>Your world</span>
            </Link>
          </div>
        </header>
        {notice}
        <ResearchContext.Provider value={job}>
          {(job.busy || ready || job.alert) && state.audience !== "young" && (
            <aside className="job-status" role={job.alert ? "alert" : "status"}>
              {job.busy ? (
                <>
                  <span className="working" />
                  <span>
                    {job.stage}… <small>You can keep browsing.</small>
                  </span>
                </>
              ) : (
                <>
                  {ready ? (
                    <Link to={"/read/" + ready.lesson.id + (ready.deeper ? "#deeper" : "")} onClick={job.dismiss}>
                      Ready · {ready.lesson.title} <ArrowRight />
                    </Link>
                  ) : (
                    job.alert
                  )}
                  <button type="button" onClick={job.dismiss} aria-label="Dismiss notification">
                    ×
                  </button>
                </>
              )}
            </aside>
          )}
          {content(state)}
        </ResearchContext.Provider>
        <footer>
          <Link to="/world">
            <NotebookPen /> Your world
          </Link>
          {path === "/sources" ? (
            <Link to="/ask">
              {young ? "Search samples" : "Ask Primer"} <ArrowRight />
            </Link>
          ) : (
            <Link to="/sources">
              Your sources <ArrowRight />
            </Link>
          )}
        </footer>
      </div>
    </div>
  );
}
