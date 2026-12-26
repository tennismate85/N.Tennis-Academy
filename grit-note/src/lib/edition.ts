/**
 * アプリの版。同じコードから、テニスの受講者向け(既定)とビジネスパーソン向けの2つを作る。
 * ビルド時の環境変数 VITE_EDITION=business でビジネス版になる。
 * 4ステップの進め方・計算・保存・権限は共通で、違うのは文言・例文・色・登録時の年齢確認だけ。
 */
export const BIZ = import.meta.env.VITE_EDITION === "business";
/** 版によって違う文言を選ぶ(1つ目:アスリート版、2つ目:ビジネス版) */
export const ed = <T>(tennis: T, business: T): T => (BIZ ? business : tennis);
export const APP_NAME = ed("GRIT4ステップ", "GRIT4ステップ for Business");
/** 利用する人の呼び方 */
export const MEMBER = ed("受講者", "メンバー");
/** まとめや招待リンクを送る手段の例 */
export const SEND_BY = ed("LINEなど", "メールやチャット");
