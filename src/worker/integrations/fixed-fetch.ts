// Workers rejects redirect: "error" before making a request. Ask for the
// first response only and reject redirects here. In particular, a service
// credential must never go to a URL supplied by the upstream server.
export async function fetchWithoutRedirects(url: string, init: Omit<RequestInit, "redirect">) {
  const response = await fetch(url, { ...init, redirect: "manual" });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new Error("Unexpected redirect from source");
  }
  return response;
}
