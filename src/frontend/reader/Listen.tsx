import { Headphones, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Lesson, Shelf } from "../../shared/reading";
export function Listen({ lesson: l, level }: { lesson: Lesson; level: Shelf["level"] }) {
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState(false);
  const stop = useRef<() => void>(() => {});
  const url = "/api/reader/audio/" + l.id + "?level=" + level;
  useEffect(() => {
    if (url) setSpeaking(false);
    setError(false);
    return () => stop.current();
  }, [url]);
  function play() {
    if (speaking) {
      stop.current();
      setSpeaking(false);
      return;
    }
    const audio = new Audio(url);
    setSpeaking(true);
    setError(false);
    let active = true;
    let fallback = false;
    const end = () => {
      if (active) setSpeaking(false);
    };
    const fail = () => {
      if (active) setError(true);
      end();
    };
    stop.current = () => {
      active = false;
      audio.pause();
      audio.removeAttribute("src");
      if (fallback && window.speechSynthesis) window.speechSynthesis.cancel();
    };
    audio.onended = end;
    function local() {
      if (!active || fallback) return;
      fallback = true;
      if (!window.speechSynthesis) {
        fail();
        return;
      }
      const speech = new SpeechSynthesisUtterance(
        [
          l.title,
          l.intro,
          level === "simple" ? l.simple : l.body,
          level === "deep" ? (l.dive?.body ?? l.deep) : "",
          l.tryIt,
        ]
          .join(". ")
          .replace(/\[\d+\]|##/g, ""),
      );
      speech.onend = end;
      speech.onerror = fail;
      window.speechSynthesis.speak(speech);
    }
    if (import.meta.env.DEV && import.meta.env.MODE === "demo") {
      local();
      return;
    }
    audio.onerror = local;
    audio.play().catch(local);
  }
  return (
    <button type="button" onClick={play}>
      {speaking ? (
        <>
          <Square />
          Stop
        </>
      ) : (
        <>
          <Headphones />
          {error ? "Retry audio" : "Listen"}
        </>
      )}
    </button>
  );
}
