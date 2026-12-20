/**
 * 振り返りレポート:「これまでの記録」を1枚にまとめた画面。印刷・PDF 保存用のレイアウトも兼ねる。
 * 受講者のノートとコーチの詳細画面の両方から開く。
 */
import { esc } from "../lib/esc";
import { type Hist, type Note, P, allDates, diff, lab, periodEnded, progOf, rate, startOf } from "../lib/note";
import { eye } from "./common";

const ymd = (s: string) => { const d = P(s); return d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日"; };

/** 4週間ごとの実行率の縦棒グラフ(1系列なので凡例はなし。値は最新と最高の期だけに付け、残りは下の一覧とツールチップで読む) */
function chart(H: Hist[]) {
  const L = H.slice(-12), off = H.length - L.length;
  const W = 320, top = 20, bot = 128, left = 34, right = 312, n = L.length;
  const band = (right - left) / n, bw = Math.min(24, band * 0.6);
  const y = (r: number) => bot - (bot - top) * r / 100;
  const rs = L.map((x) => rate(x.d, x.n));
  const best = rs.indexOf(Math.max(...rs)), last = n - 1;
  let g = "";
  for (const t of [0, 50, 100]) {
    g += '<line x1="' + left + '" x2="' + right + '" y1="' + y(t) + '" y2="' + y(t) + '" class="cg"/>' +
      '<text x="' + (left - 6) + '" y="' + (y(t) + 3.5) + '" text-anchor="end" class="ct">' + t + "%</text>";
  }
  const step = n > 8 ? 2 : 1;   // 期が多いときは、下の名前を1つおきにする
  L.forEach((x, i) => {
    const r = rs[i], cx = left + band * (i + 0.5), x0 = cx - bw / 2, y0 = y(r), h = bot - y0, rr = Math.min(4, h);
    const tip = "第" + (off + i + 1) + "期 " + lab(x.start) + "〜" + lab(x.end) + " 実行率 " + r + "%(" + x.d + "/" + x.n + ")";
    g += "<g><title>" + esc(tip) + "</title>" +
      '<rect x="' + (cx - band / 2) + '" y="' + top + '" width="' + band + '" height="' + (bot - top) + '" fill="transparent"/>' +
      (h > 0 ? '<path class="cb" d="M' + x0 + "," + bot + "V" + (y0 + rr) + "Q" + x0 + "," + y0 + " " + (x0 + rr) + "," + y0 + "H" + (x0 + bw - rr) + "Q" + (x0 + bw) + "," + y0 + " " + (x0 + bw) + "," + (y0 + rr) + "V" + bot + 'Z"/>' : "") +
      ((i === last || i === best) ? '<text x="' + cx + '" y="' + (y0 - 5) + '" text-anchor="middle" class="cv">' + r + "%</text>" : "") +
      ((last - i) % step === 0 ? '<text x="' + cx + '" y="' + (bot + 14) + '" text-anchor="middle" class="ct">第' + (off + i + 1) + "期</text>" : "") + "</g>";
  });
  const desc = "4週間ごとの実行率。" + L.map((x, i) => "第" + (off + i + 1) + "期 " + rs[i] + "%").join("、");
  return '<svg class="rchart" viewBox="0 0 ' + W + ' 146" role="img" aria-label="' + esc(desc) + '">' + g + "</svg>" +
    (off ? '<p class="empty" style="margin:2px 0 0">グラフは直近12期です。すべての期は下の一覧にあります。</p>' : "");
}

export function reportHtml(name: string, st: Note, td: string) {
  const H = st.act.hist || [], g = st.goal;
  const n = H.reduce((a, x) => a + x.n, 0), d = H.reduce((a, x) => a + x.d, 0);
  const rs = H.map((x) => rate(x.d, x.n)), bi = rs.length ? rs.indexOf(Math.max(...rs)) : -1;
  const cp = progOf(st, allDates(st, td)), day = Math.min(28, diff(startOf(st, td), td) + 1);
  let h = '<div class="row2 noprint" style="margin:0 0 10px"><button class="small" data-a="report-back">← もどる</button><button class="btn" data-a="print">PDFで保存・印刷</button></div>' +
    '<p class="empty noprint" style="margin:0 0 12px">印刷の画面で、プリンターの代わりに「PDFとして保存」を選ぶと、PDFファイルになります(iPhone は、印刷の画面の共有ボタンから「ファイルに保存」)。</p>' +
    '<section class="report">' + eye("G", "GRIT 4 Steps · Report") + "<h2>振り返りレポート</h2>" +
    '<p class="lead" style="margin:0">' + esc(name) + " ・ " + ymd(td) + " 作成</p>" +
    '<p class="lab">宣言</p><p class="ro">' + (esc(g.decl || g.wish) || '<span class="empty">(未入力)</span>') + "</p>" +
    (st.road.result ? '<p class="lab">結果目標</p><p class="ro">' + esc(st.road.result) + "</p>" : "") +
    '<div class="stats" style="margin-top:14px"><div class="stat"><b>' + H.length + '期</b><span>記録した4週間</span></div>' +
    '<div class="stat"><b>' + (n ? rate(d, n) + "%" : "-") + '</b><span>通算の実行率</span></div>' +
    '<div class="stat"><b>' + (bi >= 0 ? rs[bi] + "%" : "-") + "</b><span>" + (bi >= 0 ? "最高(第" + (bi + 1) + "期)" : "最高の期") + "</span></div></div>" +
    '<p class="lab">4週間ごとの実行率</p>' + (H.length ? chart(H) : '<p class="empty">まだ記録はありません。4週間が終わったら「次の4週間を始める」で記録に残せます。</p>') +
    '<p class="lab">今の4週間(' + (periodEnded(st, td) ? "終わりました" : day + "日目") + ")</p><p class=\"ro\">" + lab(startOf(st, td)) + "から ・ ここまでの実行率 " + cp.r + "%(" + cp.d + "/" + cp.t + ")" + (st.act.month ? "<br>月間目標:" + esc(st.act.month) : "") + "</p></section>";
  if (H.length) {
    h += '<section class="report"><h2>期ごとの記録</h2>';
    for (let i = H.length - 1; i >= 0; i--) {
      const x = H[i];
      h += '<div class="rp"><div class="rph"><b>第' + (i + 1) + "期 " + lab(x.start) + "〜" + lab(x.end) + "</b><span><b>" + rs[i] + '%</b> <span class="empty">(' + x.d + "/" + x.n + ")</span></span></div>" +
        '<div class="bar thin"><i style="width:' + rs[i] + '%"></i></div>' +
        (x.month ? '<p class="rpm">月間目標:' + esc(x.month) + "</p>" : "") + '<div class="rpw">';
      x.weeks.forEach((w, j) => {
        h += "<span>第" + (j + 1) + "週" + (w.t ? " " + esc(w.t) : "") + " <b>" + (w.n ? rate(w.d, w.n) + "%" : "-") + "</b></span>";
      });
      h += "</div></div>";
    }
    h += "</section>";
  }
  return h + '<p class="empty" style="text-align:center">GRIT4ステップ ・ Wish less. Act more.</p>';
}
