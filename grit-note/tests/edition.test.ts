/** ビジネス版:文言が切り替わり、テニス向けの言葉が混ざらないことを確かめる */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TENNIS_WORDS = /テニス|選手|試合|練習前|練習後|サーブ|大会|中学|受講者|ジュニア|保護者/;

async function load(edition: string) {
  vi.resetModules();
  vi.stubEnv("VITE_EDITION", edition);
  return { E: await import("../src/lib/edition"), N: await import("../src/lib/note"), C: await import("../src/ui/common") };
}
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("版の切り替え", () => {
  it("設定がなければアスリート版", async () => {
    const { E, N } = await load("");
    expect(E.BIZ).toBe(false);
    expect(E.MEMBER).toBe("受講者");
    expect(N.summaryOf(N.blank("2026-12-01"), "", "2026-12-01")).toContain("【GRIT4ステップ】");
  });

  it("ビジネス版のデモデータ・まとめ・案内に、テニス向けの言葉がない", async () => {
    const { E, N, C } = await load("business");
    const { BUSINESS } = await import("../src/lib/samples");
    expect(E.BIZ).toBe(true);
    const demo = N.makeDemo("2026-12-01");
    expect(Object.keys(demo.all)).toHaveLength(10);
    const text = JSON.stringify([demo, BUSINESS, C.PRIVACY_LINE, C.ADMIN_LINE, N.summaryOf(demo.all.demo1.st)]);
    expect(text).toContain("GRIT4ステップビジネスコーチ");
    expect(text).not.toMatch(TENNIS_WORDS);
  });

  it("ビジネス版の規約などのファイルに、テニス向けの言葉がない", () => {
    const dir = join(root, "public-business-coach");
    for (const f of readdirSync(dir).filter((x) => !x.endsWith(".png"))) {
      expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(TENNIS_WORDS);
    }
  });
});
