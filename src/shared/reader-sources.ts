export interface ReadingSource {
  id: string;
  label: string;
  kind: "publication" | "connection";
  enabled: boolean;
}
export type SourceList = { canManage: boolean; sources: ReadingSource[] };
export type Excerpt = { title: string; text: string; url?: string };
export type ReaderUsage = { canManage: boolean; estimated: number; limit: number };

// Validate both incoming feed URLs and outbound attribution links.
export function isSourceLink(raw: string) {
  if (!raw || raw.length > 2048 || !/^https:\/\//i.test(raw)) return false;
  try {
    const url = new URL(raw);
    const host = url.hostname;
    return (
      !url.username &&
      !url.password &&
      !url.port &&
      /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(host) &&
      !/\.(?:internal|localhost|local|lan|home|arpa)$/.test(host)
    );
  } catch {
    return false;
  }
}
