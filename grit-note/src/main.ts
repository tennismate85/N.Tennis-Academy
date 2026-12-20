import "./style.css";
import { backend } from "./lib/api";
import { clearAllCaches } from "./lib/cache";
import { adminScreen } from "./ui/admin";
import { infoScreen, joinScreen, loginScreen, mfaScreen, resetScreen } from "./ui/auth";
import { type Ctx, type Screen, lim } from "./ui/common";
import { studentHasUnsaved, studentScreen } from "./ui/student";
import { esc } from "./lib/esc";

const $ = (id: string) => document.getElementById(id)!;
let cur: Screen | null = null;
let appUid: string | null = null;        // 受講者ノート/管理画面を表示中のユーザー
let routeSeq = 0;
let recovery = new URLSearchParams(location.search).get("recovery") === "1";
let recoveryBad = false;                 // 再設定メールのリンクを確かめられなかった
let pendingSoft = false;
const touched = new Set<string>();

const loading: Screen = { head: () => ({}), render: () => '<p class="empty">読み込み中…</p>' };

const ctx: Ctx = {
  api: null as never,
  session: null,
  profile: null,
  render,
  softRender,
  renderHead,
  logout,
  route,
  show,
};

function show(s: Screen) {
  if (cur && cur !== s) cur.dispose?.();
  cur = s;
  render();
  scrollTo(0, 0);
}

function renderHead() {
  const h = cur ? cur.head() : {};
  const dd = $("decl"), c = $("chip");
  dd.textContent = h.decl || ""; dd.hidden = !h.decl;
  c.textContent = h.chip || ""; c.hidden = !h.chip;
  const sy = $("sync");
  sy.innerHTML = (h.privacy ? '<span class="priv">' + esc(h.privacy) + "</span>" : "") +
    (h.status ? '<span class="stat-line">' + esc(h.status) + (h.statusAction ? ' <button class="small inline" data-a="' + esc(h.statusAction.a) + '">' + esc(h.statusAction.label) + "</button>" : "") + "</span>" : "");
  sy.hidden = !h.privacy && !h.status;
  $("nav").hidden = !h.nav;
  document.body.classList.toggle("has-nav", !!h.nav);
  $("hlogout").hidden = !h.logout;
}

/** 描き直しの前後で、フォーカスしていた要素を戻す(キーボード操作のため) */
function focusKey(el: Element | null): string | null {
  if (!el || !(el instanceof HTMLElement) || !$("view").contains(el) && !$("nav").contains(el)) return null;
  if (el.id) return "#" + CSS.escape(el.id);
  const d = el.dataset;
  const attrs = ["a", "tab", "p", "d", "i", "k", "w", "s", "m", "id", "ik"].filter((k) => d[k] !== undefined).map((k) => "[data-" + k + '="' + CSS.escape(d[k]!) + '"]');
  return attrs.length ? el.tagName.toLowerCase() + attrs.join("") : null;
}

function render() {
  const key = focusKey(document.activeElement);
  renderHead();
  $("view").innerHTML = cur ? cur.render() : "";
  if (key) {
    const el = document.querySelector<HTMLElement>(key);
    if (el) el.focus({ preventScroll: true });
  }
  cur?.after?.();
}

function isTyping() {
  const ae = document.activeElement as HTMLInputElement | null;
  return !!ae && $("view").contains(ae) && (ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || (ae.tagName === "INPUT" && !ae.readOnly && !["checkbox", "radio", "button"].includes(ae.type)));
}

function softRender() {
  if (isTyping()) { pendingSoft = true; return; }
  pendingSoft = false;
  render();
}

async function logout() {
  const uid = ctx.session?.uid;
  if (uid && ctx.profile?.role === "student" && studentHasUnsaved(uid) &&
      !confirm("まだクラウドに保存されていない変更があります。ログアウトすると、その変更は消えます。ログアウトしますか?")) return;
  cur?.dispose?.(); cur = null; appUid = null;
  routeSeq++;
  await ctx.api.signOut();
  clearAllCaches();
  ctx.session = null; ctx.profile = null;
  show(loginScreen(ctx, "ログアウトしました。"));
}

async function route() {
  const seq = ++routeSeq;
  const api = ctx.api;
  let s = null;
  try { s = await lim(api.getSession(), 10000); } catch { s = null; }
  if (seq !== routeSeq) return;
  ctx.session = s;

  const m = location.hash.match(/^#\/join\/([A-Za-z0-9]{16,128})$/);
  if (m) { appUid = null; show(joinScreen(ctx, m[1])); return; }
  if (recovery) { appUid = null; show(resetScreen(ctx, recoveryBad)); recovery = false; recoveryBad = false; return; }
  if (!s) { appUid = null; ctx.profile = null; show(loginScreen(ctx)); return; }

  if (appUid !== s.uid) show(loading);
  let p;
  try { p = await lim(api.myProfile(), 10000); }
  catch {
    if (seq !== routeSeq) return;
    appUid = null;
    show(infoScreen(ctx, "読み込めませんでした", "アカウント情報を読み込めませんでした。通信を確認して、もう一度お試しください。", { retry: true, logout: true }));
    return;
  }
  if (seq !== routeSeq) return;
  if (!p) { appUid = null; show(infoScreen(ctx, "アカウントが見つかりません", "このアカウントの情報が見つかりませんでした。退会済みか、登録が完了していない可能性があります。コーチに連絡してください。", { logout: true })); return; }
  ctx.profile = p;
  if (p.status === "suspended") { appUid = null; show(infoScreen(ctx, "利用停止中", "このアカウントは、現在利用を停止しています。くわしくはコーチに連絡してください。", { logout: true })); return; }
  if (!touched.has(s.uid)) { touched.add(s.uid); api.touchLogin().catch(() => undefined); }

  if (p.role === "coach") {
    let ms;
    try { ms = await lim(api.mfaState(), 10000); }
    catch { if (seq === routeSeq) show(infoScreen(ctx, "読み込めませんでした", "2段階認証の状態を確認できませんでした。もう一度お試しください。", { retry: true, logout: true })); return; }
    if (seq !== routeSeq) return;
    if (ms.current !== "aal2") { appUid = null; show(mfaScreen(ctx, ms.verifiedFactorId)); return; }
    if (appUid === s.uid) return;
    appUid = s.uid;
    show(adminScreen(ctx));
    return;
  }
  if (appUid === s.uid) return;
  appUid = s.uid;
  show(studentScreen(ctx));
}

// ---------- イベント(画面へ委譲) ----------
document.addEventListener("click", (e) => {
  const b = (e.target as Element).closest("button");
  if (!b) return;
  if (b.id === "hlogout") { logout(); return; }
  cur?.click?.(b as HTMLElement, e);
});
document.addEventListener("input", (e) => cur?.input?.(e));
document.addEventListener("change", (e) => cur?.change?.(e));
document.addEventListener("keydown", (e) => cur?.keydown?.(e));
document.addEventListener("submit", (e) => { e.preventDefault(); cur?.submit?.(e.target as HTMLFormElement, e as SubmitEvent); });
document.addEventListener("toggle", (e) => { const d = e.target as HTMLElement; if (d instanceof HTMLDetailsElement) cur?.toggle?.(d); }, true);
document.addEventListener("focusout", () => { if (pendingSoft) setTimeout(softRender, 0); });

async function boot() {
  show(loading);
  try {
    ctx.api = await backend();
  } catch {
    show({ head: () => ({}), render: () => '<section><h2>設定が必要です</h2><p class="lead">接続先(Supabase)の設定がありません。README の手順に沿って、.env に VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY を設定してください。</p></section>' });
    return;
  }
  if (ctx.api.kind === "mock") document.body.classList.add("mock");
  ctx.api.onAuth(async (ev) => {
    if (ev === "PASSWORD_RECOVERY") { recovery = true; route(); return; }
    if (ev === "SIGNED_OUT") {
      if (!ctx.session) return;
      cur?.dispose?.(); cur = null; appUid = null; clearAllCaches();
      ctx.session = null; ctx.profile = null;
      show(loginScreen(ctx, "ログインの有効期限が切れました。もう一度ログインしてください。"));
      return;
    }
    if (ev === "SIGNED_IN") {
      const s = await ctx.api.getSession();
      if (s && s.uid === appUid) return;   // 同じ人のセッション更新では画面を作り直さない
      if (location.hash.startsWith("#/join/") || recovery) return;
      route();
    }
  });
  addEventListener("hashchange", () => route());
  // パスワード再設定メールのリンク(?type=recovery&token_hash=…)。
  // 要求したのと別のブラウザ(メールアプリの中、ホーム画面のアプリとSafariなど)で開いても使えるよう、ここで確かめる
  const qp = new URLSearchParams(location.search), th = qp.get("token_hash");
  if (th && qp.get("type") === "recovery") {
    recovery = true;
    history.replaceState(null, "", location.pathname);   // リンクの中身をアドレス欄・履歴に残さない
    try { await lim(ctx.api.verifyRecovery(th), 15000); } catch { recoveryBad = true; }
  }
  await route();
}

boot();

if ("serviceWorker" in navigator && import.meta.env.PROD && import.meta.env.VITE_PREVIEW !== "1") {
  addEventListener("load", () => { navigator.serviceWorker.register("./sw.js").catch(() => undefined); });
}
