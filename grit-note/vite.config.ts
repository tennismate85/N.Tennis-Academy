import { defineConfig, loadEnv, type Plugin } from "vite";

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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    base: "./",
    plugins: mode === "demo" ? [] : [csp(env.VITE_SUPABASE_URL || "")],
    build: { target: "es2020", sourcemap: false },
    server: { host: true },
  };
});
