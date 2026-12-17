/** バックアップ・復元スクリプトで共通に使う部分(service_role で接続する) */
import { createClient } from "@supabase/supabase-js";

export function adminClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("環境変数 SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を設定してください。");
    process.exit(1);
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** 表の全行を 1000 行ずつ読む */
export async function readAll(sb, table, columns = "*") {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(`${table} を読めませんでした: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

/** 認証ユーザー(メールアドレス)の一覧 */
export async function listAuthUsers(sb) {
  const out = [];
  for (let page = 1; ; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`ユーザー一覧を読めませんでした: ${error.message}`);
    out.push(...data.users.map((u) => ({ id: u.id, email: u.email })));
    if (data.users.length < 1000) return out;
  }
}
