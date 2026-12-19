---
name: marketing-plan
description: マーケティング責任者(marketing-director)が、ロジカル・ラテラル・クリティカルの3つのストラテジー担当を率いて、N.Tennis Academy と GRITノートを広める戦略と90日の実行計画を作る。「/marketing-plan」「マーケ戦略を考えて」「どう広めるか」と言われたときに使う。引数でテーマや条件を渡せる(例:/marketing-plan ジュニアの入会を半年で2倍)。
---

# マーケティング戦略会議

サブエージェントは別のサブエージェントを呼べないので、この会話(メイン)が進行役になり、次の順に動かします。

```
marketing-director(お題を出す)
   ├─ strategist-logical  ┐ 並行
   └─ strategist-lateral  ┘
          ↓ 両方の提案書
   strategist-critical(検証)
          ↓
marketing-director(統合して計画書)
```

## 手順

1. **ブリーフ確認**:`marketing/brief.md` を読む。【要記入】が多くて結論が大きく変わりそうなとき(地域・ターゲット・目標・予算がすべて空など)だけ、ユーザーに2〜3個まとめて質問する。それ以外は仮定を置いて進む。
   引数(`$ARGUMENTS`)があれば、今回のテーマ・条件として全員に渡す。

2. **お題決め(director 1回目)**:Agent ツールで `marketing-director` を呼び、「ブリーフとテーマを読み、お題・成功の定義・制約と、3人それぞれへの指示文を返して。計画書はまだ書かない」と頼む。

3. **ロジカルとラテラルを並行で**:1つのメッセージで Agent ツールを2回呼ぶ。
   - `strategist-logical`
   - `strategist-lateral`
   それぞれに、手順2のお題・成功の定義・制約と、その担当向けの指示文をそのまま渡す。お互いの案は見せない(ラテラルが王道に引っ張られないように)。

4. **クリティカルが検証**:`strategist-critical` を呼び、手順2のお題と指示文、手順3で保存された2つの提案書のパスを渡して検証させる。

5. **統合(director 2回目)**:3つの提案書のパスと各返答の要約を `marketing-director` に渡し、「3つを統合して90日の実行計画を `marketing/reports/plan-YYYY-MM-DD.md` に書いて」と頼む。

6. **ユーザーへの報告**:計画書の結論、最初の2週間にやること、確認したいことを短く伝え、計画書と3つの提案書のパスを示す。

## 部分的に使うとき
- アイデアだけ欲しいとき:`strategist-lateral` だけを呼ぶ。
- 自分の案や既存の計画を検証したいとき:その内容を `strategist-critical` に渡す。
- 数字で筋道を立て直したいとき:`strategist-logical` だけを呼ぶ。
- 既存の計画を見直すとき:director に `marketing/reports/` の最新の plan と、新しい状況(数字の変化など)を渡す。
