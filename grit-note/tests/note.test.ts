/**
 * 試作版(prototype/grit-note.html)と、移植した計算が一致することを確かめる。
 * 試作版のソースから関数をそのまま取り出して実行し、同じサンプルデータで比べる。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import * as N from "../src/lib/note";

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../prototype/grit-note.html"), "utf8");
const lines = html.split("\n");

function extract(name: string): string {
  const i = lines.findIndex((l) => l.startsWith("function " + name + "("));
  if (i < 0) throw new Error("not found: " + name);
  if (lines[i].trimEnd().endsWith("}") && !lines[i].trimEnd().endsWith("{")) {
    // 1 行の関数(ただし本体が次行に続く場合は下で処理)
    const opens = (lines[i].match(/{/g) || []).length, closes = (lines[i].match(/}/g) || []).length;
    if (opens === closes) return lines[i];
  }
  const out = [lines[i]];
  for (let j = i + 1; j < lines.length; j++) { out.push(lines[j]); if (lines[j] === "}") break; }
  return out.join("\n");
}

const FNS = ["pad", "iso", "P", "addD", "diff", "okd", "blank", "norm", "startOf", "daysOf", "progOf", "weekOf", "allDates", "curWeek", "summaryOf", "makeDemo"];
/** アプリ名を「GRITノート」から「GRIT4ステップ」に変えたので、まとめの見出しだけ読み替えて比べる */
const renamed = (s: string) => s.replace("【GRITノート】", "【GRIT4ステップ】");
function proto(TODAY: string, S?: unknown) {
  const src = 'var DOW="日月火水木金土";\n' + FNS.map(extract).join("\n") + "\nreturn {" + FNS.join(",") + "};";
  return new Function("TODAY", "S", src)(TODAY, S) as any;
}

function sample(td: string, seed: number): N.Note {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const st = N.blank(td);
  st.goal = { name: "山田 太郎", wish: "全国大会出場", deadline: "中3まで", scene: "", why: "好きだから", decl: "私は、中3までに全国大会に出場する。", date: td };
  st.road.result = "県No.1";
  st.road.f[0] = { s: "体力がある状態", a: ["ランニング", ""] };
  st.act.start = N.addD(td, -Math.floor(rnd() * 30));
  for (let i = 0; i < 28; i++) {
    const k = N.addD(st.act.start, i);
    const n = Math.floor(rnd() * 4);
    if (!n) continue;
    st.act.days[k] = Array.from({ length: n }, (_, j) => ({ w: "練習前", t: "行動" + j, a: "10分", d: rnd() < 0.55 }));
  }
  // 範囲外の日付も混ぜる(実行率に入らないこと)
  st.act.days[N.addD(st.act.start, 40)] = [{ w: "", t: "範囲外", a: "", d: true }];
  return st;
}

const TODAYS = ["2026-12-17", "2026-03-01", "2027-01-04", "2024-02-29"];

describe("試作版との一致", () => {
  for (const td of TODAYS) {
    it(`実行率・今日の完了数・週の日付が一致する (今日=${td})`, () => {
      for (let seed = 1; seed <= 25; seed++) {
        const st = sample(td, seed);
        const p = proto(td, st);
        expect(N.allDates(st, td)).toEqual(p.allDates(st));
        for (let w = 0; w < 4; w++) {
          expect(N.weekOf(st, w, td)).toEqual(p.weekOf(st, w));
          expect(N.progOf(st, N.weekOf(st, w, td))).toEqual(p.progOf(st, p.weekOf(st, w)));
        }
        expect(N.progOf(st, N.allDates(st, td))).toEqual(p.progOf(st, p.allDates(st)));
        expect(N.progOf(st, [td])).toEqual(p.progOf(st, [td]));
        expect(N.curWeek(st, td)).toBe(p.curWeek());
        expect(N.summaryOf(st, undefined, td)).toBe(renamed(p.summaryOf(st)));
        expect(N.summaryOf(st, "表示名", td)).toBe(renamed(p.summaryOf(st, "表示名")));
      }
    });
  }

  it("空のノートは試作版と同じ形", () => {
    const td = "2026-12-17";
    const { v, ...rest } = N.blank(td);
    expect(v).toBe(1);
    expect(rest).toEqual(proto(td).blank());
  });

  it("デモデータ(10人)が試作版と同じ", () => {
    const td = "2026-12-17";
    const mine = N.makeDemo(td), theirs = proto(td).makeDemo();
    expect(Object.keys(mine.all)).toEqual(Object.keys(theirs.all));
    for (const id of Object.keys(mine.all)) {
      const { v, ...st } = mine.all[id].st;
      expect(st).toEqual(theirs.all[id].st);
    }
    expect(mine.nm).toEqual(theirs.nm);
  });

  it("古いデータ(改行区切りの文字列)を配列に変換する", () => {
    const td = "2026-12-17";
    const old = { goal: { name: "a" }, road: {}, ign: { happy: "成長できる\n\n 応援がある ", fun: 3 }, act: { days: { "2026-12-17": [{ t: "x", d: true }] } } };
    const n = N.norm(JSON.parse(JSON.stringify(old)), td);
    expect(n.ign.happy).toEqual(["成長できる", "応援がある"]);
    expect(n.ign.fun).toEqual([]);
    expect(n.road.f).toHaveLength(3);
    expect(n.act.weeks).toHaveLength(4);
    expect(n.act.days["2026-12-17"][0]).toEqual({ w: "", t: "x", a: "", d: true });
    // 計算結果は試作版の norm と同じ
    const p = proto(td);
    const pn = p.norm(JSON.parse(JSON.stringify(old)));
    expect(N.progOf(n, [td])).toEqual(p.progOf(pn, [td]));
  });

  it("壊れたデータでも落ちない", () => {
    for (const bad of [null, 1, "x", [], { goal: 1, road: [], ign: null, act: { days: { "bad-key": [1], "2026-12-17": "x" } } }]) {
      const n = N.norm(bad, "2026-12-17");
      expect(n.road.f).toHaveLength(3);
      expect(N.progOf(n, N.allDates(n, "2026-12-17")).t).toBe(0);
    }
  });
});
