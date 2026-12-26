import { cpSync, existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";

/**
 * ビジネス版(VITE_EDITION=business)の画面の土台とファイル。
 * index.html の題名・説明・色を差し替え、public-business/ のファイルを public/ の同名ファイルに上書きする。
 */
const BUSINESS_HTML: [string | RegExp, string][] = [
  ['<html lang="ja">', '<html lang="ja" data-edition="business">'],
  ["<title>GRIT4ステップ</title>", "<title>GRIT4ステップ for Business</title>"],
  [/<meta name="claude:search" content="[^"]*">/, '<meta name="claude:search" content="ビジネスパーソンが目標宣言、ロードマップ、気持ち、4週間の行動スケジュールの4ステップを記入し、毎日の行動をチェックする目標管理ノート。コーチ用の管理画面で全員の進み具合と実行率を一覧できる。紺色を使ったスマホとパソコン向けの画面。">'],
  [/<meta name="description" content="[^"]*">/, '<meta name="description" content="仕事の目標を、毎日の行動に変える。目標宣言、ロードマップ、感情のエネルギー、4週間の行動スケジュールの4ステップで、日々の実行をチェックできる目標管理ノート。">'],
  ['content="#f2f5f1"', 'content="#f3f5f8"'],
  ['content="#0e1a1f"', 'content="#10151f"'],
  ['apple-mobile-web-app-title" content="GRIT4ステップ"', 'apple-mobile-web-app-title" content="GRIT Business"'],
  ["<h1>GRIT4ステップ</h1>", "<h1>GRIT4ステップ <small>for Business</small></h1>"],
];
const OVERLAY = "public-business";
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
function business(): Plugin {
  let out = "dist";
  return {
    name: "grit-business",
    configResolved(c) { out = c.build.outDir; },
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        for (const [from, to] of BUSINESS_HTML) {
          const next = html.replace(from, to);
          // index.html を直したときに、アスリート版の文言が残ったまま公開しないよう、見つからなければ止める
          if (next === html) throw new Error("ビジネス版への差し替え先が index.html に見つかりません: " + from);
          html = next;
        }
        return html;
      },
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url || "").split("?")[0].slice(1), f = join(OVERLAY, name);
        if (!/^[\w.-]+$/.test(name) || !TYPES[extname(name)] || !existsSync(f)) return next();
        res.setHeader("Content-Type", TYPES[extname(name)]);
        res.end(readFileSync(f));
      });
    },
    closeBundle() { if (existsSync(out)) cpSync(OVERLAY, out, { recursive: true }); },
  };
}

/**
 * 本番ビルドにだけ Content-Security-Policy を <meta> で入れる(開発サーバーの HMR を妨げないため)。
 * ホスティング側でも public/_headers・vercel.json で同じ方針のヘッダーを付ける。
 */
function csp(supabaseUrl: string): Plugin {
  let origin = "https://*.supabase.co";
  try { if (supabaseUrl) origin = new URL(supabaseUrl).origin; } catch { /* 既定値のまま */ }
  const ws = origin.replace(/^https:/, "wss:");
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    `connect-src 'self' ${origin} ${ws}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join("; ");
  return {
    name: "grit-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace("<meta charset=\"utf-8\">", `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">`);
    },
  };
}

/** ビジネス版が、.env に書いたアスリート版のデータベースにつながるのを防ぐ */
function assertSeparate(mode: string, url: string) {
  for (const f of [".env", ".env.local"]) {
    if (!url || !existsSync(f)) continue;
    const m = readFileSync(f, "utf8").match(/^\s*VITE_SUPABASE_URL\s*=\s*["']?([^"'\s#]+)/m);
    if (m && m[1].replace(/\/+$/, "") === url.replace(/\/+$/, "")) {
      throw new Error(`ビジネス版の接続先が、${f} のアスリート版と同じです。.env.${mode}.local に、ビジネス版の VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY を書いてください。`);
    }
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (env.VITE_EDITION === "business" && env.VITE_MOCK !== "1") assertSeparate(mode, env.VITE_SUPABASE_URL || "");
  return {
    base: "./",
    plugins: [
      ...(env.VITE_EDITION === "business" ? [business()] : []),
      ...(mode.endsWith("demo") ? [] : [csp(env.VITE_SUPABASE_URL || "")]),
    ],
    build: { target: "es2020", sourcemap: false },
    server: { host: true },
  };
});
