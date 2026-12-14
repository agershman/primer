import { isSourceLink, type LinkPreview } from "../../../shared/reader-sources.js";
import { boundedText } from "../../integrations/bounded-text.js";
import { parseFeed } from "../../integrations/feeds.js";
import { fetchWithoutRedirects } from "../../integrations/fixed-fetch.js";

function resolveLink(raw: string | null, base: string) {
  if (!raw) return undefined;
  try {
    const address = new URL(raw, base);
    address.hash = "";
    return isSourceLink(address.href) ? address.href : undefined;
  } catch {
    return undefined;
  }
}
function clean(text: string) {
  return text
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function readPage(html: string, url: string): Promise<LinkPreview> {
  const site = new URL(url);
  let title = "",
    description = "",
    text = "",
    article = "",
    feed: string | undefined,
    channel = "",
    media = false;
  const parser = new HTMLRewriter()
    .on("title", {
      text(t) {
        title += t.text;
      },
    })
    .on("link[href]", {
      element(el) {
        if (
          !feed &&
          /\balternate\b/i.test(el.getAttribute("rel") ?? "") &&
          /application\/(rss|atom)\+xml/i.test(el.getAttribute("type") ?? "")
        ) {
          feed = resolveLink(el.getAttribute("href"), url);
        }
      },
    })
    .on("meta[content]", {
      element(el) {
        const key = (
          el.getAttribute("property") ||
          el.getAttribute("name") ||
          el.getAttribute("itemprop") ||
          ""
        ).toLowerCase();
        const value = el.getAttribute("content") ?? "";
        if (key === "description" || key === "og:description") description = value;
        if (key === "og:title" && !title) title = value;
        if (key === "og:type" && /video|music|audio/i.test(value)) media = true;
        if (key === "channelid") channel = value;
      },
    })
    .on("p", {
      element() {
        text += "\n";
      },
      text(t) {
        if (text.length < 40000) text += t.text;
      },
    })
    .on("article p, main p", {
      element() {
        article += "\n";
      },
      text(t) {
        if (article.length < 40000) article += t.text;
      },
    });
  await parser.transform(new Response(html, { headers: { "Content-Type": "text/html;charset=UTF-8" } })).text();
  if (/(^|\.)youtube\.com$/.test(site.hostname)) {
    channel ||= site.pathname.match(/^\/channel\/([^/]+)/)?.[1] ?? "";
    if (/^UC[\w-]{22}$/.test(channel)) feed = "https://www.youtube.com/feeds/videos.xml?channel_id=" + channel;
    media = true;
  }
  const paragraphs = (article.length >= 80 ? article : text)
    .split("\n")
    .map(clean)
    .filter((p) => p.length >= 25)
    .join("\n\n");
  const body = media ? clean(description) : paragraphs || clean(description);
  return {
    title: clean(title).slice(0, 200) || site.hostname,
    url,
    text: body.slice(0, 32000),
    feed,
    kind: media ? "media" : "article",
  };
}

// Only invoked after the reader chooses to open a public address. Never forward
// request headers, sign-in cookies or URL credentials to a publisher.
export async function inspectLink(raw: string): Promise<LinkPreview> {
  const signal = AbortSignal.timeout(8000);
  let url = resolveLink(raw, raw);
  for (let i = 0; url && i < 4; i++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { Accept: "text/html,application/rss+xml,application/atom+xml,application/xml,text/plain" },
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const next = resolveLink(res.headers.get("location"), url);
      await res.body?.cancel();
      url = next;
      continue;
    }
    const mime = res.headers.get("Content-Type") ?? "";
    if (/^(audio|image|video)\/|application\/(pdf|octet-stream)/i.test(mime)) throw Error("Use file import");
    const rawText = await boundedText(res, 2_500_000);
    if (/<(rss|feed|rdf:RDF)\b/i.test(rawText.slice(0, 1800))) {
      const entries = parseFeed(rawText, "rss", 6);
      if (!entries.length) throw Error("No entries");
      const name = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
      return {
        kind: "feed",
        url,
        title: clean(name.replace(/<!\[CDATA\[|\]\]>/g, "")).slice(0, 200) || new URL(url).hostname,
        feed: url,
        text: "",
      };
    }
    if (mime.startsWith("text/plain") && !/<(?:html|head|p|article)\b/i.test(rawText))
      return { kind: "article", title: new URL(url).hostname, text: rawText.slice(0, 32000), url };
    const page = await readPage(rawText, url);
    if (!page.feed && new URL(url).pathname === "/") {
      const candidate = new URL("/feed", url).href;
      try {
        const response = await fetchWithoutRedirects(candidate, { signal });
        const xml = await boundedText(response);
        if (/<(rss|feed|rdf:RDF)\b/i.test(xml.slice(0, 1800)) && parseFeed(xml, "rss", 1).length) page.feed = candidate;
      } catch {
        /* A site can publish readable articles without a feed. */
      }
    }
    return page;
  }
  throw Error("No public destination");
}
