/**
 * 権限制御(Row Level Security)の自動テスト。
 *
 * 素の PostgreSQL に Supabase 互換シム(supabase/tests/shim.sql)とマイグレーションを流し、
 * Supabase と同じ方法(ロール authenticated + request.jwt.claims)で各利用者になりすまして確認する。
 *
 *   PGURL=postgres://postgres:postgres@localhost:5432/postgres npm run test:rls
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
const BASE = process.env.PGURL || "postgres://postgres:postgres@localhost:5432/postgres";
const DBNAME = "grit_rls_test";

let db: pg.Client;
let coachId = "";
let coach2Id = "";
let aId = "";
let bId = "";

type Who = { sub: string | null; aal?: "aal1" | "aal2" };

/** 指定した利用者として SQL を 1 トランザクションで実行する(結果は commit) */
async function as<T = any>(who: Who, sql: string, params: unknown[] = []): Promise<pg.QueryResult<T & pg.QueryResultRow>> {
  await db.query("begin");
  try {
    if (who.sub === null) {
      await db.query("set local role anon");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon" })]);
    } else {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: who.sub, role: "authenticated", aal: who.aal || "aal1" }),
      ]);
    }
    const r = await db.query(sql, params);
    await db.query("commit");
    return r as any;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}

/** 管理者(マイグレーション実行者)として実行 */
const admin = (sql: string, params: unknown[] = []) => db.query(sql, params);

const A: Who = { get sub() { return aId; } } as Who;
const B: Who = { get sub() { return bId; } } as Who;
const COACH: Who = { get sub() { return coachId; }, aal: "aal2" } as Who;
const COACH_AAL1: Who = { get sub() { return coachId; }, aal: "aal1" } as Who;
const COACH2: Who = { get sub() { return coach2Id; }, aal: "aal2" } as Who;
const ANON: Who = { sub: null };

const consentMeta = (token: string, extra: Record<string, unknown> = {}) => ({
  invite_token: token,
  display_name: "テスト",
  consent: true,
  is_minor: true,
  guardian_name: "保護者",
  guardian_contact: "parent@example.com",
  guardian_consent: true,
  ...extra,
});

async function signUp(meta: object, appMeta: object = {}): Promise<string> {
  const r = await admin(
    "insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3) returning id",
    [`u${Math.random().toString(36).slice(2)}@example.com`, JSON.stringify(meta), JSON.stringify(appMeta)],
  );
  return r.rows[0].id;
}

async function newInvite(days = 7): Promise<string> {
  const r = await as(COACH, "select token from public.create_invite($1, $2)", ["テスト", days]);
  return r.rows[0].token;
}

const note = (name: string) => JSON.stringify({ v: 1, goal: { name }, road: {}, ign: {}, act: {} });

beforeAll(async () => {
  const root = new pg.Client({ connectionString: BASE });
  await root.connect();
  await root.query(`drop database if exists ${DBNAME} with (force)`);
  await root.query(`create database ${DBNAME}`);
  await root.end();

  const u = new URL(BASE);
  u.pathname = "/" + DBNAME;
  db = new pg.Client({ connectionString: u.toString() });
  await db.connect();
  await db.query(readFileSync(join(ROOT, "supabase/tests/shim.sql"), "utf8"));
  for (const f of ["20261217000000_init.sql", "20261217010000_restore_users.sql", "20261217020000_coach_invite.sql"]) {
    await db.query(readFileSync(join(ROOT, "supabase/migrations", f), "utf8"));
  }

  coachId = await signUp({ display_name: "コーチ" }, { role: "coach" });
  coach2Id = await signUp({ display_name: "コーチ2" }, { role: "coach" });
  aId = await signUp(consentMeta(await newInvite(), { display_name: "受講者A" }));
  bId = await signUp(consentMeta(await newInvite(), { display_name: "受講者B", is_minor: false, guardian_name: "", guardian_contact: "" }));

  await as(A, "insert into public.notes (user_id, data) values ($1, $2)", [aId, note("A")]);
  await as(B, "insert into public.notes (user_id, data) values ($1, $2)", [bId, note("B")]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("ログインしていない人", () => {
  it("ノートもプロフィールも招待も読めない", async () => {
    for (const t of ["notes", "profiles", "invites", "coach_settings"]) {
      await expect(as(ANON, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
    }
  });
  it("ノートを書き込めない", async () => {
    await expect(as(ANON, "insert into public.notes (user_id, data) values ($1, $2)", [aId, note("x")])).rejects.toThrow(/permission denied/);
  });
  it("招待の発行・管理 RPC を呼べない", async () => {
    await expect(as(ANON, "select * from public.create_invite('x', 7)")).rejects.toThrow(/permission denied/);
    await expect(as(ANON, "select public.coach_delete_student($1)", [aId])).rejects.toThrow(/permission denied/);
  });
});

describe("受講者Aの資格で受講者Bのノートを操作する", () => {
  it("自分のノートは読める", async () => {
    const r = await as(A, "select user_id from public.notes");
    expect(r.rows.map((x) => x.user_id)).toEqual([aId]);
  });
  it("Bのノートは読めない(0件)", async () => {
    const r = await as(A, "select * from public.notes where user_id = $1", [bId]);
    expect(r.rowCount).toBe(0);
  });
  it("Bのノートに書き込めない(update は 0 件、insert は拒否)", async () => {
    const r = await as(A, "update public.notes set data = $2 where user_id = $1", [bId, note("hacked")]);
    expect(r.rowCount).toBe(0);
    await expect(as(A, "insert into public.notes (user_id, data) values ($1, $2)", [bId, note("hacked")])).rejects.toThrow(/row-level security/);
    await expect(
      as(A, "insert into public.notes (user_id, data) values ($1, $2) on conflict (user_id) do update set data = excluded.data", [bId, note("hacked")]),
    ).rejects.toThrow(/row-level security/);
    const chk = await admin("select data->'goal'->>'name' as n from public.notes where user_id = $1", [bId]);
    expect(chk.rows[0].n).toBe("B");
  });
  it("自分のノートの持ち主を B に付け替えられない", async () => {
    await expect(as(A, "update public.notes set user_id = $2 where user_id = $1", [aId, bId])).rejects.toThrow(/row-level security|duplicate key/);
  });
  it("Bのノートを消せない(自分のノートも直接は消せない)", async () => {
    await expect(as(A, "delete from public.notes where user_id = $1", [bId])).rejects.toThrow(/permission denied/);
    await expect(as(A, "delete from public.notes where user_id = $1", [aId])).rejects.toThrow(/permission denied/);
    const chk = await admin("select count(*)::int as c from public.notes");
    expect(chk.rows[0].c).toBe(2);
  });
  it("他の受講者の名前・一覧を読めない", async () => {
    const r = await as(A, "select id from public.profiles");
    expect(r.rows.map((x) => x.id)).toEqual([aId]);
    const inv = await as(A, "select * from public.invites");
    expect(inv.rowCount).toBe(0);
  });
  it("自分の役割を coach に書き換えられない", async () => {
    await expect(as(A, "update public.profiles set role = 'coach' where id = $1", [aId])).rejects.toThrow(/permission denied/);
  });
  it("aal2 を名乗っても受講者はコーチの権限を得られない", async () => {
    const r = await as({ sub: aId, aal: "aal2" }, "select user_id from public.notes");
    expect(r.rows.map((x) => x.user_id)).toEqual([aId]);
  });
  it("コーチ用の RPC を呼べない", async () => {
    await expect(as(A, "select * from public.create_invite('x', 7)")).rejects.toThrow(/FORBIDDEN/);
    await expect(as(A, "select public.coach_set_status($1, 'suspended')", [bId])).rejects.toThrow(/FORBIDDEN/);
    await expect(as(A, "select public.coach_delete_student($1)", [bId])).rejects.toThrow(/FORBIDDEN/);
  });
  it("コーチ用のパスコード設定を作れない", async () => {
    await expect(
      as(A, "insert into public.coach_settings (user_id, passcode_hash, salt, iterations) values ($1, $2, $3, 150000)", [aId, "x".repeat(40), "s".repeat(20)]),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("コーチ", () => {
  it("2段階認証済み(aal2)なら全員のノートを読める", async () => {
    const r = await as(COACH, "select user_id from public.notes order by user_id");
    expect(r.rows.map((x) => x.user_id).sort()).toEqual([aId, bId].sort());
    const p = await as(COACH, "select id from public.profiles where role = 'student'");
    expect(p.rowCount).toBe(2);
  });
  it("2段階認証前(aal1)は受講者のノートを読めない", async () => {
    const r = await as(COACH_AAL1, "select user_id from public.notes");
    expect(r.rowCount).toBe(0);
  });
  it("受講者のノートを書き換えられない", async () => {
    const r = await as(COACH, "update public.notes set data = $2 where user_id = $1", [aId, note("by coach")]);
    expect(r.rowCount).toBe(0);
    await expect(as(COACH, "insert into public.notes (user_id, data) values ($1, $2) on conflict (user_id) do update set data = excluded.data", [aId, note("by coach")])).rejects.toThrow(/row-level security/);
    await expect(as(COACH, "delete from public.notes where user_id = $1", [aId])).rejects.toThrow(/permission denied/);
    const chk = await admin("select data->'goal'->>'name' as n from public.notes where user_id = $1", [aId]);
    expect(chk.rows[0].n).toBe("A");
  });
  it("パスコード設定は自分の行だけ。ほかのコーチの設定は読めない", async () => {
    await as(COACH, "insert into public.coach_settings (user_id, passcode_hash, salt, iterations) values ($1, $2, $3, 150000)", [coachId, "h".repeat(44), "s".repeat(24)]);
    const own = await as(COACH, "select * from public.coach_settings");
    expect(own.rowCount).toBe(1);
    const other = await as(COACH2, "select * from public.coach_settings");
    expect(other.rowCount).toBe(0);
    await expect(
      as(COACH2, "insert into public.coach_settings (user_id, passcode_hash, salt, iterations) values ($1, $2, $3, 150000)", [coachId, "h".repeat(44), "s".repeat(24)]),
    ).rejects.toThrow(/row-level security|duplicate key/);
  });
  it("パスコードの反復回数が少なすぎる保存は拒否する", async () => {
    await expect(
      as(COACH2, "insert into public.coach_settings (user_id, passcode_hash, salt, iterations) values ($1, $2, $3, 10)", [coach2Id, "h".repeat(44), "s".repeat(24)]),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("招待リンクと登録", () => {
  it("招待なしでは登録できない", async () => {
    await expect(signUp({ consent: true })).rejects.toThrow(/INVITE_REQUIRED/);
  });
  it("でたらめなトークンでは登録できない", async () => {
    await expect(signUp(consentMeta("x".repeat(64)))).rejects.toThrow(/INVITE_INVALID/);
  });
  it("招待リンクは1回しか使えない", async () => {
    const t = await newInvite();
    expect((await as(ANON, "select public.invite_status($1) as s", [t])).rows[0].s).toBe("ok");
    await signUp(consentMeta(t));
    expect((await as(ANON, "select public.invite_status($1) as s", [t])).rows[0].s).toBe("used");
    await expect(signUp(consentMeta(t))).rejects.toThrow(/INVITE_USED/);
  });
  it("期限が切れた招待リンクは使えない", async () => {
    const t = await newInvite(1);
    await admin("update public.invites set expires_at = now() - interval '1 minute' where token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [t]);
    expect((await as(ANON, "select public.invite_status($1) as s", [t])).rows[0].s).toBe("expired");
    await expect(signUp(consentMeta(t))).rejects.toThrow(/INVITE_EXPIRED/);
  });
  it("同意しないと登録できない(招待も消費されない)", async () => {
    const t = await newInvite();
    await expect(signUp(consentMeta(t, { consent: false }))).rejects.toThrow(/CONSENT_REQUIRED/);
    expect((await as(ANON, "select public.invite_status($1) as s", [t])).rows[0].s).toBe("ok");
  });
  it("18歳未満は保護者の同意と連絡先がないと登録できない", async () => {
    const t = await newInvite();
    await expect(signUp(consentMeta(t, { guardian_consent: false }))).rejects.toThrow(/GUARDIAN_CONSENT_REQUIRED/);
    await expect(signUp(consentMeta(t, { guardian_contact: " " }))).rejects.toThrow(/GUARDIAN_CONSENT_REQUIRED/);
    const id = await signUp(consentMeta(t));
    const p = await admin("select is_minor, guardian_name, guardian_consent_at, consent_at from public.profiles where id = $1", [id]);
    expect(p.rows[0].is_minor).toBe(true);
    expect(p.rows[0].guardian_name).toBe("保護者");
    expect(p.rows[0].guardian_consent_at).not.toBeNull();
    expect(p.rows[0].consent_at).not.toBeNull();
    const u = await admin("select raw_user_meta_data from auth.users where id = $1", [id]);
    expect(u.rows[0].raw_user_meta_data.invite_token).toBeUndefined();
    expect(u.rows[0].raw_user_meta_data.guardian_contact).toBeUndefined();
  });
  it("登録で coach を名乗っても受講者になる(app_metadata はクライアントから設定できない)", async () => {
    const id = await signUp(consentMeta(await newInvite(), { role: "coach" }));
    const p = await admin("select role from public.profiles where id = $1", [id]);
    expect(p.rows[0].role).toBe("student");
  });
  it("トークンはハッシュで保存され、平文は残らない", async () => {
    const t = await newInvite();
    const r = await admin("select count(*)::int as c from public.invites where token_hash = $1", [t]);
    expect(r.rows[0].c).toBe(0);
  });
});

describe("コーチ用の招待(SQL Editor から)", () => {
  it("管理者が発行した招待で登録するとコーチになる(保護者欄は不要)", async () => {
    const t = (await admin("select token from public.create_coach_invite('新コーチ')")).rows[0].token;
    const id = await signUp({ invite_token: t, display_name: "新コーチ", consent: true, is_minor: false });
    const p = await admin("select role, display_name from public.profiles where id = $1", [id]);
    expect(p.rows[0]).toMatchObject({ role: "coach", display_name: "新コーチ" });
    await expect(signUp({ invite_token: t, consent: true, is_minor: false })).rejects.toThrow(/INVITE_USED/);
  });
  it("受講者もコーチも、画面や API からはコーチ用の招待を作れない", async () => {
    await expect(as(A, "select * from public.create_coach_invite('x')")).rejects.toThrow(/permission denied/);
    await expect(as(COACH, "select * from public.create_coach_invite('x')")).rejects.toThrow(/permission denied/);
    await expect(as(ANON, "select * from public.create_coach_invite('x')")).rejects.toThrow(/permission denied/);
  });
  it("コーチが画面から発行する招待は受講者用になる", async () => {
    const t = await newInvite();
    const id = await signUp(consentMeta(t));
    expect((await admin("select role from public.profiles where id = $1", [id])).rows[0].role).toBe("student");
  });
  it("コーチ用の招待でも同意がないと登録できない", async () => {
    const t = (await admin("select token from public.create_coach_invite('x')")).rows[0].token;
    await expect(signUp({ invite_token: t, consent: false })).rejects.toThrow(/CONSENT_REQUIRED/);
  });
});

describe("バックアップからの復元", () => {
  it("service_role の app_metadata.restore_profile なら招待なしで元の内容の受講者を作れる", async () => {
    const id = await signUp({}, { restore_profile: { display_name: "復元 太郎", status: "suspended", is_minor: true, guardian_name: "保護者", guardian_contact: "p@example.com", consent_at: "2026-01-01T00:00:00Z", guardian_consent_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z" } });
    const p = await admin("select role, display_name, status, is_minor, guardian_name, extract(year from created_at)::int as y from public.profiles where id = $1", [id]);
    expect(p.rows[0]).toMatchObject({ role: "student", display_name: "復元 太郎", status: "suspended", is_minor: true, guardian_name: "保護者", y: 2026 });
    const u = await admin("select raw_app_meta_data from auth.users where id = $1", [id]);
    expect(u.rows[0].raw_app_meta_data.restore_profile).toBeUndefined();
  });
  it("登録画面から送れる user_metadata に restore_profile を入れても、招待なしでは登録できない", async () => {
    await expect(signUp({ restore_profile: { display_name: "x" } })).rejects.toThrow(/INVITE_REQUIRED/);
  });
});

describe("データの扱い", () => {
  it("updated_at はサーバー時刻で上書きされる", async () => {
    await as(A, "update public.notes set data = $2, updated_at = '2000-01-01' where user_id = $1", [aId, note("A")]);
    const r = await admin("select extract(year from updated_at)::int as y from public.notes where user_id = $1", [aId]);
    expect(r.rows[0].y).toBeGreaterThan(2000);
  });
  it("256KB を超えるノートは拒否する", async () => {
    const big = JSON.stringify({ v: 1, pad: "x".repeat(270_000) });
    await expect(as(A, "update public.notes set data = $2 where user_id = $1", [aId, big])).rejects.toThrow(/notes_max_size/);
  });
  it("利用停止中の受講者は自分のノートも読み書きできない。再開で戻る", async () => {
    await as(COACH, "select public.coach_set_status($1, 'suspended')", [bId]);
    expect((await as(B, "select * from public.notes")).rowCount).toBe(0);
    expect((await as(B, "update public.notes set data = $2 where user_id = $1", [bId, note("B2")])).rowCount).toBe(0);
    await as(COACH, "select public.coach_set_status($1, 'active')", [bId]);
    expect((await as(B, "select * from public.notes")).rowCount).toBe(1);
  });
  it("最終ログインは本人の行だけ更新される", async () => {
    await as(A, "select public.touch_login()");
    const r = await admin("select id, last_login_at from public.profiles where id in ($1, $2)", [aId, bId]);
    const m = Object.fromEntries(r.rows.map((x) => [x.id, x.last_login_at]));
    expect(m[aId]).not.toBeNull();
    expect(m[bId]).toBeNull();
  });
  it("受講者本人が退会すると、ノートとプロフィールが完全に消える", async () => {
    const id = await signUp(consentMeta(await newInvite()));
    const me: Who = { sub: id };
    await as(me, "insert into public.notes (user_id, data) values ($1, $2)", [id, note("tmp")]);
    await as(me, "select public.delete_my_account()");
    for (const [t, c] of [["public.notes", "user_id"], ["public.profiles", "id"], ["auth.users", "id"]]) {
      const r = await admin(`select count(*)::int as c from ${t} where ${c} = $1`, [id]);
      expect(r.rows[0].c).toBe(0);
    }
  });
  it("コーチは受講者を完全に削除できるが、コーチは削除できない", async () => {
    const id = await signUp(consentMeta(await newInvite()));
    await as({ sub: id }, "insert into public.notes (user_id, data) values ($1, $2)", [id, note("tmp")]);
    await as(COACH, "select public.coach_delete_student($1)", [id]);
    const r = await admin("select count(*)::int as c from public.notes where user_id = $1", [id]);
    expect(r.rows[0].c).toBe(0);
    await expect(as(COACH, "select public.coach_delete_student($1)", [coach2Id])).rejects.toThrow(/NOT_FOUND/);
  });
  it("コーチは使用済みの招待を取り消せない(未使用は取り消せる)", async () => {
    const t = await newInvite();
    const del = await as(COACH, "delete from public.invites where token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [t]);
    expect(del.rowCount).toBe(1);
    const used = await as(COACH, "delete from public.invites where used_at is not null");
    expect(used.rowCount).toBe(0);
  });
});

describe("まとめて実行用の SQL", () => {
  it("supabase/setup-all.sql にすべてのマイグレーションが同じ内容で入っている", () => {
    const all = readFileSync(join(ROOT, "supabase/setup-all.sql"), "utf8");
    for (const f of ["20261217000000_init.sql", "20261217010000_restore_users.sql", "20261217020000_coach_invite.sql"]) {
      expect(all.includes(readFileSync(join(ROOT, "supabase/migrations", f), "utf8"))).toBe(true);
    }
  });
});
