/** 「次の4週間を始める」と「これまでの記録」(試作版にはない機能) */
import { describe, expect, it } from "vitest";
import * as N from "../src/lib/note";

const T = (w: string, d: boolean): N.Task => ({ w: "", t: w, a: "", d });

describe("次の4週間を始める", () => {
  it("4週間が終わったあとに始めると、4週間分を記録に残し、今日から新しい期間になる", () => {
    const td = "2026-12-29";
    const st = N.blank(td);
    st.act.start = "2026-12-01";
    st.act.month = "体力づくり";
    st.act.weeks[0] = { t: "習慣づくり", g: "毎日走る" };
    st.act.days["2026-12-01"] = [T("走る", true), T("縄跳び", false)];   // 第1週
    st.act.days["2026-12-15"] = [T("走る", true)];                      // 第3週
    st.act.days["2026-12-28"] = [T("走る", false)];                     // 第4週の最終日
    expect(N.periodEnded(st, td)).toBe(true);
    expect(N.periodEnded(st, "2026-12-28")).toBe(false);

    N.startNext(st, td);
    expect(st.act.start).toBe(td);
    expect(st.act.month).toBe("");
    expect(st.act.weeks).toEqual([{ t: "", g: "" }, { t: "", g: "" }, { t: "", g: "" }, { t: "", g: "" }]);
    expect(st.act.hist).toHaveLength(1);
    const h = st.act.hist![0];
    expect(h).toMatchObject({ start: "2026-12-01", end: "2026-12-28", month: "体力づくり", n: 4, d: 2 });
    expect(h.weeks.map((w) => [w.n, w.d])).toEqual([[2, 1], [0, 0], [1, 1], [1, 0]]);
    expect(h.weeks[0]).toMatchObject({ t: "習慣づくり", g: "毎日走る" });
    // 古い日の行動は消さない(約1年分は残す)
    expect(st.act.days["2026-12-01"]).toHaveLength(2);
    // 新しい期間の実行率は0から
    expect(N.progOf(st, N.allDates(st, td))).toEqual({ t: 0, d: 0, r: 0 });
  });

  it("途中で始めると昨日までを記録に残し、今日以降に入れた行動は新しい期間に引き継ぐ", () => {
    const td = "2026-12-10";
    const st = N.blank(td);
    st.act.start = "2026-12-01";
    st.act.days["2026-12-09"] = [T("走る", true)];
    st.act.days["2026-12-10"] = [T("今日の分", false)];
    st.act.days["2026-12-12"] = [T("先の予定", false)];
    N.startNext(st, td);
    expect(st.act.hist![0]).toMatchObject({ start: "2026-12-01", end: "2026-12-09", n: 1, d: 1 });
    expect(N.progOf(st, N.allDates(st, td))).toMatchObject({ t: 2, d: 0 });
  });

  it("開始日当日に始めても、空の記録は作らない", () => {
    const td = "2026-12-10";
    const st = N.blank(td);
    N.startNext(st, td);
    expect(st.act.hist).toBeUndefined();
  });

  it("記録は増え続けても上限で古いものから消え、1年以上前の毎日の行動は消す", () => {
    let td = "2020-01-01";
    const st = N.blank(td);
    st.act.days["2020-01-01"] = [T("走る", true)];
    for (let i = 0; i < 70; i++) { td = N.addD(td, 28); st.act.days[N.addD(td, -1)] = [T("走る", true)]; N.startNext(st, td); }
    expect(st.act.hist).toHaveLength(60);
    expect(Object.keys(st.act.days).every((k) => N.diff(k, td) <= 400)).toBe(true);
  });

  it("保存された記録を読み込むときは、壊れた値を直し、無いときは項目を作らない", () => {
    const td = "2026-12-17";
    expect("hist" in N.norm({ act: {} }, td).act).toBe(false);
    const n = N.norm({ act: { hist: [{ start: "2026-11-01", end: "2026-11-28", month: 3, n: 5, d: 9, weeks: [{ t: "a", n: -1, d: "x" }, 1] }, { start: "bad", end: "2026-11-28" }, 2] } }, td);
    expect(n.act.hist).toEqual([{ start: "2026-11-01", end: "2026-11-28", month: "3", n: 5, d: 5, weeks: [{ t: "a", g: "", n: 0, d: 0 }] }]);
  });
});

describe("前の4週間の行動を引き継ぐ", () => {
  it("同じ週・同じ曜日の日に、チェックを外して写す", () => {
    const td = "2026-12-29";                     // 火曜日
    const st = N.blank(td);
    st.act.start = "2026-12-01";                 // 火曜日始まり
    st.act.days["2026-12-01"] = [T("走る", true)];        // 第1週の火曜
    st.act.days["2026-12-07"] = [T("縄跳び", true)];      // 第1週の月曜
    st.act.days["2026-12-14"] = [T("サーブ", false)];     // 第2週の月曜
    N.startNext(st, td, true);
    expect(st.act.days["2026-12-29"]).toEqual([{ w: "", t: "走る", a: "", d: false }]);    // 新しい第1週の火曜
    expect(st.act.days["2027-01-04"]).toEqual([{ w: "", t: "縄跳び", a: "", d: false }]);  // 新しい第1週の月曜
    expect(st.act.days["2027-01-11"]).toEqual([{ w: "", t: "サーブ", a: "", d: false }]);  // 新しい第2週の月曜
    expect(N.progOf(st, N.allDates(st, td))).toEqual({ t: 3, d: 0, r: 0 });
    // 前の期間の記録はそのまま
    expect(st.act.days["2026-12-01"][0].d).toBe(true);
  });

  it("開始の曜日が変わっても、曜日に合わせて写す", () => {
    const st = N.blank("2026-12-30");
    st.act.start = "2026-12-01";                 // 火曜日始まり
    st.act.days["2026-12-05"] = [T("土曜の練習", true)];  // 第1週の土曜
    N.startNext(st, "2026-12-30", true);         // 水曜日始まり
    expect(st.act.days["2027-01-02"]).toEqual([{ w: "", t: "土曜の練習", a: "", d: false }]);  // 新しい第1週の土曜
  });

  it("途中で始めて、もう入っている日には同じ行動を重ねない", () => {
    const td = "2026-12-08";
    const st = N.blank(td);
    st.act.start = "2026-12-01";
    st.act.days["2026-12-01"] = [T("走る", true)];    // 第1週の火曜
    st.act.days["2026-12-08"] = [T("走る", false)];   // 第2週の火曜(今日・新しい第1週の火曜)
    N.startNext(st, td, true);
    expect(st.act.days["2026-12-08"]).toHaveLength(1);
  });

  it("引き継がないときは写さない", () => {
    const td = "2026-12-29";
    const st = N.blank(td);
    st.act.start = "2026-12-01";
    st.act.days["2026-12-01"] = [T("走る", true)];
    N.startNext(st, td, false);
    expect(N.progOf(st, N.allDates(st, td)).t).toBe(0);
    expect(N.futureDays(st, td)).toBe(0);
  });
});

describe("振り返りレポート用の、行動ごとの実行率", () => {
  it("行動の名前ごとにまとめ、記録に残す", () => {
    const td = "2026-12-29";
    const st = N.blank(td);
    st.act.start = "2026-12-01";
    const R = (d: boolean, w = "練習前", a = "30分"): N.Task => ({ w, t: "走る", a, d });
    st.act.days["2026-12-01"] = [R(true), T("サーブ", false)];
    st.act.days["2026-12-02"] = [R(false), T(" サーブ ", true), R(true, "練習前", "15分")];
    st.act.days["2026-12-08"] = [T("縄跳び", true)];
    // いつ・どのくらい・何を が同じものをまとめる(どのくらいが違えば別の行動)
    const want = [{ w: "練習前", a: "30分", t: "走る", n: 2, d: 1 }, { w: "", a: "", t: "サーブ", n: 2, d: 1 }, { w: "練習前", a: "15分", t: "走る", n: 1, d: 1 }];
    expect(N.actsOf(st, ["2026-12-01", "2026-12-02"])).toEqual(want);
    expect(want.map(N.actLabel)).toEqual(["練習前 ・ 30分 ・ 走る", "サーブ", "練習前 ・ 15分 ・ 走る"]);
    N.startNext(st, td);
    const w = st.act.hist![0].weeks;
    expect(w[0].acts).toEqual(want);
    expect(w[1].acts).toEqual([{ w: "", a: "", t: "縄跳び", n: 1, d: 1 }]);
    expect(w[2].acts).toEqual([]);
    // 保存して読み込み直しても残る
    expect(N.norm(JSON.parse(JSON.stringify(st)), td).act.hist![0].weeks[0].acts).toEqual(w[0].acts);
  });
});
