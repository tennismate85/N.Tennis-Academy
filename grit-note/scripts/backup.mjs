#!/usr/bin/env node
/**
 * 全受講者の記録を、手元のパソコンに JSON ファイルで保存する(Supabase 無料プランには自動バックアップがないため)。
 *
 *   SUPABASE_URL=https://xxxx.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=eyJ... \
 *   npm run backup                      # backups/ に保存
 *   npm run backup -- --out D:/grit      # 保存先を指定
 *   npm run backup:business             # ビジネス版(ファイル名が grit-business-coach-backup-… になる)
 *
 * できるファイルには、未成年の氏名・感情の記録・保護者の連絡先が入る。
 * パスワードを付けた場所に置き、他人に渡さないこと。GitHub には上げないこと(backups/ は .gitignore 済み)。
 * パスワードは含まれない(Supabase も平文を持っていない)。
 */
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { join, resolve } from "node:path";
import { adminClient, listAuthUsers, readAll } from "./_admin.mjs";

const args = process.argv.slice(2);
const oi = args.indexOf("--out");
const dir = resolve(oi >= 0 && args[oi + 1] ? args[oi + 1] : "backups");

const sb = adminClient();
const [profiles, notes, invites, users] = await Promise.all([
  readAll(sb, "profiles"),
  readAll(sb, "notes"),
  readAll(sb, "invites", "id,created_by,memo,created_at,expires_at,used_by,used_at"),
  listAuthUsers(sb),
]);
const email = Object.fromEntries(users.map((u) => [u.id, u.email]));

const backup = {
  kind: "grit-note-backup",
  version: 1,
  created_at: new Date().toISOString(),
  source: new URL(process.env.SUPABASE_URL).host,
  profiles: profiles.map((p) => ({ ...p, email: email[p.id] || null })),
  notes,
  invites,
};

mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
// アスリート版とビジネス版のファイルを見分けられるよう、プロジェクトのID(URL の先頭)を名前に入れる
const name = args.includes("--business") ? "grit-business-coach" : "grit";
const file = join(dir, `${name}-backup-${backup.source.split(".")[0]}-${stamp}.json`);
writeFileSync(file, JSON.stringify(backup, null, 1), { mode: 0o600 });
try { chmodSync(file, 0o600); } catch { /* Windows では無視 */ }

// 画面には件数だけを出す(氏名や記録の本文は出さない)
const students = profiles.filter((p) => p.role === "student").length;
console.log(`保存しました: ${file}`);
console.log(`  受講者 ${students}人 / コーチ ${profiles.length - students}人 / ノート ${notes.length}件 / 招待 ${invites.length}件`);
