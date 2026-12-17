/** 管理画面のパスコード(画面ロック)。PBKDF2-SHA256 でハッシュにして保存し、平文は保存しない。 */
import type { PassCfg } from "./api";

export const PASS_ITER = 150000;

function b64(buf: ArrayBuffer | Uint8Array) {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let t = "";
  for (let i = 0; i < a.length; i++) t += String.fromCharCode(a[i]);
  return btoa(t);
}
function unb64(x: string) {
  const b = atob(x), a = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return a;
}

export async function derive(pw: string, salt: Uint8Array, iter: number) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: iter }, k, 256));
}

export async function makePass(pw: string): Promise<PassCfg> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: b64(salt), hash: await derive(pw, salt, PASS_ITER), iter: PASS_ITER };
}

/** 時間が一定になるように比較する */
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function checkPass(pw: string, cfg: PassCfg) {
  return same(await derive(pw, unb64(cfg.salt), cfg.iter || PASS_ITER), cfg.hash);
}
