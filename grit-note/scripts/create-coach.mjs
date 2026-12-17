#!/usr/bin/env node
/**
 * コーチのアカウントを作る(受講者と違い、招待リンクを使わない)。
 * service_role key を使うので、自分のパソコンでだけ実行し、この鍵は画面のコードや .env に入れないこと。
 *
 *   SUPABASE_URL=https://xxxx.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=eyJ... \
 *   node scripts/create-coach.mjs coach@example.com "コーチ名"
 *
 * パスワードは画面に表示せず、対話で入力する。作成後、そのメールとパスワードでログインし、
 * 画面の案内に沿って2段階認証と管理画面のパスコードを設定する。
 */
import { createClient } from "@supabase/supabase-js";
import { createInterface } from "node:readline";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const [email, name = "コーチ"] = process.argv.slice(2);

if (!url || !key || !email) {
  console.error("使い方: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-coach.mjs <メールアドレス> [表示名]");
  process.exit(1);
}

function askHidden(q) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); };
    rl.question(q, (a) => { rl.close(); process.stdout.write("\n"); resolve(a); });
  });
}

const pw = await askHidden("パスワード(12文字以上を推奨): ");
const pw2 = await askHidden("もう一度: ");
if (pw.length < 8 || pw !== pw2) {
  console.error("パスワードが短いか、一致しません。");
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await sb.auth.admin.createUser({
  email,
  password: pw,
  email_confirm: true,
  user_metadata: { display_name: name },
  app_metadata: { role: "coach" },
});
if (error) {
  console.error("作成できませんでした:", error.message);
  process.exit(1);
}
console.log("コーチのアカウントを作りました:", data.user.id);
