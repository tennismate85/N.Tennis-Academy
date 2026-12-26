/**
 * 受講者のノート(G・R・I・T の4ステップ)。画面の文言と構成は試作版と同じ。
 * 保存のルール(試作版から引き継ぎ):
 *  - データを読み込む前には、クラウドへ書き込まない。読み込みに失敗したら、既存のデータを空で上書きしない。
 *  - 入力のつど端末に保存し、クラウドへは入力が止まって約1秒後にまとめて保存する(同時に送る書き込みは1つだけ)。
 *  - 失敗したら最大3回まで再試行し、失敗したことを画面に文字で示す。
 */
import { esc } from "../lib/esc";
import { readCache, writeCache } from "../lib/cache";
import {
  type IgnKey, type Note, allDates, blank, curWeek, futureDays, hasActions, hasContent, lab, norm, P, periodEnded, progOf, startNext, summaryOf, today, weekOf,
} from "../lib/note";
import { SEND_BY, ed } from "../lib/edition";
import { ApiError } from "../lib/api";
import { defaultPeriod, reportHtml } from "./report";
import { type Ctx, type Head, type Screen, PRIVACY_LINE, copyText, eye, histHtml, lim } from "./common";

type Sync = "init" | "cloud" | "saving" | "offline" | "readfail" | "error";
const SYNC: Record<Sync, string> = {
  init: "読み込み中…",
  cloud: "✓ 保存済み",
  saving: "保存中…",
  offline: "オフラインです。入力はこの端末に一時保存し、通信が戻ったら自動で保存します。",
  readfail: "記録を読み込めませんでした。通信を確認してください。それまでの入力はこの端末に一時保存されます。",
  error: "クラウドへの保存に失敗しました。通信を確認して、もう一度操作してください。(この端末には一時保存済みです)",
};

export function studentScreen(ctx: Ctx): Screen {
  const api = ctx.api;
  const uid = ctx.session!.uid;
  let S: Note = blank();
  let tab: "goal" | "road" | "ign" | "act" = "act";
  let wk: number | null = null;
  let open: Record<string, boolean> = {};
  let msg = "";
  let loaded = false;      // 最初の読み込みが終わったか(成功・失敗どちらでも)
  let ready = false;       // クラウドから読み込めたか(true になるまでクラウドへ書かない)
  let sync: Sync = "init";
  let dirty = false, busy = false, fails = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryLoad: ReturnType<typeof setTimeout> | undefined;
  let delStep = 0;
  let nextStep = 0, carryOn = false;   // 「次の4週間を始める」の確認(0: ボタン、1: 確認中)と、前の行動を引き継ぐか
  let report: string | null = null;    // 振り返りレポートで見ている期(null: レポートを閉じている)
  let pwOpen = false, pwBusy = false, pwMsg = "", pwOk = false;   // パスワード変更フォーム
  let disposed = false;
  const TD = () => today();

  // ---------- 保存 ----------
  function save() {
    writeCache(uid, S, true);
    dirty = true;
    fails = 0;
    clearTimeout(timer);
    if (ready) timer = setTimeout(push, 900);
  }

  async function push() {
    clearTimeout(timer);
    if (!dirty || !ready || disposed) return;
    if (busy) { timer = setTimeout(push, 500); return; }
    busy = true; dirty = false;
    const snap = JSON.parse(JSON.stringify(S));
    sync = "saving"; ctx.renderHead();
    try {
      await lim(api.saveNote(uid, snap), 15000);
      busy = false; fails = 0;
      if (!dirty) writeCache(uid, S, false);
      sync = "cloud"; ctx.renderHead();
      if (dirty) push();
    } catch {
      busy = false; dirty = true; fails++;
      sync = navigator.onLine ? "error" : "offline"; ctx.renderHead();
      if (fails < 3) timer = setTimeout(push, 4000);
    }
  }

  async function load() {
    clearTimeout(retryLoad);
    const c = readCache(uid);
    if (!loaded && c) S = norm(c.data);
    try {
      const r = await lim(api.loadNote(uid), 10000);
      if (disposed) return;
      const c2 = readCache(uid);
      if (c2 && c2.pending) {
        // この端末に未保存の変更があるときは、それを優先してクラウドへ送る
        S = norm(c2.data); dirty = true;
      } else if (r) {
        S = norm(r.data); writeCache(uid, S, false);
      } else {
        S = c2 ? norm(c2.data) : blank();
        dirty = hasContent(S);
      }
      if (!loaded || sync === "readfail") wk = null;
      ready = true; loaded = true;
      sync = navigator.onLine ? "cloud" : "offline";
      ctx.render();
      if (dirty) push();
    } catch {
      if (disposed) return;
      loaded = true; sync = navigator.onLine ? "readfail" : "offline";
      ctx.render();
      retryLoad = setTimeout(load, 20000);
    }
  }

  const onOnline = () => {
    if (!ready) { load(); return; }
    if (dirty) { fails = 0; push(); } else { sync = "cloud"; ctx.renderHead(); }
  };
  const onOffline = () => { if (sync !== "readfail") { sync = "offline"; ctx.renderHead(); } };
  const onHide = () => { if (document.visibilityState === "hidden" && dirty && ready) push(); };
  addEventListener("online", onOnline);
  addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onHide);
  load();

  // ---------- 表示用のヘルパー ----------
  const getP = (p: string): unknown => p.split(".").reduce<any>((o, k) => (o == null ? "" : o[k]), S);
  function setP(p: string, v: string) {
    const k = p.split(".");
    let o: any = S;
    for (let i = 0; i < k.length - 1; i++) { if (o == null) return; o = o[k[i]]; }
    if (o != null) o[k[k.length - 1]] = v;
  }
  const fid = (p: string) => "f-" + p.replace(/\./g, "-");
  function f(p: string, l: string, ph: string, t?: "ta" | "date") {
    const v = esc(getP(p)), id = fid(p);
    return '<label for="' + id + '">' + l + "</label>" + (t === "ta"
      ? '<textarea id="' + id + '" data-p="' + p + '" placeholder="' + esc(ph) + '">' + v + "</textarea>"
      : '<input id="' + id + '" type="' + (t || "text") + '" data-p="' + p + '" placeholder="' + esc(ph) + '" value="' + v + '">');
  }
  const days = () => S.act.days;
  const prog = (ds: string[]) => progOf(S, ds);

  // ---------- 各ステップ ----------
  function viewGoal() {
    return '<section>' + eye("G", "Step 1 · Goal") + '<h2>ステップ1:目標宣言</h2><p class="lead">願いを、言葉にして宣言する。心から挑戦したいことを書こう。</p>' +
      f("goal.name", "お名前", "例:山田 太郎") +
      f("goal.wish", "① 心から挑戦したい、実現したいこと", ed("例:全国大会出場!まずは県No.1になる!", "例:新規事業を立ち上げて、事業責任者になる!"), "ta") +
      f("goal.deadline", "② いつまでに実現する?(年月、または年齢)", ed("例:中学3年生までに", "例:2年後の3月までに、35歳までに")) +
      f("goal.scene", "③ 実現したとき、どんな状態?(情景が浮かぶように)", ed("例:全国の強い選手と戦えて、楽しんでいる", "例:立ち上げた事業が黒字になり、チームで乾杯している"), "ta") +
      f("goal.why", "④ なぜ、それに挑戦したい?", ed("例:テニスが好き。好きなことで1番になりたい", "例:自分のアイデアで、お客様の困りごとを解決したい"), "ta") +
      f("goal.decl", "⑤ 宣言文(①②をつなげて)", "私は、〇〇までに、〇〇を実現する。", "ta") +
      f("goal.date", "⑥ 宣言日", "", "date") + "</section>" +
      '<div class="card"><h2>共有・リセット</h2><p class="lead">いまの内容と今日までの実行状況を、コーチに送る用の文章にまとめます。</p><div class="row2"><button class="small" data-a="copy">まとめをコピー</button><button class="small" data-a="reset">すべて消す</button></div><p class="msg" role="status">' + esc(msg) + "</p></div>" +
      '<div class="card"><h2>アカウント</h2><p class="lead">ログイン中:' + esc(ctx.session!.email) + '</p><div class="row2"><button class="small" data-a="logout">ログアウト</button>' +
      (pwOpen ? "" : '<button class="small" data-a="pw-open">パスワードを変更</button>') +
      (delStep === 0
        ? '<button class="small" data-a="del-me">退会する</button>'
        : '<button class="small danger" data-a="del-me2">本当に退会する(記録をすべて削除)</button><button class="small" data-a="del-cancel">やめる</button>') +
      '</div>' + viewPw() + '<p class="empty" style="margin:8px 0 0">退会すると、あなたのノートとアカウントは完全に削除され、元に戻せません。</p>' +
      '<p class="empty" style="margin:4px 0 0"><a href="./privacy.html">プライバシーポリシー</a> ・ <a href="./terms.html">利用規約</a></p></div>';
  }

  function viewPw() {
    const done = pwOk ? '<p class="msg" role="status">パスワードを変更しました。次回から新しいパスワードでログインしてください。</p>' : "";
    if (!pwOpen) return done;
    return '<form data-form="pw" novalidate style="margin-top:10px">' +
      '<label for="pw0">今のパスワード</label><input id="pw0" name="p0" type="password" autocomplete="current-password">' +
      '<label for="pw1">新しいパスワード(8文字以上)</label><input id="pw1" name="p1" type="password" autocomplete="new-password">' +
      '<label for="pw2">新しいパスワード(もう一度)</label><input id="pw2" name="p2" type="password" autocomplete="new-password">' +
      '<div class="row2"><button class="small" type="submit"' + '>変更する</button><button class="small" type="button" data-a="pw-cancel">やめる</button></div>' +
      '<p class="msg err" role="alert">' + esc(pwMsg) + "</p></form>";
  }

  function pwErr(e: unknown) {
    const c = e instanceof ApiError ? e.code : "";
    if (c === "WRONG_PASSWORD") return "今のパスワードが違います。";
    if (c === "SAME_PASSWORD") return "今までと違うパスワードを入力してください。";
    if (c === "WEAK_PASSWORD") return "パスワードが弱すぎます。もっと長く、推測されにくいものにしてください。";
    if (c === "RATE_LIMIT") return "試行回数が多すぎます。しばらく待ってから、もう一度お試しください。";
    if (e instanceof Error && e.message === "TIMEOUT") return "通信に時間がかかっています。通信を確認して、もう一度お試しください。";
    return "変更できませんでした。通信を確認して、もう一度お試しください。";
  }

  function viewRoad() {
    let h = '<section>' + eye("R", "Step 2 · Roadmap") + '<h2>ステップ2:ロードマップ</h2><p class="lead">願いを、行動までの道筋に落とす。結果目標 → 達成要因 → 行動目標。</p>' +
      '<p class="lab">① 生涯の目標(ステップ1から)</p><p class="ro">' + (esc(S.goal.wish) || "ステップ1で入力すると表示されます") + "</p>" +
      f("road.period", "② 期間", "例:1年") +
      f("road.result", "③ 結果目標(数字や状態で測れるように)", ed("例:1年間で、県No.1選手になる", "例:1年間で、新規契約を24件獲得する"), "ta") + "</section>";
    S.road.f.forEach((_x, i) => {
      h += "<section><h2>達成要因 " + (i + 1) + "</h2>" +
        f("road.f." + i + ".s", "目指す状態(〇〇できている状態)", ed("例:最後まで戦い抜く体力がある状態", "例:初対面の相手にも、自信を持って提案できる状態")) +
        f("road.f." + i + ".a.0", "行動目標1(何を、どのくらい)", ed("例:平日週3回、練習前に30分ランニング", "例:平日毎朝、始業前に15分、商談の準備をする")) +
        f("road.f." + i + ".a.1", "行動目標2", ed("例:平日週2回、練習前に縄跳び15分", "例:週2回、見込みのお客様に5件連絡する")) + "</section>";
    });
    return h;
  }

  function il(k: IgnKey, l: string, ph: string, min?: number) {
    const L = S.ign[k] || [], n = L.length;
    return '<div class="ig"><div class="ih"><b>' + l + "</b>" + (min ? '<span class="cnt' + (n >= min ? " ok" : "") + '">' + (n >= min ? "✓ " + n + "個書けました" : n + " / " + min + "個") + "</span>" : "") + "</div>" +
      L.map((x, i) => '<div class="irow"><input data-p="ign.' + k + "." + i + '" value="' + esc(x) + '" aria-label="' + esc(l) + " " + (i + 1) + '"><button class="small" data-a="idel" data-k="' + k + '" data-i="' + i + '">削除</button></div>').join("") +
      '<div class="irow"><input data-ik="' + k + '" placeholder="' + esc(ph) + '" aria-label="' + esc(l) + ' に追加"><button class="btn" data-a="iadd" data-k="' + k + '">追加</button></div></div>';
  }

  function viewIgn() {
    return '<section>' + eye("I", "Step 3 · Ignite") + '<h2>ステップ3:モチベーション</h2><p class="lead">悔しさ・悲しさは、成長するためのエネルギー。喜びも悔しさも書き出して、行動の力に変えよう。いくつでも追加できます。</p><p class="note"><b>感情の各項目(嬉しい・楽しい・悔しい・悲しい)は、最低5個は書き出しましょう。</b></p>' +
      '<p class="lab">結果目標(ステップ2から)</p><p class="ro">' + (esc(S.road.result) || "ステップ2で入力すると表示されます") + "</p>" +
      il("happy", "【嬉しい】目標に向かう道中、達成したとき", ed("例:成長できる。応援してくれる人がいる。", "例:お客様に感謝された。チームで成果を出せた。"), 5) +
      il("fun", "【楽しい】目標に向かう道中、達成したとき", ed("例:強い選手と試合をするのが楽しい。", "例:難しい課題を、仲間と解決するのが楽しい。"), 5) +
      il("frus", "【悔しい・腹が立つ】どんなとき?", ed("例:試合に負けたとき。", "例:準備不足で、商談を逃したとき。"), 5) +
      il("sad", "【悲しい】どんなとき?", ed("例:緊張で実力が出せなかったとき。", "例:会議で、言いたいことを言えなかったとき。"), 5) +
      il("vow", "【宣言】その悔しさ・悲しさを、どんな行動に変える?", "だから、私は〇〇する。") + "</section>";
  }

  function taskHtml(k: string, x: { w: string; t: string; a: string; d: boolean }, i: number) {
    return '<div class="task' + (x.d ? " done" : "") + '"><input type="checkbox" data-a="tg" data-d="' + k + '" data-i="' + i + '"' + (x.d ? " checked" : "") + ' aria-label="' + esc(x.t) + ' 完了"><div class="tx">' + esc(x.t) + "<small>" + esc([x.w, x.a].filter(Boolean).join(" / ")) + '</small></div><span class="st" aria-hidden="true">' + (x.d ? "完了" : "未") + '</span><button class="small" data-a="del" data-d="' + k + '" data-i="' + i + '" aria-label="' + esc(x.t) + ' を削除">削除</button></div>';
  }
  const addRow = (attr: string) => '<div class="addrow" ' + attr + '><input data-f="w" placeholder="いつ(' + ed("例:18:00 練習前", "例:8:30 始業前") + ')" aria-label="いつ"><input data-f="a" placeholder="どのくらい(例:15分)" aria-label="どのくらい"><input class="full" data-f="t" placeholder="何を(' + ed("例:縄跳び", "例:商談の準備") + ')" aria-label="何を"></div>';

  function viewAct() {
    const a = S.act, td = TD();
    if (wk === null) wk = curWeek(S, td);
    const wp = prog(weekOf(S, wk, td)), ap = prog(allDates(S, td));
    let h = '<section>' + eye("T", "Step 4 · Take action") + '<h2>ステップ4:行動スケジュール</h2><p class="lead">4週間で、願いを毎日の行動に変える。</p>' +
      "<div><b>第" + (wk + 1) + "週の実行率 " + wp.r + '%</b> <span class="empty">(' + wp.d + "/" + wp.t + ')</span><div class="bar" role="img" aria-label="第' + (wk + 1) + "週の実行率 " + wp.r + '%"><i style="width:' + wp.r + '%"></i></div><span class="empty">4週間の合計 ' + ap.r + "%(" + ap.d + "/" + ap.t + ')</span><div class="bar thin" role="img" aria-label="4週間の実行率 ' + ap.r + '%"><i style="width:' + ap.r + '%"></i></div></div>' +
      (periodEnded(S, td) ? '<div class="done-card" role="status"><b>4週間が終わりました。おつかれさまでした!</b><p style="margin:6px 0 0">4週間の実行率は <b>' + ap.r + "%</b>(" + ap.d + "/" + ap.t + ")でした。この4週間は「これまでの記録」に残せます。</p>" + nextBox() + "</div>" : "") +
      '<details class="plan" data-k="plan"' + (open.plan ? " open" : "") + '><summary>月間計画を書く・見る</summary>' +
      f("act.start", "開始日", "", "date") + f("act.month", "月間目標(1か月で取り組むこと)", ed("例:まずは体力・体幹トレーニングをする", "例:まずは朝の時間の使い方を整える"), "ta");
    for (let i = 0; i < 4; i++) h += f("act.weeks." + i + ".t", "第" + (i + 1) + "週のテーマ(一言で)", ed("例:練習前トレーニングを習慣にする", "例:始業前の15分を習慣にする")) + f("act.weeks." + i + ".g", "第" + (i + 1) + "週の行動目標", ed("例:平日練習前にランニング30分か縄跳び15分", "例:平日の始業前に、商談の準備か読書を15分"), "ta");
    if (!periodEnded(S, td)) h += '<p class="lab">次の4週間</p><p class="empty" style="margin:0">4週間の途中でも、今日から新しい4週間を始められます。</p>' + nextBox();
    h += '</details></section><div class="weeks" role="group" aria-label="週の切り替え">';
    for (let j = 0; j < 4; j++) h += '<button data-a="wk" data-w="' + j + '" aria-pressed="' + (j === wk) + '">第' + (j + 1) + "週</button>";
    h += "</div>";
    const wo = a.weeks[wk];
    if (wo.t || wo.g) h += '<div class="card"><b>' + esc(wo.t) + '</b><p class="empty" style="margin:2px 0 0">' + esc(wo.g) + "</p></div>";
    // 仕事の行動は平日が中心なので、ビジネス版では「平日だけ」を先に出す
    const addAll = '<button class="small" data-a="addall" data-m="all">毎日に追加</button>', addWd = '<button class="small" data-a="addall" data-m="wd">平日(月〜金)だけに追加</button>';
    h += '<div class="card"><b>この週にまとめて追加</b>' + addRow('data-wrow="1"') + '<div class="row2">' + ed(addAll + addWd, addWd + addAll) + "</div></div>";
    weekOf(S, wk, td).forEach((k, i) => {
      const L = days()[k] || [], p = prog([k]), isT = k === td;
      h += '<details class="day' + (isT ? " today" : "") + '" data-k="' + k + '"' + ((open[k] || (isT && open[k] === undefined)) ? " open" : "") + "><summary><span>" + (i + 1) + "日目 " + lab(k) + (isT ? "(今日)" : "") + '</span><span class="empty">' + p.d + "/" + p.t + '</span></summary><div class="in">' +
        (L.length ? L.map((x, n) => taskHtml(k, x, n)).join("") : '<p class="empty">この日の行動はまだありません。</p>') +
        addRow('data-drow="' + k + '"') + '<div class="row2"><button class="btn" data-a="add" data-d="' + k + '">この日に追加</button></div></div></details>';
    });
    return h + histHtml(S.act.hist, open);
  }

  function nextBox() {
    if (nextStep === 0) return '<div class="row2"><button class="btn" data-a="next">次の4週間を始める</button></div>';
    const td = TD(), fd = futureDays(S, td);
    return '<p class="note" style="margin:10px 0 0">今の4週間を「これまでの記録」に残して、今日 ' + lab(td) + " から新しい4週間を始めます。月間目標と週のテーマは空になります。" +
      (fd ? "今日から先の日にもう入れてある行動(" + fd + "日分)は、そのまま新しい4週間に残ります。" : "新しい4週間は、行動が入っていない状態から始まります。") + "</p>" +
      (hasActions(S, td) ? '<label class="chk"><input type="checkbox" id="carry"' + (carryOn ? " checked" : "") + '><span>前の4週間と同じ行動を入れる<small style="display:block;color:var(--muted);font-weight:400">同じ週・同じ曜日の行動を、新しい4週間に入れます。完了のチェックは外れた状態になります。</small></span></label>' : "") +
      '<div class="row2"><button class="btn" data-a="next2">今日から始める</button><button class="small" data-a="next-cancel">やめる</button></div>';
  }

  function addTask(k: string, box: Element | null) {
    if (!box) return false;
    const v = (n: string) => ((box.querySelector('[data-f="' + n + '"]') as HTMLInputElement).value || "").trim();
    if (!v("t")) { (box.querySelector('[data-f="t"]') as HTMLInputElement).focus(); return false; }
    if (!days()[k]) days()[k] = [];
    days()[k].push({ w: v("w"), t: v("t"), a: v("a"), d: false });
    return true;
  }

  function head(): Head {
    if (!loaded) return { privacy: PRIVACY_LINE, status: SYNC.init, logout: true };
    const p = prog([TD()]);
    return {
      decl: S.goal.decl || S.goal.wish || "",
      chip: p.t ? "今日の行動 " + p.d + " / " + p.t + " 完了" : periodEnded(S, TD()) ? "4週間が終わりました" : "",
      privacy: PRIVACY_LINE,
      status: SYNC[sync],
      statusAction: sync === "readfail" ? { a: "reload", label: "再読み込み" } : sync === "error" ? { a: "retry", label: "もう一度保存" } : undefined,
      nav: true,
      logout: true,
    };
  }

  return {
    head,
    render() {
      if (!loaded) return '<p class="empty">読み込み中…</p>';
      document.querySelectorAll<HTMLElement>("#nav button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.tab === tab)));
      if (report !== null) return reportHtml(S.goal.name || ctx.profile?.display_name || "", S, TD(), report);
      return tab === "goal" ? viewGoal() : tab === "road" ? viewRoad() : tab === "ign" ? viewIgn() : viewAct();
    },
    input(e) {
      const t = e.target as HTMLInputElement;
      const p = t.dataset && t.dataset.p;
      if (!p || !loaded) return;
      setP(p, t.value); save(); ctx.renderHead();
      if (p === "act.start") { wk = null; }
    },
    change(e) {
      const c = e.target as HTMLInputElement;
      if (c.id === "carry") { carryOn = c.checked; return; }
      if (c.id === "rp-sel") { report = c.value; ctx.render(); return; }
      if (c.dataset && c.dataset.a === "tg") {
        const L = days()[c.dataset.d!];
        const x = L && L[+c.dataset.i!];
        if (x) { x.d = c.checked; save(); ctx.render(); }
      } else if (c.dataset && c.dataset.p === "act.start") {
        ctx.render();
      }
    },
    keydown(e) {
      const t = e.target as HTMLInputElement;
      if (e.key === "Enter" && t.dataset && t.dataset.ik && !e.isComposing) {
        e.preventDefault();
        const bt = t.parentNode && (t.parentNode as Element).querySelector<HTMLElement>('[data-a="iadd"]');
        if (bt) bt.click();
      }
    },
    click(b) {
      if (b.dataset.tab) { tab = b.dataset.tab as typeof tab; report = null; msg = ""; delStep = 0; ctx.render(); scrollTo(0, 0); return true; }
      const a = b.dataset.a;
      if (!a || !loaded) return;
      if (a === "reload") { sync = "init"; ctx.renderHead(); load(); }
      else if (a === "retry") { fails = 0; dirty = true; push(); }
      else if (a === "wk") { wk = +b.dataset.w!; ctx.render(); }
      else if (a === "del") { const L = days()[b.dataset.d!]; if (L) { L.splice(+b.dataset.i!, 1); if (!L.length) delete days()[b.dataset.d!]; save(); ctx.render(); } }
      else if (a === "add") { const k = b.dataset.d!, box = document.querySelector('[data-drow="' + k + '"]'); if (addTask(k, box)) { open[k] = true; save(); ctx.render(); } }
      else if (a === "addall") {
        const box2 = document.querySelector("[data-wrow]");
        let n = 0;
        weekOf(S, wk ?? 0, TD()).forEach((k) => { const dow = P(k).getDay(); if (b.dataset.m === "wd" && (dow === 0 || dow === 6)) return; if (addTask(k, box2)) n++; });
        if (n) { save(); ctx.render(); }
      }
      else if (a === "iadd") {
        const k2 = b.dataset.k as IgnKey, inp = document.querySelector<HTMLInputElement>('[data-ik="' + k2 + '"]');
        const v2 = inp ? inp.value.trim() : "";
        if (!v2) { inp && inp.focus(); return; }
        S.ign[k2].push(v2); save(); ctx.render();
        const n2 = document.querySelector<HTMLInputElement>('[data-ik="' + k2 + '"]'); if (n2) n2.focus();
      }
      else if (a === "idel") { S.ign[b.dataset.k as IgnKey].splice(+b.dataset.i!, 1); save(); ctx.render(); }
      else if (a === "copy") { msg = copyText(summaryOf(S)) ? "コピーしました。" + SEND_BY + "に貼り付けて送れます。" : "コピーできませんでした。"; ctx.render(); }
      else if (a === "reset") { b.dataset.a = "reset2"; b.textContent = "本当に全部消す"; b.classList.add("danger"); }
      else if (a === "reset2") { S = blank(); save(); wk = null; open = {}; msg = "すべて消しました。"; ctx.render(); }
      else if (a === "logout") { ctx.logout(); }
      else if (a === "report") { report = defaultPeriod(S); ctx.render(); scrollTo(0, 0); }
      else if (a === "report-back") { report = null; ctx.render(); scrollTo(0, 0); }
      else if (a === "next") { nextStep = 1; ctx.render(); }
      else if (a === "next-cancel") { nextStep = 0; carryOn = false; ctx.render(); }
      else if (a === "next2") {
        const carry = carryOn && hasActions(S, TD());
        S = startNext(S, TD(), carry); nextStep = 0; carryOn = false; wk = null; open = { plan: true }; save(); ctx.render();
        scrollTo({ top: 0 });
      }
      else if (a === "pw-open") { pwOpen = true; pwOk = false; pwMsg = ""; ctx.render(); const i = document.getElementById("pw0"); if (i) i.focus(); }
      else if (a === "pw-cancel") { pwOpen = false; pwMsg = ""; ctx.render(); }
      else if (a === "del-me") { delStep = 1; ctx.render(); }
      else if (a === "del-cancel") { delStep = 0; ctx.render(); }
      else if (a === "del-me2") {
        b.setAttribute("disabled", "");
        api.deleteMyAccount().then(() => ctx.logout()).catch(() => { delStep = 0; msg = ""; alert("退会の処理に失敗しました。通信を確認して、もう一度お試しください。"); ctx.render(); });
      }
      else return;
      return true;
    },
    async submit(f) {
      if (f.dataset.form !== "pw" || pwBusy) return;
      const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value || "";
      const out = f.querySelector<HTMLElement>(".msg");
      const btn = f.querySelector<HTMLButtonElement>('button[type="submit"]');
      // 入力を消さないよう、エラーのときは画面を作り直さず、メッセージだけ書き換える
      const say = (m: string) => { pwMsg = m; if (out) out.textContent = m; };
      const p0 = v("p0"), p1 = v("p1"), p2 = v("p2");
      if (!p0) return say("今のパスワードを入力してください。");
      if (p1.length < 8) return say("新しいパスワードは8文字以上にしてください。");
      if (p1 !== p2) return say("新しいパスワードが2回とも同じになるよう入力してください。");
      if (p0 === p1) return say("今までと違うパスワードを入力してください。");
      pwBusy = true; say("");
      if (btn) { btn.disabled = true; btn.textContent = "変更中…"; }
      try {
        await lim(api.changePassword(p0, p1), 15000);
        pwBusy = false; pwOpen = false; pwOk = true; pwMsg = "";
        if (!disposed) ctx.render();
      } catch (e) {
        pwBusy = false; say(pwErr(e));
        if (btn) { btn.disabled = false; btn.textContent = "変更する"; }
      }
    },
    toggle(d) {
      if (d.dataset.k) open[d.dataset.k] = d.open;
    },
    dispose() {
      disposed = true;
      clearTimeout(timer); clearTimeout(retryLoad);
      removeEventListener("online", onOnline);
      removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onHide);
    },
  };
}

/** ログアウト前の確認に使う:未保存の変更があるか */
export function studentHasUnsaved(uid: string) {
  const c = readCache(uid);
  return !!(c && c.pending);
}
