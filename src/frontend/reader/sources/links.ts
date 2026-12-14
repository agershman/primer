import { isSourceLink } from "../../../shared/reader-sources";
import type { ServiceId } from "../../../shared/source-catalog";

export function findLink(text: string) {
  const match = text.match(/(?:https?:\/\/|www\.)[^\s<>]+/i)?.[0].replace(/[),.;]+$/, "");
  const bare = text.trim().match(/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>]*)?$/i)?.[0];
  const value = match ? match.replace(/^www\./i, "https://www.") : bare && "https://" + bare;
  return value && isSourceLink(value) ? value : undefined;
}

export type Suggestion = { service: ServiceId; scope: string; private: boolean };

// Recognize a few common app links on the device. Never pass an arbitrary URL
// to a remote account adapter or copy a share link's query string into a scope.
export function suggestAccount(candidate: string): Suggestion | undefined {
  const { hostname, pathname } = new URL(candidate);
  if (hostname.endsWith(".slack.com")) {
    const channel = pathname.match(/^\/(?:archives|client\/[A-Z0-9]+)\/([CG][A-Z0-9]{7,})(?:\/|$)/);
    return { service: "slack", scope: channel?.[1] ?? "", private: true };
  }
  if (hostname === "linear.app") return { service: "linear", scope: "", private: true };
  if (hostname === "app.incident.io") return { service: "incident_io", scope: "", private: true };
  if (hostname === "github.com") {
    const repo = pathname.match(/^\/([\w-]+\/[\w.-]+)(?:\/|$)/);
    if (repo) return { service: "github", scope: repo[1], private: false };
  }
  if (hostname === "notion.so" || hostname.endsWith(".notion.so") || hostname.endsWith(".notion.site")) {
    const id = pathname.replaceAll("-", "").match(/([a-f0-9]{32})\/?$/i);
    return { service: "notion", scope: id?.[1] ?? "", private: !hostname.endsWith(".notion.site") };
  }
}
