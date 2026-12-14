export async function boundedText(res: Response, maxBytes = 1_000_000) {
  if (!res.ok || !res.body) throw Error("Unavailable");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "",
    size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw Error("Too large");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}
