/**
 * 振り返りレポート:期(4週間)を選んで、各週のテーマと、行動ごとの実行率を見る。
 * 受講者のノートとコーチの詳細画面の両方から開く。
 */
import { esc } from "../lib/esc";
import { type ActStat, type Note, actLabel, actsOf, addD, lab, periodEnded, progOf, rate, startOf, weekOf } from "../lib/note";
import { eye } from "./common";

/** 選べる期:"cur"(今の4週間)か、これまでの記録の番号("0" が第1期) */
export function defaultPeriod(st: Note) {
  const H = st.act.hist || [];
  return H.length ? String(H.length - 1) : "cur";
}

interface WeekView { from: string; to: string; t: string; g: string; n: number; d: number; acts: ActStat[] | null }

function weeksOf(st: Note, sel: string, td: string): { title: string; range: string; month: string; n: number; d: number; weeks: WeekView[]; note: string } {
  const H = st.act.hist || [];
  if (sel !== "cur" && H[+sel]) {
    const h = H[+sel];
    const weeks = h.weeks.map((w, i) => {
      const from = addD(h.start, i * 7), to = [addD(from, 6), h.end].sort()[0];
      const ds: string[] = []; for (let k = from; k <= to; k = addD(k, 1)) ds.push(k);
      // 記録に行動ごとの実行率がないとき(この機能より前に残した記録)は、残っている毎日の記録から数える
      const acts = w.acts || (w.n && actsOf(st, ds).length ? actsOf(st, ds) : null);
      return { from, to, t: w.t, g: w.g, n: w.n, d: w.d, acts };
    }).filter((w) => w.from <= h.end);
    return { title: "第" + (+sel + 1) + "期", range: lab(h.start) + "〜" + lab(h.end), month: h.month, n: h.n, d: h.d, weeks, note: "" };
  }
  // 今の4週間:今日までの分で数える(先の日に入れてある行動は、まだ実行率に入れない)
  const ended = periodEnded(st, td);
  const weeks = st.act.weeks.slice(0, 4).map((w, i) => {
    const all = weekOf(st, i, td), ds = all.filter((k) => k <= td), p = progOf(st, ds);
    return { from: all[0], to: all[6], t: w.t, g: w.g, n: p.t, d: p.d, acts: actsOf(st, ds) };
  });
  const n = weeks.reduce((a, w) => a + w.n, 0), d = weeks.reduce((a, w) => a + w.d, 0);
  const s = startOf(st, td);
  return { title: "今の4週間", range: lab(s) + "〜" + lab(addD(s, 27)), month: st.act.month, n, d, weeks, note: ended ? "" : "今日までの分で数えています。" };
}

export function reportHtml(name: string, st: Note, td: string, sel: string) {
  const H = st.act.hist || [];
  if (sel !== "cur" && !H[+sel]) sel = defaultPeriod(st);
  const v = weeksOf(st, sel, td), r = rate(v.d, v.n);
  let opts = '<option value="cur"' + (sel === "cur" ? " selected" : "") + ">今の4週間</option>";
  for (let i = H.length - 1; i >= 0; i--) opts += '<option value="' + i + '"' + (sel === String(i) ? " selected" : "") + ">第" + (i + 1) + "期 " + lab(H[i].start) + "〜" + lab(H[i].end) + "</option>";

  let h = '<div class="row2" style="margin:0 0 10px"><button class="small" data-a="report-back">← もどる</button></div>' +
    '<section class="report">' + eye("T", "GRIT 4 Steps · Report") + "<h2>振り返りレポート</h2>" +
    '<p class="lead" style="margin:0">' + esc(name) + "</p>" +
    '<label for="rp-sel">見る期を選ぶ</label><select id="rp-sel">' + opts + "</select>" +
    '<div class="rsum"><div class="rph"><b>' + v.title + " " + v.range + "</b><span><b>" + r + '%</b> <span class="empty">(' + v.d + "/" + v.n + ")</span></span></div>" +
    '<div class="bar" role="img" aria-label="' + v.title + "の実行率 " + r + '%"><i style="width:' + r + '%"></i></div>' +
    (v.month ? '<p class="rpm">月間目標:' + esc(v.month) + "</p>" : "") +
    (v.note ? '<p class="empty" style="margin:4px 0 0">' + v.note + "</p>" : "") + "</div></section>";

  v.weeks.forEach((w, i) => {
    const wr = rate(w.d, w.n);
    h += '<section class="report rweek"><div class="rph"><b>第' + (i + 1) + '週 <span class="empty" style="font-weight:400">' + lab(w.from) + "〜" + lab(w.to) + "</span></b>" +
      "<span><b>" + (w.n ? wr + "%" : "-") + '</b> <span class="empty">(' + w.d + "/" + w.n + ")</span></span></div>" +
      '<p class="lab">テーマ</p><p class="ro">' + (w.t ? esc(w.t) : '<span class="empty">(未入力)</span>') + "</p>" +
      (w.g ? '<p class="lab">行動目標</p><p class="ro">' + esc(w.g).replace(/\n/g, "<br>") + "</p>" : "") +
      '<p class="lab">行動ごとの実行率 <span class="empty" style="font-weight:400">(いつ ・ どのくらい ・ 何を)</span></p>';
    if (w.acts === null) h += '<p class="empty">この週の行動ごとの記録は、もう残っていません。</p>';
    else if (!w.acts.length) h += '<p class="empty">この週の行動はありません。</p>';
    else {
      h += '<ul class="racts">' + w.acts.map((a) => {
        const ar = rate(a.d, a.n);
        const lb = actLabel(a);
        return '<li><div class="rph"><span>' + esc(lb) + "</span><span><b>" + ar + '%</b> <span class="empty">(' + a.d + "/" + a.n + ')</span></span></div><div class="bar thin" role="img" aria-label="' + esc(lb) + " " + ar + '%"><i style="width:' + ar + '%"></i></div></li>';
      }).join("") + "</ul>";
    }
    h += "</section>";
  });
  return h;
}
