/** 受講者が入力した文字列は、表示時に必ずこれでエスケープする(HTMLとして解釈させない) */
const MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function esc(s: unknown): string {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => MAP[c]);
}
