#!/usr/bin/env node
/**
 * backup.mjs で保存したファイルから、受講者のノートを戻す。
 * 何も付けずに実行すると「何をするか」を表示するだけで、データは変えない(練習・確認用)。
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run restore -- backups/grit-backup-XXXX.json
 *   ... npm run restore -- backups/grit-backup-XXXX.json --apply                  # ノートを書き戻す
 *   ... npm run restore -- backups/grit-backup-XXXX.json --apply --recreate-users # 新しいプロジェクトへ丸ごと戻す
 *
 * - 同じメールアドレスの受講者がいれば、その人のノートをバックアップの内容で上書きする。
 * - --recreate-users を付けると、いない受講者をアカウントごと作り直す(元の同意日時・保護者情報も戻る)。
 *   パスワードは戻せないので、作り直した受講者は「パスワードを忘れた方」から再設定してもらう。
 * - コーチは scripts/create-coach.mjs で作り直し、2段階認証と管理画面のパスコードを設定し直す。
 * - 招待リンクは戻さない(必要なら新しく発行する)。
 *
 * 「復元を一度試す」には、無料プランで作れる2つ目のプロジェクトを練習用に作り、そこへ --recreate-users で戻すのが安全。
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { adminClient, listAuthUsers } from "./_admin.mjs";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const apply = args.includes("--apply");
const recreate = args.includes("--recreate-users");
if (!file) { console.error("使い方: npm run restore -- <バックアップのファイル> [--apply] [--recreate-users]"); process.exit(1); }

const b = JSON.parse(readFileSync(file, "utf8"));
if (b.kind !== "grit-note-backup" || !Array.isArray(b.profiles) || !Array.isArray(b.notes)) {
  console.error("GRIT4ステップのバックアップファイルではありません。"); process.exit(1);
}

const sb = adminClient();
// アスリート版の記録をビジネス版に戻す(またはその逆の)取り違えを防ぐ
const dest = new URL(process.env.SUPABASE_URL).host;
if (b.source !== dest) {
  console.log(`注意: バックアップ元(${b.source})と、戻す先(${dest})が違うプロジェクトです。`);
  if (apply && !args.includes("--other-project")) {
    console.error("止めました。別のプロジェクトに戻してよいときだけ、--other-project を付けてください。"); process.exit(1);
  }
}
const users = await listAuthUsers(sb);
const byEmail = new Map(users.filter((u) => u.email).map((u) => [u.email.toLowerCase(), u.id]));
const noteOf = new Map(b.notes.map((n) => [n.user_id, n]));
const students = b.profiles.filter((p) => p.role === "student");

const plan = { overwrite: [], create: [], skip: [] };
for (const p of students) {
  const target = p.email && byEmail.get(p.email.toLowerCase());
  if (target) plan.overwrite.push({ p, target });
  else if (recreate && p.email) plan.create.push({ p });
  else plan.skip.push({ p });
}

console.log(`バックアップ: ${b.created_at}(${b.source})`);
console.log(`  受講者 ${students.length}人 / ノート ${b.notes.length}件`);
console.log(`  ノートを上書きする受講者: ${plan.overwrite.length}人`);
console.log(`  アカウントごと作り直す受講者: ${plan.create.length}人`);
console.log(`  戻さない受講者(相手先にいない): ${plan.skip.length}人${recreate ? "" : "  ※ --recreate-users で作り直せます"}`);
const coaches = b.profiles.filter((p) => p.role === "coach").length;
if (coaches) console.log(`  コーチ ${coaches}人は戻しません(create-coach で作り直してください)`);

if (!apply) { console.log("\n確認だけしました。実際に戻すときは --apply を付けてください。"); process.exit(0); }

let ok = 0, ng = 0;
async function putNote(uid, n) {
  if (!n) return;
  const { error } = await sb.from("notes").upsert({ user_id: uid, data: n.data }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
}
for (const { p, target } of plan.overwrite) {
  try { await putNote(target, noteOf.get(p.id)); ok++; } catch { ng++; }
}
for (const { p } of plan.create) {
  try {
    const { data, error } = await sb.auth.admin.createUser({
      email: p.email,
      password: randomBytes(24).toString("base64url"),   // 本人には伝えない。再設定してもらう
      email_confirm: true,
      app_metadata: { restore_profile: {
        display_name: p.display_name, status: p.status, created_at: p.created_at, consent_at: p.consent_at,
        is_minor: p.is_minor, guardian_name: p.guardian_name, guardian_contact: p.guardian_contact, guardian_consent_at: p.guardian_consent_at,
      } },
    });
    if (error) throw new Error(error.message);
    await putNote(data.user.id, noteOf.get(p.id));
    ok++;
  } catch { ng++; }
}
console.log(`\n完了: 成功 ${ok}人 / 失敗 ${ng}人`);
if (plan.create.length) console.log("作り直した受講者には、ログイン画面の「パスワードを忘れた方」から新しいパスワードを決めてもらってください。");
if (ng) process.exit(1);
