/**
 * 開発・画面確認用のモック(VITE_MOCK=1 のときだけ使われる)。
 * データはこのブラウザの localStorage に入るだけで、権限の保護はない。本番では使わない。
 */
import { ApiError, type AuthEvent, type Backend, type Invite, type PassCfg, type Profile, type Status } from "./api";
import { type Note, P, addD, allDates, blank, today } from "./note";

interface MUser extends Profile { email: string; pw: string; mfa: boolean }
interface MInvite extends Invite { token: string }
interface DB {
  users: MUser[];
  notes: Record<string, { data: unknown; updated: number }>;
  invites: MInvite[];
  pass: Record<string, PassCfg>;
}
const DBK = "grit-mock-db", SK = "grit-mock-session";
export const MOCK_INVITE = "mockinvite0000000000000000000000000000000000";
export const MOCK_MFA_CODE = "000000";

function seed(): DB {
  const now = new Date().toISOString();
  return {
    users: [
      { id: "coach-1", email: "coach@example.com", pw: "coach1234", role: "coach", display_name: "コーチ", status: "active", created_at: now, last_login_at: null, is_minor: false, mfa: false },
      { id: "student-1", email: "student@example.com", pw: "student123", role: "student", display_name: "見本 花子", status: "active", created_at: now, last_login_at: null, is_minor: true, mfa: false },
    ],
    notes: import.meta.env.VITE_PREVIEW === "1" ? { "student-1": { data: previewNote(), updated: Date.now() - 2 * 36e5 } } : {},
    invites: [{ id: "inv-1", token: MOCK_INVITE, memo: "見本の招待", created_at: now, expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), used_at: null, used_by: null }],
    pass: {},
  };
}
/**
 * 見本の画面(VITE_PREVIEW)の「見本 花子」のノート。
 * 「次の4週間を始める」と「これまでの記録」を試せるよう、4週間が終わった直後の状態にしておく(前の4週間の記録も1つ入れる)。
 */
function previewNote(): Note {
  const td = today(), st = blank(td);
  st.goal = { name: "見本 花子", wish: "県大会でベスト8に入る", deadline: "中学3年生の夏までに", scene: "仲間と喜び合っている", why: "テニスが好きで、もっと強くなりたいから", decl: "私は、中学3年生の夏までに、県大会でベスト8に入る。", date: addD(td, -60) };
  st.road.period = "1年"; st.road.result = "1年間で、県大会ベスト8に入る。";
  st.road.f = [{ s: "最後まで戦い抜く体力がある状態", a: ["平日、練習前にランニング30分", "縄跳び15分"] }, { s: "サーブが安定している状態", a: ["練習後にサーブを30球", ""] }, { s: "試合で緊張しても自分らしく打てる状態", a: ["試合前のルーティンを毎回行う", ""] }];
  st.act.start = addD(td, -30);
  st.act.month = "体力とサーブを毎日の習慣にする";
  st.act.weeks = [{ t: "習慣づくり", g: "平日の練習前にランニング" }, { t: "回数を増やす", g: "サーブ練習を毎日" }, { t: "質を上げる", g: "フォームを意識する" }, { t: "振り返り", g: "1か月の成果を確認する" }];
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  allDates(st, td).forEach((k) => {
    const dow = P(k).getDay(); if (dow === 0 || dow === 6) return;
    st.act.days[k] = [{ w: "練習前", t: "ランニング", a: "30分", d: rnd() < 0.8 }, { w: "練習後", t: "サーブ", a: "30球", d: rnd() < 0.65 }];
  });
  // これまでの記録(見本:前の4期間。少しずつ実行率が上がっている)
  const past = [
    { month: "練習の前後にストレッチをする", w: ["始めてみる", "続ける", "時間を決める", "振り返り"], d: [[4, 10], [5, 10], [6, 10], [5, 10]] },
    { month: "練習前のランニングを習慣にする", w: ["週3回", "週4回", "毎日", "振り返り"], d: [[5, 10], [6, 10], [7, 10], [7, 10]] },
    { month: "サーブ練習を毎日続ける", w: ["30球", "40球", "50球", "振り返り"], d: [[7, 10], [6, 10], [8, 10], [8, 10]] },
    { month: "練習前のトレーニングを習慣にする", w: ["習慣づくり", "続ける", "増やす", "振り返り"], d: [[6, 10], [7, 10], [8, 10], [7, 10]] },
  ];
  st.act.hist = past.map((x, i) => {
    const s0 = addD(st.act.start, -28 * (past.length - i));
    const weeks = x.w.map((t, k) => {
      const d = x.d[k][0], n = x.d[k][1], a = Math.ceil(d / 2);
      return { t, g: "", n, d, acts: [{ w: "練習前", a: "30分", t: "ランニング", n: n / 2, d: a }, { w: "練習後", a: "30球", t: "サーブ", n: n / 2, d: d - a }] };
    });
    return { start: s0, end: addD(s0, 27), month: x.month, weeks, n: weeks.reduce((a, w) => a + w.n, 0), d: weeks.reduce((a, w) => a + w.d, 0) };
  });
  return st;
}
/** localStorage が使えない環境(埋め込み表示など)では、メモリに置く */
const mem = new Map<string, string>();
const store = {
  getItem(k: string) { try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; } },
  setItem(k: string, v: string) { try { localStorage.setItem(k, v); } catch { mem.set(k, v); } },
  removeItem(k: string) { try { localStorage.removeItem(k); } catch { mem.delete(k); } },
};
/** 見本データを最初の状態に戻す(デモ用) */
export function resetMock() { store.removeItem(DBK); store.removeItem(SK); }
function read(): DB { try { const r = store.getItem(DBK); if (r) return JSON.parse(r); } catch { /* 壊れていたら作り直す */ } const d = seed(); write(d); return d; }
function write(d: DB) { store.setItem(DBK, JSON.stringify(d)); }
function sess(): { uid: string; aal: "aal1" | "aal2" } | null { try { return JSON.parse(store.getItem(SK) || "null"); } catch { return null; } }
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));

export function createMockBackend(): Backend {
  const listeners: ((e: AuthEvent) => void)[] = [];
  const emit = (e: AuthEvent) => listeners.forEach((cb) => setTimeout(() => cb(e), 0));
  const me = () => { const s = sess(); const u = s && read().users.find((x) => x.id === s.uid); if (!u) throw new ApiError("NO_SESSION"); return { s: s!, u }; };
  const coach = () => { const { s, u } = me(); if (u.role !== "coach" || s.aal !== "aal2" || u.status !== "active") throw new ApiError("FORBIDDEN"); return u; };
  const strip = (u: MUser): Profile => ({ id: u.id, role: u.role, display_name: u.display_name, status: u.status, created_at: u.created_at, last_login_at: u.last_login_at, is_minor: u.is_minor });

  return {
    kind: "mock",
    async getSession() { const s = sess(); const u = s && read().users.find((x) => x.id === s.uid); return u ? { uid: u.id, email: u.email } : null; },
    onAuth(cb) { listeners.push(cb); },
    async signIn(email, pw) {
      await wait();
      const u = read().users.find((x) => x.email === email.trim().toLowerCase() && x.pw === pw);
      if (!u) throw new ApiError("LOGIN_FAILED");
      store.setItem(SK, JSON.stringify({ uid: u.id, aal: "aal1" }));
      emit("SIGNED_IN");
    },
    async signOut() { store.removeItem(SK); emit("SIGNED_OUT"); },
    async inviteStatus(token) {
      await wait();
      const i = read().invites.find((x) => x.token === token);
      if (!i) return "invalid";
      if (i.used_at) return "used";
      if (Date.parse(i.expires_at) <= Date.now()) return "expired";
      return "ok";
    },
    async signUp(i) {
      await wait();
      const d = read();
      const inv = d.invites.find((x) => x.token === i.token);
      if (!inv || inv.used_at || Date.parse(inv.expires_at) <= Date.now()) throw new ApiError("SIGNUP_FAILED");
      if (!i.consent || (i.isMinor && (!i.guardianConsent || !i.guardianName.trim() || !i.guardianContact.trim()))) throw new ApiError("SIGNUP_FAILED");
      if (d.users.some((x) => x.email === i.email.toLowerCase())) throw new ApiError("SIGNUP_FAILED");
      const id = "student-" + Math.random().toString(36).slice(2, 10);
      d.users.push({ id, email: i.email.toLowerCase(), pw: i.password, role: "student", display_name: i.displayName, status: "active", created_at: new Date().toISOString(), last_login_at: null, is_minor: i.isMinor, mfa: false });
      inv.used_at = new Date().toISOString(); inv.used_by = id;
      write(d);
      store.setItem(SK, JSON.stringify({ uid: id, aal: "aal1" }));
      emit("SIGNED_IN");
      return false;
    },
    async requestPasswordReset() { await wait(); },
    async verifyRecovery() { await wait(); throw new ApiError("RECOVERY_LINK"); },
    async updatePassword(pw) { const { u } = me(); const d = read(); d.users.find((x) => x.id === u.id)!.pw = pw; write(d); },
    async changePassword(cur, pw) {
      await wait();
      const { u } = me(); const d = read(); const x = d.users.find((y) => y.id === u.id)!;
      if (x.pw !== cur) throw new ApiError("WRONG_PASSWORD");
      if (cur === pw) throw new ApiError("SAME_PASSWORD");
      x.pw = pw; write(d);
    },
    async myProfile() { await wait(80); const { u } = me(); return strip(u); },
    async touchLogin() { const { u } = me(); const d = read(); d.users.find((x) => x.id === u.id)!.last_login_at = new Date().toISOString(); write(d); },
    async loadNote(uid) {
      await wait();
      const { u } = me();
      if (u.id !== uid || u.status !== "active") return null;
      const n = read().notes[uid];
      return n ? { id: uid, data: n.data, updated: n.updated } : null;
    },
    async saveNote(uid, data) {
      await wait(120);
      if (!navigator.onLine) throw new ApiError("NOTE_SAVE");
      const { u } = me();
      if (u.id !== uid || u.role !== "student" || u.status !== "active") throw new ApiError("FORBIDDEN");
      if (JSON.stringify(data).length > 262144) throw new ApiError("TOO_LARGE");
      const d = read(); const t = Date.now(); d.notes[uid] = { data, updated: t }; write(d);
      return t;
    },
    async deleteMyAccount() {
      const { u } = me(); const d = read();
      d.users = d.users.filter((x) => x.id !== u.id); delete d.notes[u.id]; write(d);
      store.removeItem(SK); emit("SIGNED_OUT");
    },
    async mfaState() {
      const { s, u } = me();
      return { current: s.aal, next: u.mfa ? "aal2" : "aal1", verifiedFactorId: u.mfa ? "mock-factor" : null };
    },
    async mfaEnroll() {
      const qr = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fff"/><text x="60" y="56" font-size="11" text-anchor="middle" font-family="sans-serif">モックのため</text><text x="60" y="72" font-size="11" text-anchor="middle" font-family="sans-serif">QRなし</text></svg>');
      return { factorId: "mock-factor", qr, secret: "MOCKSECRET" };
    },
    async mfaVerify(_f, code) {
      await wait();
      if (code !== MOCK_MFA_CODE) throw new ApiError("MFA_CODE");
      const { s, u } = me(); const d = read(); d.users.find((x) => x.id === u.id)!.mfa = true; write(d);
      store.setItem(SK, JSON.stringify({ ...s, aal: "aal2" }));
    },
    async listNotes() { await wait(); coach(); const d = read(); return Object.keys(d.notes).map((id) => ({ id, data: d.notes[id].data, updated: d.notes[id].updated })); },
    async listProfiles() { coach(); return read().users.filter((x) => x.role === "student").map(strip); },
    async listNoteStamps() { coach(); const d = read(); return Object.keys(d.notes).map((id) => ({ id, updated: d.notes[id].updated })); },
    async getNotes(ids) { coach(); const d = read(); return ids.filter((id) => d.notes[id]).map((id) => ({ id, data: d.notes[id].data, updated: d.notes[id].updated })); },
    watchNotes(cb) {
      // 別のタブでの保存を、保存した人の分だけ届ける
      let last: Record<string, number> = {};
      try { const d = read(); last = Object.fromEntries(Object.keys(d.notes).map((id) => [id, d.notes[id].updated])); } catch { /* 空のまま */ }
      const h = (e: StorageEvent) => {
        if (e.key !== DBK) return;
        const d = read();
        Object.keys(d.notes).forEach((id) => { if (last[id] !== d.notes[id].updated) cb({ type: "upsert", note: { id, data: d.notes[id].data, updated: d.notes[id].updated } }); });
        Object.keys(last).forEach((id) => { if (!d.notes[id]) cb({ type: "delete", id }); });
        last = Object.fromEntries(Object.keys(d.notes).map((id) => [id, d.notes[id].updated]));
      };
      addEventListener("storage", h);
      setTimeout(() => cb({ type: "status", live: true }), 0);
      return () => { removeEventListener("storage", h); };
    },
    async getPasscode() { await wait(); const u = coach(); return read().pass[u.id] || null; },
    async setPasscode(cfg) { const u = coach(); const d = read(); d.pass[u.id] = cfg; write(d); },
    async createInvite(memo, days) {
      const u = coach(); const d = read();
      const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
      const exp = new Date(Date.now() + days * 864e5).toISOString();
      d.invites.unshift({ id: "inv-" + token.slice(0, 8), token, memo, created_at: new Date().toISOString(), expires_at: exp, used_at: null, used_by: null });
      void u; write(d);
      return { token, expires_at: exp };
    },
    async listInvites() { coach(); return read().invites.map(({ token: _t, ...r }) => r); },
    async revokeInvite(id) { coach(); const d = read(); d.invites = d.invites.filter((x) => x.id !== id || x.used_at); write(d); },
    async setStatus(uid, status: Status) { coach(); const d = read(); const x = d.users.find((y) => y.id === uid && y.role === "student"); if (!x) throw new ApiError("NOT_FOUND"); x.status = status; write(d); },
    async deleteStudent(uid) { coach(); const d = read(); d.users = d.users.filter((x) => !(x.id === uid && x.role === "student")); delete d.notes[uid]; write(d); },
  };
}
