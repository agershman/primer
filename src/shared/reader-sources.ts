export interface ReadingSource {
  id: string;
  label: string;
  kind: "publication" | "connection" | "account";
  daily?: boolean;
  failed?: boolean;
  service?: string;
  enabled: boolean;
}
export type SourceList = { canManage: boolean; sources: ReadingSource[]; accountsEnabled?: boolean };
export type Excerpt = { title: string; text: string; url?: string };
export type ReaderUsage = {
  canManage: boolean;
  estimated: number;
  held: number;
  limit: number;
  maximum: number;
  neurons?: number;
  neuronLimit?: number;
  paused: boolean;
  research: number;
  researchFailed: number;
  cloudflareLimited: boolean;
  resetsAt: string;
  researchLimit: number;
  narrations: number;
  narrationLimit: number;
};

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

export type LinkPreview = Excerpt & { url: string; feed?: string; kind: "article" | "feed" | "media" };
export type Discovery = Excerpt & { publication: string; id: string };
export const fileLimit = 8 * 1024 * 1024;
