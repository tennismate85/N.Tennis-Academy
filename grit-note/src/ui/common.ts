import type { Backend, Profile, Session } from "../lib/api";
import { MEMBER, ed } from "../lib/edition";
import { esc } from "../lib/esc";
import { type Hist, lab, rate } from "../lib/note";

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
  return '<div class="eye"><svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="' + ed("#d7e84a", "#f2b950") + '" stroke="#14232b" stroke-width="2"/><text x="14" y="19.4" text-anchor="middle" font-size="15" fill="#14232b">' + esc(l) + "</text></svg><span>" + esc(t) + "</span></div>";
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

export const PRIVACY_LINE = "記録はあなたとコーチだけが見られます。他の" + MEMBER + "には表示されません。";
export const ADMIN_LINE = "管理画面:閲覧専用です。" + MEMBER + "の記録は変更できません。";

/**
 * 「これまでの記録」:終わった4週間ごとの実行率。受講者のノートとコーチの詳細画面で同じ表示にする。
 * open は開いている期間(data-k の値 → true)
 */
export function histHtml(hist: Hist[] | undefined, open: Record<string, boolean>, title = "これまでの記録") {
  // 記録がまだなくても、今の4週間のレポートは開けるようにする
  if (!hist || !hist.length) return '<section class="hist"><h2>振り返りレポート</h2><p class="lead">今の4週間の、週ごとのテーマと行動ごとの実行率を見られます。4週間が終わって「次の4週間を始める」を押すと、ここに「これまでの記録」が残ります。</p>' +
    '<div class="row2" style="margin:0"><button class="btn" data-a="report">振り返りレポートを見る</button></div></section>';
  let h = '<section class="hist"><h2>' + esc(title) + '</h2><p class="lead">終わった4週間ごとの実行率です。新しい順に並んでいます。</p>' +
    '<div class="row2" style="margin:0 0 10px"><button class="btn" data-a="report">振り返りレポートを見る</button></div>';
  for (let i = hist.length - 1; i >= 0; i--) {
    const x = hist[i], r = rate(x.d, x.n), k = "hist-" + x.start;
    h += '<details class="day" data-k="' + k + '"' + (open[k] ? " open" : "") + "><summary><span>第" + (i + 1) + "期 " + lab(x.start) + "〜" + lab(x.end) + '</span><span class="empty">' + r + "%(" + x.d + "/" + x.n + ")</span></summary>" +
      '<div class="in"><div class="bar" role="img" aria-label="第' + (i + 1) + "期の実行率 " + r + '%"><i style="width:' + r + '%"></i></div>' +
      (x.month ? '<p class="lab">月間目標</p><p class="ro">' + esc(x.month) + "</p>" : "");
    x.weeks.forEach((w, j) => {
      if (!w.n && !w.t && !w.g) return;
      h += '<div class="hw"><b>第' + (j + 1) + "週" + (w.t ? " " + esc(w.t) : "") + '</b><span class="empty">' + (w.n ? rate(w.d, w.n) + "%(" + w.d + "/" + w.n + ")" : "行動なし") + "</span>" +
        (w.g ? '<small>' + esc(w.g) + "</small>" : "") + "</div>";
    });
    h += "</div></details>";
  }
  return h + "</section>";
}
