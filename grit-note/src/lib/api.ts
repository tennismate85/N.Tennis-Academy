/**
 * データベースと認証へのアクセスは、このモジュールの Backend インターフェースだけを通す。
 * 将来サービスを変えるときは、Backend の実装を差し替えるだけで画面のコードは直さない。
 */
export type Role = "student" | "coach";
export type Status = "active" | "suspended";
export type InviteState = "ok" | "used" | "expired" | "invalid";

export interface Session { uid: string; email: string }
export interface Profile {
  id: string;
  role: Role;
  display_name: string;
  status: Status;
  created_at: string;
  last_login_at: string | null;
  is_minor: boolean;
}
export interface RemoteNote { id: string; data: unknown; updated: number }
/** 管理画面の自動更新で届く変化。保存した1人分だけが届く */
export type NoteChange =
  | { type: "upsert"; note: RemoteNote }
  | { type: "delete"; id: string }
  | { type: "status"; live: boolean };
export interface NoteStamp { id: string; updated: number }
export interface PassCfg { salt: string; hash: string; iter: number }
export interface Invite { id: string; memo: string; created_at: string; expires_at: string; used_at: string | null; used_by: string | null }
export interface SignUpInput {
  token: string; email: string; password: string; displayName: string;
  consent: boolean; isMinor: boolean; guardianName: string; guardianContact: string; guardianConsent: boolean;
}
export interface MfaState { current: "aal1" | "aal2"; next: "aal1" | "aal2"; verifiedFactorId: string | null }
export interface MfaEnroll { factorId: string; qr: string; secret: string }

export type AuthEvent = "SIGNED_IN" | "SIGNED_OUT" | "PASSWORD_RECOVERY" | "OTHER";

export class ApiError extends Error {
  constructor(public code: string, message?: string) { super(message || code); }
}

export interface Backend {
  readonly kind: "supabase" | "mock";
  getSession(): Promise<Session | null>;
  onAuth(cb: (e: AuthEvent) => void): void;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  inviteStatus(token: string): Promise<InviteState>;
  /** 戻り値 true: 確認メールの承認が必要(まだログインしていない) */
  signUp(input: SignUpInput): Promise<boolean>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  /** 再設定メールのリンク(token_hash)を確かめてログインする。どのブラウザで開いても使える */
  verifyRecovery(tokenHash: string): Promise<void>;
  /** ログイン中に、今のパスワードを確かめてから変更する。違えば ApiError("WRONG_PASSWORD") */
  changePassword(current: string, next: string): Promise<void>;

  myProfile(): Promise<Profile | null>;
  touchLogin(): Promise<void>;
  loadNote(uid: string): Promise<RemoteNote | null>;
  saveNote(uid: string, data: unknown): Promise<number>;
  deleteMyAccount(): Promise<void>;

  mfaState(): Promise<MfaState>;
  mfaEnroll(): Promise<MfaEnroll>;
  mfaVerify(factorId: string, code: string): Promise<void>;

  listNotes(): Promise<RemoteNote[]>;
  /** 全員分の「最終更新日時」だけ(本文は含まない。差分の確認用で通信量が小さい) */
  listNoteStamps(): Promise<NoteStamp[]>;
  /** 指定した受講者のノートだけを読む */
  getNotes(ids: string[]): Promise<RemoteNote[]>;
  listProfiles(): Promise<Profile[]>;
  /** ノートが保存されたら、その1人分の変化を cb に渡す。戻り値で購読を止める */
  watchNotes(cb: (c: NoteChange) => void): () => void;
  getPasscode(): Promise<PassCfg | null>;
  setPasscode(cfg: PassCfg): Promise<void>;
  createInvite(memo: string, days: number): Promise<{ token: string; expires_at: string }>;
  listInvites(): Promise<Invite[]>;
  revokeInvite(id: string): Promise<void>;
  setStatus(uid: string, status: Status): Promise<void>;
  deleteStudent(uid: string): Promise<void>;
}

let impl: Backend | null = null;

export async function backend(): Promise<Backend> {
  if (impl) return impl;
  if (import.meta.env.VITE_MOCK === "1") {
    const m = await import("./mock-backend");
    impl = m.createMockBackend();
  } else {
    const s = await import("./supabase-backend");
    impl = s.createSupabaseBackend(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
  }
  return impl;
}

/** 招待リンクの URL(トークンはフラグメントに入れ、サーバーのログに残らないようにする) */
export function inviteUrl(token: string) {
  const u = new URL(location.href);
  u.search = "";
  u.hash = "#/join/" + token;
  return u.toString();
}
