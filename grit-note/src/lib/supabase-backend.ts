import { APP_NAME } from "./edition";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ApiError, type AuthEvent, type Backend, type Invite, type InviteState, type NoteChange, type Profile, type RemoteNote, type SignUpInput } from "./api";

const PROFILE_COLS = "id,role,display_name,status,created_at,last_login_at,is_minor";

/** エラーの本文(受講者の記録や氏名を含み得る)はログに出さず、コードだけを投げる */
function fail(code: string, e?: { status?: number; code?: string } | null): never {
  if (e && e.status === 429) throw new ApiError("RATE_LIMIT");
  throw new ApiError(code + (e && e.code ? ":" + e.code : ""));
}

function appUrl(extra = "") {
  return location.origin + location.pathname + extra;
}

export function createSupabaseBackend(url: string, key: string): Backend {
  if (!url || !key) throw new ApiError("CONFIG", "VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY を設定してください");
  const sb: SupabaseClient = createClient(url, key, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "grit-auth" },
  });

  async function uid() {
    const { data } = await sb.auth.getSession();
    const id = data.session?.user.id;
    if (!id) throw new ApiError("NO_SESSION");
    return id;
  }

  const api: Backend = {
    kind: "supabase",

    async getSession() {
      const { data } = await sb.auth.getSession();
      const u = data.session?.user;
      return u ? { uid: u.id, email: u.email || "" } : null;
    },

    onAuth(cb) {
      sb.auth.onAuthStateChange((event) => {
        const e: AuthEvent = event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "PASSWORD_RECOVERY" ? event : "OTHER";
        // コールバック内で Supabase を await するとデッドロックするため、次のタスクで呼ぶ
        setTimeout(() => cb(e), 0);
      });
    },

    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        if (error.status === 429) throw new ApiError("RATE_LIMIT");
        if (error.code === "email_not_confirmed") throw new ApiError("EMAIL_NOT_CONFIRMED");
        throw new ApiError("LOGIN_FAILED");
      }
    },

    async signOut() {
      await sb.auth.signOut({ scope: "local" }).catch(() => undefined);
    },

    async inviteStatus(token) {
      const { data, error } = await sb.rpc("invite_status", { p_token: token });
      if (error) fail("INVITE_CHECK", error);
      return (data as InviteState) || "invalid";
    },

    async signUp(i: SignUpInput) {
      const { data, error } = await sb.auth.signUp({
        email: i.email,
        password: i.password,
        options: {
          emailRedirectTo: appUrl(),
          data: {
            invite_token: i.token,
            display_name: i.displayName,
            consent: i.consent,
            is_minor: i.isMinor,
            guardian_name: i.isMinor ? i.guardianName : "",
            guardian_contact: i.isMinor ? i.guardianContact : "",
            guardian_consent: i.isMinor ? i.guardianConsent : false,
          },
        },
      });
      if (error) {
        if (error.status === 429) throw new ApiError("RATE_LIMIT");
        if (error.code === "weak_password") throw new ApiError("WEAK_PASSWORD");
        throw new ApiError("SIGNUP_FAILED");
      }
      return !data.session;
    },

    async requestPasswordReset(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl("?recovery=1") });
      if (error) fail("RESET_FAILED", error);
    },

    async verifyRecovery(tokenHash) {
      const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (error) fail("RECOVERY_LINK", error);
    },

    async updatePassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) {
        if (error.code === "weak_password") throw new ApiError("WEAK_PASSWORD");
        if (error.code === "same_password") throw new ApiError("SAME_PASSWORD");
        fail("UPDATE_PASSWORD", error);
      }
    },

    async changePassword(current, next) {
      const { data } = await sb.auth.getSession();
      const email = data.session?.user.email;
      if (!email) throw new ApiError("NO_SESSION");
      // 今のパスワードを確かめる(同じ人の再ログインなので、画面は作り直されない)
      const r = await sb.auth.signInWithPassword({ email, password: current });
      if (r.error) {
        if (r.error.status === 429) throw new ApiError("RATE_LIMIT");
        throw new ApiError("WRONG_PASSWORD");
      }
      await api.updatePassword(next);
    },

    async myProfile() {
      const id = await uid();
      const { data, error } = await sb.from("profiles").select(PROFILE_COLS).eq("id", id).maybeSingle();
      if (error) fail("PROFILE_LOAD", error);
      return (data as Profile) || null;
    },

    async touchLogin() {
      await sb.rpc("touch_login");
    },

    async loadNote(id) {
      const { data, error } = await sb.from("notes").select("data,updated_at").eq("user_id", id).maybeSingle();
      if (error) fail("NOTE_LOAD", error);
      if (!data) return null;
      return { id, data: data.data, updated: Date.parse(data.updated_at) || 0 };
    },

    async saveNote(id, data) {
      const { data: row, error } = await sb.from("notes").upsert({ user_id: id, data }, { onConflict: "user_id" }).select("updated_at").single();
      if (error) fail("NOTE_SAVE", error);
      return Date.parse(row.updated_at) || Date.now();
    },

    async deleteMyAccount() {
      const { error } = await sb.rpc("delete_my_account");
      if (error) fail("DELETE_ACCOUNT", error);
      await api.signOut();
    },

    async mfaState() {
      const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (a.error) fail("MFA_STATE", a.error);
      const f = await sb.auth.mfa.listFactors();
      if (f.error) fail("MFA_STATE", f.error);
      const v = (f.data.totp || []).find((x) => x.status === "verified");
      return {
        current: a.data.currentLevel === "aal2" ? "aal2" : "aal1",
        next: a.data.nextLevel === "aal2" ? "aal2" : "aal1",
        verifiedFactorId: v ? v.id : null,
      };
    },

    async mfaEnroll() {
      const f = await sb.auth.mfa.listFactors();
      for (const x of f.data?.all || []) {
        if (x.status !== "verified") await sb.auth.mfa.unenroll({ factorId: x.id });
      }
      const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: APP_NAME + " " + new Date().toISOString().slice(0, 10) });
      if (error) fail("MFA_ENROLL", error);
      return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
    },

    async mfaVerify(factorId, code) {
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) {
        if (error.status === 429) throw new ApiError("RATE_LIMIT");
        throw new ApiError("MFA_CODE");
      }
    },

    async listNotes() {
      const { data, error } = await sb.from("notes").select("user_id,data,updated_at");
      if (error) fail("NOTES_LIST", error);
      return (data || []).map((r): RemoteNote => ({ id: r.user_id, data: r.data, updated: Date.parse(r.updated_at) || 0 }));
    },

    async listNoteStamps() {
      const { data, error } = await sb.from("notes").select("user_id,updated_at");
      if (error) fail("NOTES_STAMPS", error);
      return (data || []).map((r) => ({ id: r.user_id as string, updated: Date.parse(r.updated_at) || 0 }));
    },

    async getNotes(ids) {
      const out: RemoteNote[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await sb.from("notes").select("user_id,data,updated_at").in("user_id", ids.slice(i, i + 100));
        if (error) fail("NOTES_GET", error);
        (data || []).forEach((r) => out.push({ id: r.user_id, data: r.data, updated: Date.parse(r.updated_at) || 0 }));
      }
      return out;
    },

    async listProfiles() {
      const { data, error } = await sb.from("profiles").select(PROFILE_COLS).eq("role", "student").order("created_at", { ascending: false });
      if (error) fail("PROFILES_LIST", error);
      return (data || []) as Profile[];
    },

    watchNotes(cb) {
      // 届いた行(保存した1人分)だけを渡す。全員分を読み直さないので、通信量が人数に比例して増えない
      const ch = sb
        .channel("grit-notes-admin")
        .on("postgres_changes", { event: "*", schema: "public", table: "notes" }, (p) => {
          let c: NoteChange | null = null;
          if (p.eventType === "DELETE") {
            const id = (p.old as { user_id?: string }).user_id;
            if (id) c = { type: "delete", id };
          } else {
            const r = p.new as { user_id?: string; data?: unknown; updated_at?: string };
            if (r.user_id) c = { type: "upsert", note: { id: r.user_id, data: r.data, updated: Date.parse(r.updated_at || "") || Date.now() } };
          }
          if (c) cb(c);
        })
        .subscribe((status) => cb({ type: "status", live: status === "SUBSCRIBED" }));
      return () => { sb.removeChannel(ch); };
    },

    async getPasscode() {
      const id = await uid();
      const { data, error } = await sb.from("coach_settings").select("passcode_hash,salt,iterations").eq("user_id", id).maybeSingle();
      if (error) fail("PASS_LOAD", error);
      return data ? { hash: data.passcode_hash, salt: data.salt, iter: data.iterations } : null;
    },

    async setPasscode(cfg) {
      const id = await uid();
      const { error } = await sb.from("coach_settings").upsert({ user_id: id, passcode_hash: cfg.hash, salt: cfg.salt, iterations: cfg.iter }, { onConflict: "user_id" });
      if (error) fail("PASS_SAVE", error);
    },

    async createInvite(memo, days) {
      const { data, error } = await sb.rpc("create_invite", { p_memo: memo, p_days: days });
      if (error) fail("INVITE_CREATE", error);
      const r = Array.isArray(data) ? data[0] : data;
      return { token: r.token, expires_at: r.expires_at };
    },

    async listInvites() {
      const { data, error } = await sb.from("invites").select("id,memo,created_at,expires_at,used_at,used_by").order("created_at", { ascending: false }).limit(200);
      if (error) fail("INVITES_LIST", error);
      return (data || []) as Invite[];
    },

    async revokeInvite(id) {
      const { error } = await sb.from("invites").delete().eq("id", id);
      if (error) fail("INVITE_REVOKE", error);
    },

    async setStatus(id, status) {
      const { error } = await sb.rpc("coach_set_status", { p_user: id, p_status: status });
      if (error) fail("SET_STATUS", error);
    },

    async deleteStudent(id) {
      const { error } = await sb.rpc("coach_delete_student", { p_user: id });
      if (error) fail("DELETE_STUDENT", error);
    },
  };
  return api;
}
