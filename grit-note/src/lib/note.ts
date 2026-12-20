/**
 * ノートのデータ構造と計算。試作版(prototype/grit-note.html)の計算をそのまま移植している。
 * 実行率・今日の完了数・週と日付の計算は試作版と一致させること(tests/note.test.ts で確認)。
 */

export interface Task { w: string; t: string; a: string; d: boolean }
/** 終わった4週間の記録(「次の4週間を始める」で残す)。n は行動の数、d は完了した数 */
/** 行動ごとの実行率(いつ w・どのくらい a・何を t が同じ行動ごとに、入っていた数 n と完了した数 d) */
export interface ActStat { w?: string; a?: string; t: string; n: number; d: number }
/** 行動を「いつ ・ どのくらい ・ 何を」の順につなげた表記 */
export const actLabel = (x: { w?: string; a?: string; t: string }) => [x.w, x.a, x.t].map((v) => (v || "").trim()).filter(Boolean).join(" ・ ") || "(名前なし)";
export interface Hist {
  start: string; end: string; month: string;
  weeks: { t: string; g: string; n: number; d: number; acts?: ActStat[] }[];
  n: number; d: number;
}
export interface Note {
  v: number;
  goal: { name: string; wish: string; deadline: string; scene: string; why: string; decl: string; date: string };
  road: { period: string; result: string; f: { s: string; a: string[] }[] };
  ign: { happy: string[]; fun: string[]; frus: string[]; sad: string[]; vow: string[] };
  act: { start: string; month: string; weeks: { t: string; g: string }[]; days: Record<string, Task[]>; hist?: Hist[] };
}
export type IgnKey = keyof Note["ign"];
export const IGN_KEYS: IgnKey[] = ["happy", "fun", "frus", "sad", "vow"];
export const NOTE_VERSION = 1;

export const DOW = "日月火水木金土";
export const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
export const today = () => iso(new Date());
export function P(s: string) { const p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
export function addD(s: string, n: number) { const d = P(s); d.setDate(d.getDate() + n); return iso(d); }
export function diff(a: string, b: string) { return Math.round((P(b).getTime() - P(a).getTime()) / 864e5); }
export function lab(s: string) { const d = P(s); return (d.getMonth() + 1) + "/" + d.getDate() + "(" + DOW[d.getDay()] + ")"; }
export const okd = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function blank(td: string = today()): Note {
  return {
    v: NOTE_VERSION,
    goal: { name: "", wish: "", deadline: "", scene: "", why: "", decl: "", date: td },
    road: { period: "", result: "", f: [{ s: "", a: ["", ""] }, { s: "", a: ["", ""] }, { s: "", a: ["", ""] }] },
    ign: { happy: [], fun: [], frus: [], sad: [], vow: [] },
    act: { start: td, month: "", weeks: [{ t: "", g: "" }, { t: "", g: "" }, { t: "", g: "" }, { t: "", g: "" }], days: {} },
  };
}

const isObj = (o: unknown): o is Record<string, any> => !!o && typeof o === "object" && !Array.isArray(o);
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

/**
 * 読み込んだ JSON は信頼せず、欠けている項目を初期値で補い、型をそろえてから使う。
 * (試作版の norm と同じ補い方に加えて、文字列・真偽値の型も正す)
 */
export function norm(o: unknown, td: string = today()): Note {
  const b = blank(td);
  if (!isObj(o)) return b;
  const src = o as Record<string, any>;
  const goal = isObj(src.goal) ? src.goal : b.goal;
  const road = isObj(src.road) ? src.road : b.road;
  const ign = isObj(src.ign) ? src.ign : b.ign;
  const act = isObj(src.act) ? src.act : b.act;
  const n: Note = {
    v: NOTE_VERSION,
    goal: {
      name: str(goal.name), wish: str(goal.wish), deadline: str(goal.deadline), scene: str(goal.scene),
      why: str(goal.why), decl: str(goal.decl), date: goal.date == null ? b.goal.date : str(goal.date),
    },
    road: { period: str(road.period), result: str(road.result), f: [] },
    ign: { happy: [], fun: [], frus: [], sad: [], vow: [] },
    act: { start: act.start == null ? b.act.start : str(act.start), month: str(act.month), weeks: [], days: {} },
  };
  const f = Array.isArray(road.f) ? road.f : b.road.f;
  for (let i = 0; i < 3; i++) {
    const x = isObj(f[i]) ? f[i] : { s: "", a: ["", ""] };
    const a = Array.isArray(x.a) ? x.a.map(str) : ["", ""];
    while (a.length < 2) a.push("");
    n.road.f.push({ s: str(x.s), a });
  }
  IGN_KEYS.forEach((k) => {
    const v = ign[k];
    if (typeof v === "string") n.ign[k] = v.split("\n").map((s) => s.trim()).filter(Boolean);
    else if (Array.isArray(v)) n.ign[k] = v.map(str);
  });
  const w = Array.isArray(act.weeks) ? act.weeks : b.act.weeks;
  for (let i = 0; i < 4; i++) {
    const x = isObj(w[i]) ? w[i] : { t: "", g: "" };
    n.act.weeks.push({ t: str(x.t), g: str(x.g) });
  }
  if (isObj(act.days)) {
    for (const k of Object.keys(act.days)) {
      const L = act.days[k];
      if (!okd(k) || !Array.isArray(L)) continue;
      n.act.days[k] = L.filter(isObj).map((x) => ({ w: str(x.w), t: str(x.t), a: str(x.a), d: x.d === true }));
    }
  }
  // これまでの記録(試作版にはない項目。あるときだけ持つ)
  if (Array.isArray(act.hist)) {
    const num = (v: unknown) => (typeof v === "number" && isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    const H = act.hist.filter((h: unknown) => isObj(h) && okd(h.start) && okd(h.end)).map((h: Record<string, any>): Hist => ({
      start: h.start, end: h.end, month: str(h.month), n: num(h.n), d: Math.min(num(h.d), num(h.n)),
      weeks: (Array.isArray(h.weeks) ? h.weeks : []).filter(isObj).slice(0, 4).map((w: Record<string, any>) => {
        const x: Hist["weeks"][number] = { t: str(w.t), g: str(w.g), n: num(w.n), d: Math.min(num(w.d), num(w.n)) };
        if (Array.isArray(w.acts)) x.acts = w.acts.filter(isObj).map((a: Record<string, any>) => ({ w: str(a.w), a: str(a.a), t: str(a.t), n: num(a.n), d: Math.min(num(a.d), num(a.n)) }));
        return x;
      }),
    }));
    if (H.length) n.act.hist = H;
  }
  return n;
}

export function hasContent(st: Note, td: string = today()) {
  const b = blank(td);
  b.goal.date = st.goal.date;
  b.act.start = st.act.start;
  return JSON.stringify(st) !== JSON.stringify(b);
}

export function startOf(st: Note, td: string = today()) { const s = st && st.act && st.act.start; return okd(s) ? s : td; }
export function daysOf(st: Note) { return (st && st.act && st.act.days) || {}; }
export interface Prog { t: number; d: number; r: number }
export function progOf(st: Note, ds: string[]): Prog {
  let t = 0, d = 0;
  const D = daysOf(st);
  ds.forEach((k) => { const L = D[k]; if (Array.isArray(L)) L.forEach((x) => { t++; if (x && x.d) d++; }); });
  return { t, d, r: t ? Math.round(d / t * 100) : 0 };
}
export function weekOf(st: Note, w: number, td: string = today()) {
  const a: string[] = [], s = startOf(st, td);
  for (let i = 0; i < 7; i++) a.push(addD(s, w * 7 + i));
  return a;
}
export function allDates(st: Note, td: string = today()) {
  let a: string[] = [];
  for (let w = 0; w < 4; w++) a = a.concat(weekOf(st, w, td));
  return a;
}
export function curWeek(st: Note, td: string = today()) {
  const n = Math.floor(diff(startOf(st, td), td) / 7);
  return Math.max(0, Math.min(3, n));
}

/** 4週間(28日)が終わったか */
export function periodEnded(st: Note, td: string = today()) { return diff(startOf(st, td), td) >= 28; }

const HIST_MAX = 60;        // 記録は最大60期間(約5年)
const KEEP_DAYS = 400;      // 毎日の行動の細かい記録は、約1年分だけ残す(1人あたりの保存容量の上限のため)

/**
 * 今の4週間を「これまでの記録」に残し、今日から次の4週間を始める。
 * 記録に残すのは、開始日から昨日まで(4週間が終わっていれば4週間分)。
 * 今日以降の日に入れてあった行動は消さずに、新しい4週間に残る(行動は日付ごとに入っているため)。
 * carry が true なら、前の4週間の行動を「同じ週・同じ曜日」の日に写す(完了のチェックは外す)。
 */
export function startNext(st: Note, td: string = today(), carry = false): Note {
  const s = startOf(st, td);
  // 写すときに使う、前の4週間の日付(週ごと・曜日ごと)
  const oldByWeekDow: Record<string, string> = {};
  for (let w = 0; w < 4; w++) weekOf(st, w, td).forEach((k) => { oldByWeekDow[w + ":" + P(k).getDay()] = k; });
  const src: Record<string, Task[]> = {};
  if (carry) for (const k of Object.values(oldByWeekDow)) { const L = st.act.days[k]; if (Array.isArray(L) && L.length) src[k] = L.map((x) => ({ ...x })); }
  const ds = allDates(st, td).filter((k) => k < td);
  if (ds.length) {
    const p = progOf(st, ds);
    const weeks = st.act.weeks.slice(0, 4).map((w, i) => {
      const wd = weekOf(st, i, td).filter((k) => k < td), wp = progOf(st, wd);
      return { t: w.t, g: w.g, n: wp.t, d: wp.d, acts: actsOf(st, wd) };
    });
    const h: Hist = { start: s, end: ds[ds.length - 1], month: st.act.month, weeks, n: p.t, d: p.d };
    st.act.hist = [...(st.act.hist || []), h].slice(-HIST_MAX);
  }
  st.act.start = td;
  st.act.month = "";
  st.act.weeks = [{ t: "", g: "" }, { t: "", g: "" }, { t: "", g: "" }, { t: "", g: "" }];
  if (carry) {
    for (let w = 0; w < 4; w++) {
      weekOf(st, w, td).forEach((k) => {
        const from = src[oldByWeekDow[w + ":" + P(k).getDay()]];
        if (!from) return;
        const L = st.act.days[k] || (st.act.days[k] = []);
        const same = (a: Task, b: Task) => a.t === b.t && a.w === b.w && a.a === b.a;
        from.forEach((x) => { if (!L.some((y) => same(x, y))) L.push({ w: x.w, t: x.t, a: x.a, d: false }); });
      });
    }
  }
  const cut = addD(td, -KEEP_DAYS);
  for (const k of Object.keys(st.act.days)) if (k < cut) delete st.act.days[k];
  return st;
}

/** 日付の範囲の行動を、「いつ・どのくらい・何を」が同じものごとにまとめた実行率(最初に出てきた順) */
export function actsOf(st: Note, ds: string[]): ActStat[] {
  const m = new Map<string, ActStat>();
  ds.forEach((k) => (st.act.days[k] || []).forEach((x) => {
    const w = x.w.trim(), am = x.a.trim(), t = x.t.trim();
    const key = w + "\u0001" + am + "\u0001" + t;
    const a = m.get(key) || { w, a: am, t, n: 0, d: 0 };
    a.n++; if (x.d) a.d++;
    m.set(key, a);
  }));
  return [...m.values()];
}

/** 今日より後(今日を含む)で、今の4週間の中の日に、行動が入っている日の数(途中で始めるときに、新しい4週間に残る) */
export function futureDays(st: Note, td: string = today()) {
  return allDates(st, td).filter((k) => k >= td && (st.act.days[k] || []).length).length;
}
/** 今の4週間に行動が1つでも入っているか */
export function hasActions(st: Note, td: string = today()) { return progOf(st, allDates(st, td)).t > 0; }

export const rate = (d: number, n: number) => (n ? Math.round(d / n * 100) : 0);

export function rel(ms: number) {
  if (!ms) return "記録なし";
  const m = Math.floor((Date.now() - ms) / 6e4);
  if (m < 1) return "たった今";
  if (m < 60) return m + "分前";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "時間前";
  return Math.floor(h / 24) + "日前";
}
export function isStale(ms: number) { return !ms || (Date.now() - ms) / 864e5 >= 7; }

/** 「まとめをコピー」の文章(試作版と同じ) */
export function summaryOf(st: Note, nm?: string, td: string = today()) {
  const g = st.goal, r = st.road;
  let t = "【GRIT4ステップ】" + (nm || g.name || "") + "\n目標:" + (g.wish || "-") + "\n期限:" + (g.deadline || "-") + "\n宣言:" + (g.decl || "-") + "\n結果目標:" + (r.result || "-") + "\n";
  r.f.forEach((x, i) => { if (x.s) t += "達成要因" + (i + 1) + ":" + x.s + "(" + (x.a || []).filter(Boolean).join("/") + ")\n"; });
  const p = progOf(st, allDates(st, td)), pt = progOf(st, [td]);
  return t + "今日の行動:" + pt.d + "/" + pt.t + " 完了\n4週間の実行率:" + p.r + "%(" + p.d + "/" + p.t + ")";
}

/** 管理画面の「デモデータ(10人)で試す」用の架空データ(試作版と同じ)。保存はしない。 */
export function makeDemo(td: string = today()) {
  const names = ["青木 蓮", "伊藤 美咲", "上田 大和", "遠藤 結衣", "小川 陽斗", "加藤 紗良", "木村 悠真", "佐々木 莉子", "白石 駿", "高橋 大地"];
  const wishes = ["全国大会に出場する", "県大会でベスト8に入る", "サーブを一番の武器にする", "ダブルスで県大会に出る", "ジュニアランキングを50位以内にする", "試合で緊張しても自分らしく戦える", "県No.1選手になる", "地区大会で優勝する", "強豪校でテニスを続ける", "フォアハンドで点を取れる選手になる"];
  const rates = [.9, .8, .7, .6, .5, .4, .3, .2, .1, 0], ago = [.04, .2, 1, 1.5, 2, 3, 5, 9, 12, 20], off = [-21, -18, -16, -14, -12, -10, -8, -6, -4, -2];
  const all: Record<string, { st: Note; u: number }> = {}, nm: Record<string, string> = {};
  names.forEach((n, i) => {
    const st = blank(td), id = "demo" + (i + 1), w = wishes[i];
    st.goal = { name: n, wish: w, deadline: "中学3年生までに", scene: "目標を達成して、仲間と喜んでいる。", why: "テニスが好きで、もっと強くなりたいから。", decl: "私は、中学3年生までに、" + w + "。", date: addD(td, off[i]) };
    st.road.period = "1年"; st.road.result = "1年間で、" + w + "。";
    st.road.f = [{ s: "最後まで戦い抜く体力がある状態", a: ["平日週3回、練習前に30分ランニングする", "平日週2回、練習前に縄跳びを15分する"] }, { s: "試合で緊張しても自分らしく打てる状態", a: ["試合前のルーティンを毎回行う", ""] }, { s: "サーブの安定感がある状態", a: ["練習後にサーブを30球打つ", ""] }];
    st.ign = { happy: ["成長できる。", "応援してくれる人がいる。"], fun: ["強い選手と試合をするのが楽しい。"], frus: ["試合に負けたとき。"], sad: ["緊張で実力が出せなかったとき。"], vow: ["だから、私は試合前に深呼吸をする。", "だから、私は毎日トレーニングを続ける。"] };
    st.act.start = addD(td, off[i]); st.act.month = "体力・体幹トレーニングを習慣にする";
    st.act.weeks = [{ t: "習慣づくり", g: "平日の練習前にトレーニング" }, { t: "回数を増やす", g: "ランニングを週3回にする" }, { t: "質を上げる", g: "フォームを意識する" }, { t: "振り返り", g: "1か月の成果を確認する" }];
    let seed = (i + 1) * 7919;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    allDates(st, td).forEach((k) => {
      const dow = P(k).getDay(); if (dow === 0 || dow === 6) return;
      const past = k <= td;
      st.act.days[k] = [{ w: "練習前", t: "ランニング", a: "30分", d: past && rnd() < rates[i] }, { w: "練習前", t: "縄跳び", a: "15分", d: past && rnd() < rates[i] }];
    });
    all[id] = { st, u: Date.now() - ago[i] * 864e5 }; nm[id] = n;
  });
  return { all, nm };
}
