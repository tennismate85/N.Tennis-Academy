# GRIT4ステップ Webアプリ版

受講者が「目標宣言 → ロードマップ → モチベーション → 4週間の行動スケジュール」の4ステップを記入し、
毎日の実行をチェックして、コーチが全員の記録を見られる Web アプリです。
**Claude のアカウントは不要**で、スマホのブラウザだけで使えます(ホーム画面に追加も可)。

- 画面の文言・計算・見た目は試作版(`prototype/grit-note.html`)を正としてそのまま移植
- 保存と認証を Supabase(Postgres + Auth + Row Level Security)に置き換え
- 「本人とコーチだけが見られる」ことを、画面ではなく**データベースの権限で強制**

## 構成

| 役割 | 使うもの |
| --- | --- |
| 画面 | HTML / TypeScript + Vite(フレームワークなし。試作版のコードを移植) |
| 認証とデータベース | Supabase(Auth・Postgres・Row Level Security・Realtime) |
| 公開 | Vercel / Netlify / Cloudflare Pages のいずれか(静的ファイル) |

```
grit-note/
├─ index.html                 画面の土台
├─ src/
│  ├─ main.ts                 画面の切り替え(ルーター)とイベント
│  ├─ style.css               見た目(試作版と同じ色・フォント)
│  ├─ lib/
│  │  ├─ api.ts               データベース・認証へのアクセスの窓口(ここだけを通す)
│  │  ├─ supabase-backend.ts  Supabase の実装
│  │  ├─ mock-backend.ts      開発用モック(画面確認用。本番では使わない)
│  │  ├─ note.ts              ノートの構造と計算(試作版と同じ)
│  │  ├─ cache.ts             端末の一時キャッシュ(ユーザーIDごと・ログアウトで削除)
│  │  ├─ passcode.ts          管理画面パスコード(PBKDF2)
│  │  └─ esc.ts               HTML エスケープ
│  └─ ui/
│     ├─ student.ts           受講者ノート(G・R・I・T)と自動保存
│     ├─ admin.ts             管理画面(一覧・詳細・デモ・画面ロック・招待・受講者管理)
│     └─ auth.ts              ログイン・招待登録・同意・パスワード再設定・2段階認証
├─ public/                    アイコン・manifest・サービスワーカー・規約の雛形・セキュリティヘッダー
├─ supabase/migrations/       テーブル・権限(RLS)・RPC
├─ supabase/tests/shim.sql    ローカルの Postgres で RLS テストを動かすための互換シム
├─ tests/rls.test.ts          権限制御の自動テスト(40件)
├─ tests/note.test.ts         試作版と計算が一致するかのテスト
└─ scripts/                   コーチの作成(create-coach)・バックアップ(backup)・復元(restore)
```

## まず画面だけ試す(Supabase なし)

```bash
cd grit-note
npm install
npm run dev:mock      # http://localhost:5173
```

モックでは、データはそのブラウザの localStorage に入るだけです(権限の保護はありません)。

| 試す内容 | 操作 |
| --- | --- |
| 受講者の登録 | `http://localhost:5173/#/join/mockinvite0000000000000000000000000000000000` を開く |
| 受講者でログイン | `student@example.com` / `student123` |
| コーチでログイン | `coach@example.com` / `coach1234`、2段階認証のコードは `000000` |

## ビジネス版(GRIT4ステップビジネスコーチ)

同じコードから、ビジネスパーソン向けの版も作れます。環境変数 `VITE_EDITION=business` を付けてビルドすると切り替わります(付けなければアスリート版)。

| 項目 | アスリート版 | ビジネス版 |
| --- | --- | --- |
| 例文・見本データ | 試合・練習 | 商談・企画・始業前の時間など |
| 利用者の呼び方 | 受講者 | メンバー |
| 登録 | 18歳未満は保護者の同意 | 18歳以上のみ。機密情報や個人名を書かないよう案内 |
| まとめて追加 | 「毎日」が先 | 「平日だけ」が先 |
| 色 | 緑 | 紺(パソコンでは少し広い幅) |

4ステップの進め方・実行率の計算・保存・権限(RLS)は共通です。文言は `src/lib/edition.ts` の `ed(アスリート版, ビジネス版)`、見本データは `src/lib/samples.ts`、規約・アイコン・manifest は `public-business-coach/` にあります。

```bash
npm run dev:business:mock      # Supabase なしで画面を試す(ログイン方法は上の表と同じ)
npm run build:business:demo    # 見本の画面 → dist-business-coach-demo
npm run build:business         # 本番用 → dist-business-coach
```

公開するとき:

1. **アスリート版とは別の Supabase プロジェクト**を作り、下の「本番の準備」と同じ手順で設定する。同じプロジェクトを使うと、管理画面にテニスの受講者とメンバーが混ざって表示されます
2. 手元で本番用にビルドするときは、接続先を `.env.business.local` に書く(`.env` のアスリート版と同じ接続先のままだと、ビルドが止まります)
3. Vercel などでは、同じリポジトリからもう1つプロジェクトを作り、環境変数に `VITE_EDITION=business` と、新しい `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` を入れる。ビルドコマンドは `npm run build` のままでよい
4. `public-business-coach/privacy.html` と `terms.html` の `[ ]` の中を埋め、専門家の確認を受けてから「雛形です」の行を消す
5. パスワード再設定メールの維持(`smtp-keepalive.yml`)も使うなら、GitHub の Secrets に `GRIT_BIZ_SUPABASE_URL`・`GRIT_BIZ_SUPABASE_ANON_KEY`・`GRIT_BIZ_TEST_EMAIL` を入れる

### 2つの版の分け方

| | アスリート版 | ビジネス版 |
| --- | --- | --- |
| データベース・アカウント | 今の Supabase プロジェクト | 新しい Supabase プロジェクト |
| 公開 URL・管理画面・招待リンク | 今の URL | 新しい URL |
| コーチのログイン | 今のアカウント | ビジネス版で作り直す(同じメールアドレスも使える。2段階認証は別に登録) |
| バックアップ | それぞれの URL と鍵で別々に取る | 同左 |

コードだけは共通なので、アプリの修正は1回で両方に入ります。

## 本番の準備

### 1. Supabase のプロジェクトを作る

1. <https://supabase.com> でプロジェクトを作る。**リージョンは Tokyo (ap-northeast-1)** を選ぶ。
2. **SQL Editor** で `supabase/setup-all.sql` の中身を全部貼り付けて、1回実行する
   (`supabase/migrations/` の3つのファイルを順につなげたもの)。
   Supabase CLI を使う場合は `supabase link` のあと `supabase db push`。
3. **Authentication → Sign In / Providers**
   - Email:有効。Confirm email は下の「無料プランで使うとき」を参照
   - **Minimum password length を 8 以上**
   - Anonymous sign-ins:OFF のまま
   - 「Allow new users to sign up」は ON のまま(招待トークンのない登録はデータベースの
     トリガーで拒否されるため、誰でも登録できる状態にはならない)
4. **Authentication → Multi-Factor**:TOTP を有効にする(コーチの2段階認証に使う)
5. **Authentication → URL Configuration**
   - Site URL:公開する URL(例 `https://grit.example.com/`)
   - Redirect URLs:同じ URL を追加(確認メール・パスワード再設定の戻り先)
6. **Authentication → Rate Limits**:ログイン試行・メール送信の上限を確認する
   (画面側でも5回失敗で30秒待機にしている)
7. 招待メール・再設定メールの文面(**Authentication → Emails**)を日本語にしておく
8. バックアップ:無料プランには自動バックアップがないため、下の「バックアップと復元」の手順で取る

### 無料プランで使うとき

受講者が数十〜200人ほどなら、Supabase の無料プランで動かせる見込みです(上限は変わるので、契約前に公式の料金ページで確認してください)。
このアプリで先に効いてくるのは、人数(月5万人まで)や容量(500MB)ではなく**データ通信量(月5GB)**です。
管理画面の自動更新は、保存した1人分の行だけを受け取り、取りこぼしの確認も「最終更新日時」だけを読むので、受講者が増えても通信量はあまり増えません。

- **確認メール**:Supabase 標準のメール送信は1時間に数通しか送れず、プロジェクトのチームメンバー以外には届きません。次のどちらかにします。
  - **Confirm email を OFF にする**(いちばん簡単。招待リンクが1回限り・期限付きなので、登録の入口は守られる)
  - Resend や Brevo などの無料枠のメール送信サービスを **Authentication → Emails → SMTP Settings** に設定して ON にする
  - パスワード再設定のメールも同じ仕組みで送られるので、SMTP を設定するまでは受講者に届きません(ダッシュボードの「Send password recovery」も同じ)。それまでは下の「パスワードを忘れた受講者がいるとき」の手順で対応します
- **一時停止**:7日間だれも使わないとプロジェクトが止まります(データは消えず、ダッシュボードから再開できます)。長い休みの前後に注意してください。
- **バックアップ**:自動では取られないので、下の手順で週に1回ほど取ってください。

### 2. 画面の設定

```bash
cp .env.example .env
# VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY を Project Settings → API の値にする
npm run dev           # http://localhost:5173
```

anon key は公開してよい鍵です(守りは RLS)。**service_role key は画面や .env に絶対に入れない**でください。

### 3. コーチのアカウントを作る

**コマンドを使わない方法(おすすめ)**:Supabase の **SQL Editor** で次を実行すると、コーチ用の招待トークン(1日有効・1回限り)が出ます。

```sql
select * from public.create_coach_invite('コーチの名前');
```

公開 URL の後ろに `#/join/` とトークンを付けたアドレス(例 `https://grit.example.com/#/join/0a1b2c...`)を開き、受講者と同じ画面で登録します(年齢は「18歳以上」)。
この関数は SQL Editor からだけ実行でき、画面や API からは呼べません。

**コマンドで作る方法**:手元のパソコンから作る場合は次のとおりです。

```bash
SUPABASE_URL=https://xxxx.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=eyJ... \
npm run create-coach -- coach@example.com "コーチ名"
```

そのメールとパスワードでログインすると、2段階認証(認証アプリで QR を読む)→ 管理画面のパスコード設定、の順に案内されます。
コーチが複数でも、同じ手順で追加すればそれぞれ全受講者を閲覧できます。

### 4. 公開する

- **Vercel**:このフォルダ(`grit-note`)をルートにしてインポート。環境変数 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` を設定。`vercel.json` のヘッダーが使われる。
- **Netlify / Cloudflare Pages**:ビルドコマンド `npm run build`、公開ディレクトリ `dist`、ベースディレクトリ `grit-note`。`public/_headers` のヘッダーが使われる。

どれも HTTPS が自動で付きます。独自ドメインを使うときは、Supabase の Site URL と Redirect URLs も合わせて変えてください。
Supabase を独自ドメインで使う場合は、`_headers` / `vercel.json` の `connect-src` も直します。

## バックアップと復元

service_role key を使うので、**コーチの手元のパソコンでだけ**実行します。

```bash
export SUPABASE_URL=https://xxxx.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=eyJ...      # Project Settings → API の service_role key

npm run backup                                # backups/grit-backup-プロジェクトID-日付.json に全員分を保存
npm run backup -- --out /path/to/folder       # 保存先を指定
npm run backup:business                       # ビジネス版。grit-business-coach-backup-プロジェクトID-日付.json に保存
```

- ファイルには未成年の氏名・感情の記録・保護者の連絡先が入ります。パスワードを付けた場所に保存し、**GitHub には上げない**でください(`backups/` は `.gitignore` 済み)。
- 画面には件数だけを表示し、氏名や記録の本文は出しません。パスワードは含まれません。

復元(何も付けないと「何をするか」を表示するだけで、データは変わりません):

```bash
npm run restore -- backups/grit-backup-XXXX.json                              # 確認だけ
npm run restore -- backups/grit-backup-XXXX.json --apply                      # 同じメールの受講者のノートを書き戻す
npm run restore -- backups/grit-backup-XXXX.json --apply --recreate-users     # いない受講者はアカウントごと作り直す
```

- 作り直した受講者は、元の同意日時・保護者情報・利用停止の状態も戻ります。パスワードは戻せないので「パスワードを忘れた方」から決め直してもらいます。
- コーチは `create-coach` で作り直し、2段階認証とパスコードを設定し直します。招待リンクは戻しません。
- **復元を一度試すには**、無料プランで作れる2つ目のプロジェクトを練習用に作り、マイグレーションを流してから、そちらの URL と鍵で `--apply --recreate-users --other-project` を実行するのが安全です。
- バックアップ元と違うプロジェクトには、`--other-project` を付けないと戻せません(アスリート版とビジネス版の取り違えを防ぐため)。

## パスワード再設定メール(Brevo の SMTP)

Supabase 標準のメール送信は受講者に届かないので、Brevo(無料で1日300通)をつなぐ。

1. Brevo で送信元のメールアドレスを登録して確認する(Senders)。gmail.com などの無料アドレスは、Brevo が送信元を自分のドメインのアドレスに書き換えて送る。自分のドメインのアドレスを認証すると届きやすい
2. Brevo の **SMTP & API → SMTP** で、SMTP ログインを確かめ、SMTP キーを作る
3. Supabase の **Authentication → Emails → SMTP Settings** で Custom SMTP を ON にし、Host `smtp-relay.brevo.com`・Port `587`・Username(SMTP ログイン)・Password(SMTP キー)・送信元を入れる
4. **Authentication → Emails → Templates → Reset password** のリンクを、次の形にする(どのブラウザで開いても使えるよう、アプリ側で token_hash を確かめる)
   ```
   {{ .SiteURL }}/?type=recovery&token_hash={{ .TokenHash }}
   ```
   Site URL が公開中のアドレスになっていること
5. Brevo の SMTP キーは **90日使われないと期限切れ** になる。`.github/workflows/smtp-keepalive.yml` が毎月3日にテスト用の受講者へ再設定メールを送って、キーを使われた状態に保つ。GitHub の **Settings → Secrets and variables → Actions** に `GRIT_SUPABASE_URL`・`GRIT_SUPABASE_ANON_KEY`(公開用キー)・`GRIT_TEST_EMAIL` を入れておく。キーそのものの有効期限(作ったときに選んだ期間)が来る前に、新しいキーを作って Supabase に入れ直す

## パスワードを忘れた受講者がいるとき

パスワードは元に戻せない形で保存されるので、コーチにも Supabase の管理画面にも見えません。SMTP を設定していれば、受講者がログイン画面の「パスワードを忘れた方」から自分で決め直せます。設定していないときは、コーチが仮のパスワードを入れます。

1. Supabase の **SQL Editor** で次を実行する(仮パスワードは毎回ちがう8文字以上にする)
   ```sql
   update auth.users
   set encrypted_password = extensions.crypt('仮のパスワード', extensions.gen_salt('bf'))
   where email = '受講者のメールアドレス';
   ```
   「Success. 1 rows affected」なら成功(0 rows ならメールアドレスの打ち間違い)
2. 仮のパスワードを、その受講者にだけ個別に伝える
3. 受講者は仮のパスワードでログインし、「G 目標」画面の下の **アカウント → パスワードを変更** で自分だけのパスワードに変える

ログイン中のパスワード変更は、今のパスワードを確かめてから行います(端末を借りた人が勝手に変えられないように)。

## 使い方の流れ

1. コーチが管理画面 →「招待・受講者管理」→ メモと有効期限を入れて「招待リンクを発行」
2. 出てきたリンクを LINE などで受講者(ジュニアは保護者)に送る。**リンクは1回だけ、期限内だけ使える**
3. 受講者がリンクを開き、説明を読んで同意 → 名前・メール・パスワードを登録
   (18歳未満は保護者の氏名・連絡先・同意が必須。同意日時は `profiles` に保存)
4. 受講者はノートを記入。入力は約1秒で自動保存され、別のスマホでログインしても同じ内容が見える
5. コーチは一覧で全員の進み具合を確認(受講者が保存すると自動で更新)
6. 4週間が終わると、行動の画面に「次の4週間を始める」が出る。押すと今の4週間の実行率を「これまでの記録」に残し、今日から新しい4週間になる(月間計画の中から、途中で始めることもできる)。「前の4週間と同じ行動を入れる」を選ぶと、同じ週・同じ曜日の行動をチェックを外して写す。記録は受講者のノートとコーチの詳細画面の両方で見られる
   「振り返りレポートを見る」で期(今の4週間か、これまでの各期)を選ぶと、各週のテーマ・行動目標と、行動ごとの実行率(「いつ ・ どのくらい ・ 何を」の表記)が見られる
   (記録は最大60期間。毎日の行動の細かい記録は、1人あたりの保存容量の上限を超えないよう、約1年より古いものから消す)

## 権限の設計(Row Level Security)

| 表 | 受講者 | コーチ(2段階認証済み) | ログインなし |
| --- | --- | --- | --- |
| `notes` | 自分の行だけ読む・書く(削除は不可) | 全員分を**読むだけ** | 何もできない |
| `profiles` | 自分の行だけ読む | 全員分を読む | 何もできない |
| `invites` | 何もできない | 読む・未使用のものを取り消す | 何もできない |
| `coach_settings` | 何もできない | 自分の行だけ | 何もできない |

- コーチの判定は `profiles.role = 'coach'` **かつ** 2段階認証済み(JWT の `aal = aal2`)。パスワードだけのセッションでは受講者の記録は返らない。
- 役割は受講者が登録時に名乗っても変えられない(コーチは service_role でのみ作れる `app_metadata.role` で判定)。
- 招待トークンは SHA-256 のハッシュだけを保存。登録はトリガーで「招待が有効」「同意あり」「未成年は保護者同意あり」を確認し、満たさなければ登録自体が失敗する。
- 利用停止中の受講者は、自分のノートも読み書きできない(記録は残る)。
- 退会(本人)・削除(コーチ)は `auth.users` から消し、プロフィールとノートはカスケードで完全に消える。
- ノートは 256KB を超えると拒否。`updated_at` はサーバー時刻。

## テスト

```bash
npm test                 # 試作版と、実行率・今日の完了数・週の日付・まとめ文・デモデータが一致するか
npm run test:rls         # 権限制御(PostgreSQL が必要。PGURL で接続先を指定)
```

`test:rls` は、空の PostgreSQL に `supabase/tests/shim.sql`(Supabase と同じ `auth.uid()` / `auth.jwt()`)と
マイグレーションを流し、Supabase と同じ方法(ロール `authenticated` + `request.jwt.claims`)で各利用者になりすまして確かめます。
GitHub Actions(`.github/workflows/grit-note.yml`)でも、push のたびに両方のテストとビルドを実行します。

## 受け入れ基準との対応

| 基準 | 実装・確認方法 |
| --- | --- |
| ログインしていない人は記録を読めない | anon ロールに表の権限なし(`rls.test.ts`「ログインしていない人」) |
| 受講者Aは受講者Bの記録を読めない・書けない・消せない | RLS(`rls.test.ts`「受講者Aの資格で受講者Bのノートを操作する」) |
| コーチは全員を読めるが書き換えられない | RLS(`rls.test.ts`「コーチ」) |
| 招待リンクは1回だけ・期限切れは使えない | トリガー(`rls.test.ts`「招待リンクと登録」) |
| 同意しないと登録できない | 画面の必須チェック + トリガーでも拒否 |
| 約1秒で保存、別のスマホでも同じ内容 | 入力停止 0.9 秒後に保存(同時に1件) |
| 通信が切れても入力が消えず、復帰後に保存 | 端末の一時キャッシュ + `online` で再送。失敗は画面に文字で表示 |
| ログアウト後、別アカウントで前の人の記録が見えない | キャッシュのキーにユーザーID + ログアウトで全削除 |
| パスコード:5回で30秒待機、10分で自動ロック、平文保存なし | PBKDF2-SHA256(15万回)で保存 |
| 感情4項目に「最低5個」と個数カウンター | 試作版と同じ(宣言には条件なし) |
| 試作版と実行率・今日の完了数が一致 | `note.test.ts`(試作版のソースから関数を取り出して比較) |
| 幅360pxで横スクロールなし、ダークでも読める | 360px・ライト/ダークの両方で全画面を確認済み |
| `<script>` などを入れても実行されない | 表示は必ず `esc()`。CSP で外部・インラインのスクリプトを禁止 |

## 未決事項(仮置きのまま実装)

| 項目 | 仮置き |
| --- | --- |
| 受講者のログイン方法 | メールアドレスとパスワード |
| ジュニアのアカウント | 保護者のメールで受講者アカウントを作る |
| コーチの人数 | 複数でも動く(全員が全受講者を見られる) |
| コーチからのコメント | なし(将来の拡張) |
| データの置き場所 | 日本(Supabase の Tokyo リージョン) |
| 規約・プライバシーポリシー | `public/privacy.html` / `public/terms.html` は**雛形**。公開前に専門家の確認が必要 |

## 補足

- フォントは試作版と同じく Google Fonts から読み込みます。利用者のアクセス情報を Google に送りたくない場合は、フォントファイルを `public/` に置いて読み込み先を変えてください。
- ログやエラー表示に、記録の本文や氏名は出しません(エラーはコードだけを扱う)。
