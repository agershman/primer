import { type Excerpt, isSourceLink } from "../../shared/reader-sources.js";
import type { ServiceId } from "../../shared/source-catalog.js";
import { boundedText } from "./bounded-text.js";
import { fetchWithoutRedirects } from "./fixed-fetch.js";

// Private requests use fixed API origins and never follow redirects. No token,
// provider response or channel contents may appear in errors.
export interface AccountInput {
  service: ServiceId;
  token: string;
  scope: string;
}
type RemoteItem = { title?: string; description?: string; url?: string };
function excerpt({ title, description, url }: RemoteItem): Excerpt {
  const name = (title || "Untitled").trim().slice(0, 200) || "Untitled";
  return {
    title: name,
    text: [name, description?.trim()].filter(Boolean).join("\n\n").slice(0, 3800),
    url: url && isSourceLink(url) ? url : undefined,
  };
}

export async function accountExcerpts({ service, token, scope }: AccountInput): Promise<Excerpt[]> {
  async function read<T>(
    url: string,
    options: { authorization?: string; body?: object; headers?: Record<string, string> } = {},
  ): Promise<T> {
    const res = await fetchWithoutRedirects(url, {
      method: options.body ? "POST" : "GET",

      signal: AbortSignal.timeout(7500),
      headers: {
        "User-Agent": "PrimerReader",
        Accept: "application/json",
        Authorization: options.authorization ?? "Bearer " + token,
        ...options.headers,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    return JSON.parse(await boundedText(res, 1_500_000));
  }
  switch (service) {
    case "github": {
      const repo = scope.replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "");
      if (!/^[\w-]+\/[\w.-]+$/.test(repo) || repo.endsWith("/..") || repo.endsWith("/.")) throw Error();
      const items = await read<{ title: string; body?: string; html_url: string }[]>(
        `https://api.github.com/repos/${repo}/issues?state=all&sort=updated&per_page=6`,
      );
      return items.map((item) => excerpt({ title: item.title, description: item.body, url: item.html_url }));
    }
    case "slack": {
      const channel = scope.match(/^(?:https:\/\/[\w-]+\.slack\.com\/archives\/)?([CG][A-Z0-9]{7,})(?:\/.*)?$/)?.[1];
      if (!channel) throw Error();
      const data = await read<{ ok: boolean; messages: { text: string }[] }>(
        "https://slack.com/api/conversations.history?channel=" + channel + "&limit=6",
      );
      if (!data.ok) throw Error();
      return data.messages
        .filter((m) => m.text)
        .map(({ text }) => excerpt({ title: text.slice(0, 95), description: text.slice(95) }));
    }
    case "linear": {
      if (scope && !/^[0-9a-f-]{36}$/i.test(scope)) throw Error();
      const query = scope
        ? "query($project: ID!){ viewer { assignedIssues(first:6,orderBy:updatedAt,filter:{project:{id:{eq:$project}}}){ nodes { title description url } } } }"
        : "{ viewer { assignedIssues(first:6,orderBy:updatedAt){ nodes { title description url } } } }";
      const result = await read<{ data: { viewer: { assignedIssues: { nodes: RemoteItem[] } } }; errors?: unknown[] }>(
        "https://api.linear.app/graphql",
        {
          authorization: token,
          headers: { "Content-Type": "application/json" },
          body: { query, variables: scope ? { project: scope } : {} },
        },
      );
      if (result.errors?.length) throw Error();
      return result.data.viewer.assignedIssues.nodes.map(excerpt);
    }
    case "incident_io": {
      const data = await read<{ incidents: { name: string; summary?: string; permalink?: string }[] }>(
        "https://api.incident.io/v2/incidents?page_size=6",
      );
      return data.incidents
        .slice(0, 6)
        .map((i) => excerpt({ title: i.name, description: i.summary, url: i.permalink }));
    }
    case "readwise": {
      const data = await read<{ results: { title: string; source_url: string; summary?: string; notes?: string }[] }>(
        "https://readwise.io/api/v3/list/?pageSize=6",
        { authorization: "Token " + token },
      );
      return data.results
        .slice(0, 6)
        .map((i) => excerpt({ title: i.title, description: i.summary || i.notes, url: i.source_url }));
    }
    case "raindrop": {
      if (!/^\d{0,16}$/.test(scope)) throw Error();
      const data = await read<{ items: { title: string; link: string; excerpt?: string }[] }>(
        "https://api.raindrop.io/rest/v1/raindrops/" + (scope || "0") + "?perpage=6",
      );
      return data.items.map((i) => excerpt({ title: i.title, description: i.excerpt, url: i.link }));
    }
    case "notion": {
      const id = scope
        .split(/[?#]/)[0]
        .replaceAll("-", "")
        .match(/([a-f0-9]{32})\/?$/i)?.[1];
      if (!id) throw Error();
      type Block = { type: string } & Record<string, { rich_text?: { plain_text: string }[] }>;
      const { results } = await read<{ results: Block[] }>(
        `https://api.notion.com/v1/blocks/${id}/children?page_size=50`,
        { headers: { "Notion-Version": "2022-06-28" } },
      );
      const text = results
        .map((i) => i[i.type]?.rich_text?.map((t) => t.plain_text).join(""))
        .filter(Boolean)
        .join("\n\n");
      return text ? [excerpt({ title: "Notion page", description: text, url: "https://www.notion.so/" + id })] : [];
    }
  }
}
