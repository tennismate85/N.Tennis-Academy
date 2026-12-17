import type { Backend, Profile, Session } from "../lib/api";
import { esc } from "../lib/esc";

/** 画面上部(ヘッダー)に出す内容 */
export interface Head {
  decl?: string;
  chip?: string;
  /** 常に出す説明(例:記録はあなたとコーチだけが見られます) */
  privacy?: string;
  /** 保存状況など */
  status?: string;
  /** status の横に出すボタン */
  statusAction?: { a: string; label: string };
  nav?: boolean;
  logout?: boolean;
}

/** 1つの画面(受講者ノート、管理画面、ログインなど) */
export interface Screen {
  render(): string;
  head(): Head;
  /** 戻り値 true でイベントを処理済みにする */
  click?(b: HTMLElement, e: MouseEvent): boolean | void;
  input?(e: Event): void;
  change?(e: Event): void;
  keydown?(e: KeyboardEvent): void;
  submit?(form: HTMLFormElement, e: SubmitEvent): void;
  toggle?(d: HTMLDetailsElement): void;
  /** 描画の直後に呼ぶ(フォーカスなど) */
  after?(): void;
  dispose?(): void;
}

export interface Ctx {
  api: Backend;
  session: Session | null;
  profile: Profile | null;
  render(): void;
  /** 入力中の欄があれば描き直さない描画(自動更新用) */
  softRender(): void;
  renderHead(): void;
  logout(): Promise<void>;
  route(): Promise<void>;
  show(s: Screen): void;
}

/** 丸いマーク(コードで描き、文字を中央に置く SVG) */
export function eye(l: string, t: string) {
  return '<div class="eye"><svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#d7e84a" stroke="#14232b" stroke-width="2"/><text x="14" y="19.4" text-anchor="middle" font-size="15" fill="#14232b">' + esc(l) + "</text></svg><span>" + esc(t) + "</span></div>";
}

export function lim<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("TIMEOUT")), ms))]);
}

export function copyText(s: string): boolean {
  let ok = false;
  try { if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(s); ok = true; } } catch { /* 下の方法で試す */ }
  if (!ok) {
    try {
      const ta = document.createElement("textarea");
      ta.value = s; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); document.body.removeChild(ta);
    } catch { /* 失敗を返す */ }
  }
  return ok;
}

export function fmtDate(isoStr: string | null | undefined, withTime = false) {
  if (!isoStr) return "-";
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return "-";
  const s = d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate();
  return withTime ? s + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") : s;
}

export const PRIVACY_LINE = "記録はあなたとコーチだけが見られます。他の受講者には表示されません。";
export const ADMIN_LINE = "管理画面:閲覧専用です。受講者の記録は変更できません。";
