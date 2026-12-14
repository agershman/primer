import { fileLimit } from "../../../shared/reader-sources";
import { apiPost } from "../../utils/api";

export const textTypes = ".md,.txt,.csv,.srt,.vtt,text/plain,text/markdown";
export const fileTypes = textTypes + ",.pdf,.docx,.xlsx,image/jpeg,image/png,image/webp,.mp3,.m4a,.wav,.ogg,.webm,.aac";
export const localText = (file: File) =>
  /\.(txt|csv|md|srt|vtt)$/i.test(file.name) || /^text\/(plain|markdown|csv)/.test(file.type);

export async function takeShare(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error();
  const cache = await caches.open("primer-share-v1");
  const key = "/shared-file/" + id;
  const item = await cache.match(key);
  if (!item) throw Error();
  await cache.delete(key);
  if (Number(item.headers.get("expires-at") ?? 0) < Date.now()) throw Error();
  const blob = await item.blob();
  return new File([blob], decodeURIComponent(item.headers.get("file-name") || "attachment"), { type: blob.type });
}

async function reducePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((result) => (result ? resolve(result) : reject(Error())), "image/jpeg", 0.88),
    );
    return new File([blob], "photo.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

export async function readFile(file: File) {
  if (file.size > fileLimit || !file.size) throw Error("Choose a nonempty file up to 8 MB.");
  if (localText(file)) {
    const text = await file.slice(0, 320000).text();
    return { text: text.slice(0, 80000), truncated: text.length > 80000 };
  }
  const data = new FormData();
  const input = file.type.startsWith("image/") ? await reducePhoto(file) : file;
  data.set("file", input, "import." + input.name.split(".").pop());
  return apiPost<{ text?: string; truncated?: boolean }>("/reader/import", data);
}
