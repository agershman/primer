import { ExternalLink } from "lucide-react";
import type { Lesson } from "../../shared/reading";

type Citations = Lesson["sources"];
function References({ text, links }: { text: string; links: Citations }) {
  return text.split(/(\[\d+\])/).map((chunk, i) => {
    const number = Number(/^\[(\d+)\]$/.exec(chunk)?.[1]);
    if (!number) return chunk;
    const ref = links[number - 1];
    return ref ? (
      <sup key={i + chunk}>
        <a
          href={ref.url}
          title={ref.label}
          aria-label={"Source " + number + " · " + ref.label}
          target="_blank"
          rel="noopener noreferrer"
        >
          {number}
        </a>
      </sup>
    ) : null;
  });
}
export function Prose({ body, sources, diagram }: { body: string; sources: Citations; diagram?: string[] }) {
  return (
    <div className="prose">
      {body
        .replaceAll("\\n", "\n")
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((part, i) => {
          const heading = /^#{1,4}\s+/.test(part);
          const text = part.replace(/^#{1,4}\s+/, "").replaceAll("**", "");
          const content = <References key={i + part} text={text} links={sources} />;
          const key = i + "-" + text.slice(0, 15);
          return heading ? <h2 key={key}>{content}</h2> : <p key={key}>{content}</p>;
        })}
      {diagram && (
        <figure className="sequence">
          <figcaption className="eyebrow">Step by step</figcaption>
          <ol>
            {diagram.map((s, i) => (
              <li key={i + s}>
                <References text={s} links={sources} />
              </li>
            ))}
          </ol>
        </figure>
      )}
    </div>
  );
}
export function ReferencesList({ sources }: { sources: Citations }) {
  return (
    <>
      {sources.map((s, i) => (
        <a className="source" key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">
          {i + 1}. {s.label}
          <ExternalLink />
        </a>
      ))}
    </>
  );
}
