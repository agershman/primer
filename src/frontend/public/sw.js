// A share is a draft. Intercept multipart shares before network submission so
// the reader can decide whether to send a document to the conversion service.
const inbox = "primer-share-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function share(request) {
  const base = self.location.origin + "/sources";
  try {
    const form = await request.formData();
    const text = [
      ...new Set(["title", "text", "url"].map((k) => form.get(k)).filter((t) => typeof t === "string" && t.trim())),
    ]
      .join("\n")
      .slice(0, 4000);
    const file = form.get("attachment");
    const params = new URLSearchParams();
    if (text) params.set("inbox", text);
    if (file instanceof File && file.size) {
      if (file.size > 8 * 1024 * 1024) return Response.redirect(base + "#shareError=large", 303);
      const cache = await caches.open(inbox);
      for (const old of await cache.keys()) {
        const entry = await cache.match(old);
        if (Number(entry?.headers.get("expires-at") || 0) < Date.now()) await cache.delete(old);
      }
      const key = crypto.randomUUID();
      await cache.put(
        "/shared-file/" + key,
        new Response(file, {
          headers: {
            "Content-Type": file.type || "application/octet-stream",
            "file-name": encodeURIComponent(file.name),
            "expires-at": String(Date.now() + 10 * 60 * 1000),
          },
        }),
      );
      params.set("attachment", key);
      if (form.getAll("attachment").length > 1) params.set("multiple", "1");
    }
    return Response.redirect(base + "#" + params.toString(), 303);
  } catch {
    return Response.redirect(base + "#shareError=failed", 303);
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin === self.location.origin &&
    url.pathname === "/share" &&
    event.request.method === "POST" &&
    event.request.headers.get("content-type")?.startsWith("multipart/form-data")
  ) {
    event.respondWith(share(event.request));
  }
});
