import type { Env } from "../../types.js";

const encoder = new TextEncoder();
export function base64(bytes: Uint8Array) {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
  if (native) return native.call(bytes);
  let text = "";
  for (let start = 0; start < bytes.length; start += 8192)
    text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  return btoa(text);
}
function decode(text: string) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}
function key(env: Env) {
  if (!env.READER_VAULT_KEY) throw Error("Account storage unavailable");
  return crypto.subtle.importKey("raw", decode(env.READER_VAULT_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function seal(env: Env, context: string, data: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) },
    await key(env),
    encoder.encode(JSON.stringify(data)),
  );
  return base64(iv) + "." + base64(new Uint8Array(bytes));
}
export async function unseal<T>(env: Env, context: string, stored: string): Promise<T> {
  const [nonce, cipher] = stored.split(".");
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(nonce), additionalData: encoder.encode(context) },
    await key(env),
    decode(cipher),
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}
