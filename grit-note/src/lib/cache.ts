/**
 * 端末のローカル保存は「ログイン中のユーザーIDごとの一時キャッシュ」だけに使う。
 * キーにユーザーIDを含め、ログアウト時にすべて消す(共用端末で前の人の記録が見えないように)。
 */
import { BIZ, ed } from "./edition";

const PREFIX = ed("grit-note-v1:", "grit-biz-v1:");
export interface Cached { data: unknown; t: number; pending: boolean }

export function readCache(uid: string): Cached | null {
  try {
    const r = localStorage.getItem(PREFIX + uid);
    if (!r) return null;
    const o = JSON.parse(r);
    return o && typeof o === "object" && "data" in o ? { data: o.data, t: +o.t || 0, pending: !!o.pending } : null;
  } catch {
    return null;
  }
}

export function writeCache(uid: string, data: unknown, pending: boolean): boolean {
  try {
    localStorage.setItem(PREFIX + uid, JSON.stringify({ data, t: Date.now(), pending }));
    return true;
  } catch {
    return false;
  }
}

/** 保存されていない変更が端末に残っているか */
export function hasPending(uid: string) {
  const c = readCache(uid);
  return !!(c && c.pending);
}

/** この端末に残るノートのキャッシュをすべて消す(試作版の古いキーも含む) */
export function clearAllCaches() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(PREFIX) || (!BIZ && k.startsWith("grit-note-v1")))) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch {
    /* 保存領域が使えない環境では何もしない */
  }
}
