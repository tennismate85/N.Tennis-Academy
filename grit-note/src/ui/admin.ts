/**
 * コーチの管理画面(閲覧専用)。一覧・集計・並べ替え・詳細・デモ表示・画面ロックは試作版から引き継ぎ、
 * 受講者の招待と管理(利用停止・再開・削除)を追加している。
 * 受講者が入力した文字列は、すべて esc() を通して表示する。
 */
import { MEMBER, SEND_BY, ed } from "../lib/edition";
import { type Invite, type NoteChange, type PassCfg, type Profile, inviteUrl } from "../lib/api";
import { esc } from "../lib/esc";
import { type Note, allDates, blank, isStale, lab, makeDemo, norm, progOf, rel, summaryOf, today, weekOf, daysOf } from "../lib/note";
import { checkPass, makePass } from "../lib/passcode";
import { defaultPeriod, reportHtml } from "./report";
import { type Ctx, type Head, type Screen, ADMIN_LINE, copyText, eye, fmtDate, histHtml, lim } from "./common";

interface Row { id: string; st: Note; u: number; name: string; status: Profile["status"] | null; t0: ReturnType<typeof progOf>; t4: ReturnType<typeof progOf> }

const LOCK_MS = 10 * 60 * 1000;

export function adminScreen(ctx: Ctx): Screen {
  const api = ctx.api;
  // 画面ロック
  let PASS: PassCfg | null = null, passState: "init" | "ready" | "error" = "init";
  let unlocked = false, pwNote = "", tries = 0, lockUntil = 0, pwBusy = false, lastAct = Date.now();
  // データ
  let ALL: Record<string, { st: Note; u: number }> = {};
  let PROF: Record<string, Profile> = {};
  let DEMO = false, DALL: Record<string, { st: Note; u: number }> = {}, DNAMES: Record<string, string> = {};
  let INV: Invite[] = [], invLoaded = false;
  let newInv: { url: string; exp: string; memo: string } | null = null;
  let sub: "list" | "manage" = "list";
  let sel: string | null = null, sortBy: "new" | "old" | "low" = "new";
  let report: string | null = null;   // 選んだ受講者の振り返りレポートで見ている期(null: 閉じている)
  let msg = "", adminErr = "", manageMsg = "";
  let confirmDel: string | null = null;
  const open: Record<string, boolean> = {};
  let stopWatch: (() => void) | null = null;
  let disposed = false;

  // ---------- 読み込み ----------
  (async () => {
    try {
      PASS = await lim(api.getPasscode(), 10000);
      passState = "ready";
    } catch {
      passState = "error";
    }
    if (!disposed) ctx.render();
  })();

  async function loadAll() {
    try {
      const [notes, profs] = await Promise.all([lim(api.listNotes(), 15000), lim(api.listProfiles(), 15000)]);
      if (!unlocked) return;
      const m: typeof ALL = {};
      notes.forEach((n) => { try { m[n.id] = { st: norm(n.data), u: n.updated }; } catch { /* 壊れたノートは飛ばす */ } });
      ALL = m;
      PROF = Object.fromEntries(profs.map((p) => [p.id, p]));
      adminErr = "";
    } catch {
      adminErr = MEMBER + "の記録を読み込めませんでした。通信を確認してください。";
    }
    ctx.softRender();
  }
  async function loadProfiles() {
    try { const ps = await lim(api.listProfiles(), 15000); if (unlocked) PROF = Object.fromEntries(ps.map((p) => [p.id, p])); }
    catch { /* 次の確認で取り直す */ }
  }

  /** 自動更新:保存した1人分だけを一覧に反映する */
  let live = false, lastCheck = 0, lastProf = 0, checking = false;
  let fallback: ReturnType<typeof setInterval> | undefined;
  function applyChange(c: NoteChange) {
    if (!unlocked) return;
    if (c.type === "status") { live = c.live; return; }
    if (c.type === "delete") { delete ALL[c.id]; ctx.softRender(); return; }
    const n = c.note;
    try { ALL[n.id] = { st: norm(n.data), u: n.updated }; } catch { return; }
    if (!PROF[n.id]) loadProfiles().then(() => ctx.softRender());   // 新しく登録した人
    ctx.softRender();
  }
  /**
   * 取りこぼしの確認。全員分の「最終更新日時」だけを読み、変わった人のノートだけを取り直す。
   * Realtime がつながっていれば5分ごと、つながっていなければ1分ごと。
   */
  async function check() {
    if (!unlocked || checking || document.visibilityState === "hidden") return;
    const now = Date.now();
    if (now - lastCheck < (live ? 300_000 : 60_000)) return;
    checking = true; lastCheck = now;
    try {
      const stamps = await lim(api.listNoteStamps(), 15000);
      const seen = new Set(stamps.map((s) => s.id));
      const changed = stamps.filter((s) => !ALL[s.id] || ALL[s.id].u !== s.updated).map((s) => s.id);
      Object.keys(ALL).forEach((id) => { if (!seen.has(id)) delete ALL[id]; });
      if (changed.length) (await lim(api.getNotes(changed), 15000)).forEach((n) => { try { ALL[n.id] = { st: norm(n.data), u: n.updated }; } catch { /* 飛ばす */ } });
      if (now - lastProf > 600_000 || changed.some((id) => !PROF[id])) { lastProf = now; await loadProfiles(); }
      adminErr = "";
      if (changed.length || stamps.length !== Object.keys(ALL).length) ctx.softRender();
    } catch { /* 次回また確認する */ }
    checking = false;
  }

  async function loadInvites() {
    try { INV = await lim(api.listInvites(), 15000); invLoaded = true; manageMsg = manageMsg === "招待の一覧を読み込めませんでした。" ? "" : manageMsg; }
    catch { manageMsg = "招待の一覧を読み込めませんでした。"; }
    ctx.softRender();
  }

  function onUnlock() {
    unlocked = true; tries = 0; lastAct = Date.now();
    loadAll(); loadInvites();
    stopWatch && stopWatch();
    stopWatch = api.watchNotes(applyChange);
    lastCheck = lastProf = Date.now();
    clearInterval(fallback);
    fallback = setInterval(check, 30_000);
  }
  function doLock() {
    unlocked = false; DEMO = false; sel = null; pwNote = ""; confirmDel = null; newInv = null;
    ALL = {}; PROF = {}; INV = []; invLoaded = false;
    stopWatch && stopWatch(); stopWatch = null;
    clearInterval(fallback); live = false;
  }

  // 10分無操作で自動ロック
  const touch = () => { lastAct = Date.now(); };
  document.addEventListener("click", touch, true);
  document.addEventListener("keydown", touch, true);
  document.addEventListener("touchstart", touch, true);
  const lockTimer = setInterval(() => {
    if (unlocked && Date.now() - lastAct > LOCK_MS) { doLock(); ctx.render(); }
  }, 30000);

  // ---------- 一覧 ----------
  const cur = () => (DEMO ? DALL : ALL);
  function nameOf(id: string) {
    if (DEMO) return DNAMES[id] || "名前未入力";
    const p = PROF[id];
    return (p && p.display_name) || (ALL[id] && ALL[id].st.goal.name) || "名前未入力";
  }
  function rows(): Row[] {
    const td = today();
    const ids = new Set(Object.keys(cur()));
    if (!DEMO) Object.keys(PROF).forEach((id) => ids.add(id));
    return [...ids].map((id) => {
      const A = cur()[id] || { st: blank(td), u: 0 };
      return { id, st: A.st, u: A.u, name: nameOf(id), status: DEMO ? null : (PROF[id] ? PROF[id].status : null), t0: progOf(A.st, [td]), t4: progOf(A.st, allDates(A.st, td)) };
    });
  }

  function subTabs() {
    return '<div class="weeks" role="group" aria-label="管理画面の切り替え"><button data-a="sub" data-s="list" aria-pressed="' + (sub === "list") + '">' + MEMBER + 'の記録</button><button data-a="sub" data-s="manage" aria-pressed="' + (sub === "manage") + '">招待・' + MEMBER + '管理</button></div>';
  }

  function viewList() {
    const rs = rows();
    const todayN = rs.filter((r) => r.t0.d > 0).length, staleN = rs.filter((r) => isStale(r.u)).length;
    rs.sort((a, b) => sortBy === "old" ? a.u - b.u : sortBy === "low" ? (a.t4.r - b.t4.r) || (a.u - b.u) : b.u - a.u);
    let h = subTabs() + '<section>' + eye("C", "Coach view") + '<h2>管理画面</h2><p class="lead">' + MEMBER + 'の記録を一覧で確認できます。閲覧のみで、内容は変更できません。</p>' +
      (DEMO ? '<p class="msg demo" role="status">デモ表示中:見本の架空データです。実際の' + MEMBER + 'の記録ではありません。保存もされません。</p>' : "") +
      (adminErr ? '<p class="msg err" role="alert">' + esc(adminErr) + "</p>" : "") +
      '<div class="stats"><div class="stat"><b>' + rs.length + '</b><span>' + MEMBER + '</span></div><div class="stat"><b>' + todayN + '</b><span>今日行動した人</span></div><div class="stat"><b>' + staleN + "</b><span>7日以上更新なし</span></div></div>" +
      '<div class="weeks" role="group" aria-label="並べ替え"><button data-a="sort" data-s="new" aria-pressed="' + (sortBy === "new") + '">更新が新しい順</button><button data-a="sort" data-s="old" aria-pressed="' + (sortBy === "old") + '">更新が古い順</button><button data-a="sort" data-s="low" aria-pressed="' + (sortBy === "low") + '">実行率が低い順</button></div>';
    if (!rs.length) h += '<p class="empty">まだ登録した' + MEMBER + 'はいません。「招待・' + MEMBER + '管理」から招待リンクを発行して、' + MEMBER + 'に送ってください。</p>';
    rs.forEach((r) => {
      const st = isStale(r.u), dc = r.st.goal.decl || r.st.goal.wish || "";
      h += '<button class="pc' + (st ? " stale" : "") + '" data-a="open" data-id="' + esc(r.id) + '"><b>' + esc(r.name) + (r.status === "suspended" ? '<span class="tagline">利用停止中</span>' : "") + '</b><span class="d">' + esc(dc || "宣言はまだありません") + '</span><span class="m">今日 ' + r.t0.d + "/" + r.t0.t + " ・ 4週間の実行率 " + r.t4.r + "% ・ 最終更新 " + rel(r.u) + (st ? " ・ 7日以上更新なし" : "") + '</span><span class="bar"><i style="width:' + r.t4.r + '%"></i></span></button>';
    });
    return h + '<div class="row2"><button class="small" data-a="demo">' + (DEMO ? "デモ表示をやめる" : "デモデータ(10人)で試す") + "</button></div></section>" + secCard();
  }

  // ---------- 詳細 ----------
  const lc = (l: string, L: string[]) => { const n = (L || []).length; return '<p class="lab">' + l + "(" + n + "/5個" + (n >= 5 ? "・達成" : "") + ")</p>"; };
  const ul = (L: string[]) => (L && L.length ? "<ul>" + L.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" : '<p class="empty">(未入力)</p>');
  const rf = (l: string, v: string) => '<p class="lab">' + l + '</p><p class="ro">' + (v ? esc(v).replace(/\n/g, "<br>") : '<span class="empty">(未入力)</span>') + "</p>";

  function viewDetail(id: string) {
    const r = rows().find((x) => x.id === id)!;
    const st = r.st, g = st.goal, rd = st.road, ig = st.ign, ac = st.act, td = today();
    let h = '<div class="row2" style="margin:0 0 6px"><button class="small" data-a="back">← ' + MEMBER + '一覧にもどる</button><button class="small" data-a="acopy">まとめをコピー</button></div><p class="msg" role="status">' + (DEMO ? "デモ表示中:見本の架空データです。 " : "") + esc(msg) + "</p>" +
      "<section><h2>" + esc(r.name) + (r.status === "suspended" ? '<span class="tagline">利用停止中</span>' : "") + '</h2><p class="lead">最終更新 ' + rel(r.u) + " ・ 今日 " + r.t0.d + "/" + r.t0.t + " ・ 4週間の実行率 " + r.t4.r + "%(" + r.t4.d + "/" + r.t4.t + ')</p><div class="bar"><i style="width:' + r.t4.r + '%"></i></div></section>';
    h += "<section>" + eye("G", "Step 1 · Goal") + rf("お名前(本人が入力)", g.name) + rf("心から挑戦したい、実現したいこと", g.wish) + rf("いつまでに", g.deadline) + rf("実現したときの状態", g.scene) + rf("なぜ挑戦したいか", g.why) + rf("宣言文", g.decl) + rf("宣言日", g.date) + "</section>";
    h += "<section>" + eye("R", "Step 2 · Roadmap") + rf("期間", rd.period) + rf("結果目標", rd.result);
    rd.f.forEach((x, i) => { h += '<p class="lab">達成要因 ' + (i + 1) + '</p><p class="ro">' + (x.s ? esc(x.s) : '<span class="empty">(未入力)</span>') + "</p>" + ul((x.a || []).filter(Boolean)); });
    h += "</section>";
    h += "<section>" + eye("I", "Step 3 · Ignite") + lc("【嬉しい】", ig.happy) + ul(ig.happy) + lc("【楽しい】", ig.fun) + ul(ig.fun) + lc("【悔しい・腹が立つ】", ig.frus) + ul(ig.frus) + lc("【悲しい】", ig.sad) + ul(ig.sad) + '<p class="lab">【宣言】悔しさ・悲しさを行動に変える</p>' + ul(ig.vow) + "</section>";
    h += "<section>" + eye("T", "Step 4 · Take action") + rf("開始日", ac.start) + rf("月間目標", ac.month);
    for (let w = 0; w < 4; w++) {
      const ds = weekOf(st, w, td), wp = progOf(st, ds), wo = ac.weeks[w] || { t: "", g: "" };
      let body = "";
      ds.forEach((k) => {
        const L = daysOf(st)[k]; if (!Array.isArray(L) || !L.length) return;
        body += '<p style="margin:8px 0 2px"><b>' + lab(k) + "</b></p>" + L.map((x) => '<div class="task' + (x.d ? " done" : "") + '"><span aria-hidden="true">' + (x.d ? "✓" : "○") + '</span><div class="tx">' + esc(x.t) + "<small>" + esc([x.w, x.a].filter(Boolean).join(" / ")) + '</small></div><span class="empty">' + (x.d ? "完了" : "未") + "</span></div>").join("");
      });
      h += '<details class="day" data-k="adm-' + w + '"' + (open["adm-" + w] ? " open" : "") + ' style="margin-top:8px"><summary><span>第' + (w + 1) + "週 " + esc(wo.t || "") + '</span><span class="empty">' + wp.r + "%(" + wp.d + "/" + wp.t + ')</span></summary><div class="in">' + (wo.g ? '<p class="ro">' + esc(wo.g) + "</p>" : "") + (body || '<p class="empty">この週の行動はまだありません。</p>') + "</div></details>";
    }
    return h + "</section>" + histHtml(ac.hist, open);
  }

  // ---------- 招待・受講者管理 ----------
  function inviteState(i: Invite) {
    if (i.used_at) return "使用済み(" + fmtDate(i.used_at) + ")";
    if (Date.parse(i.expires_at) <= Date.now()) return "期限切れ";
    return "未使用・" + fmtDate(i.expires_at, true) + "まで有効";
  }
  function viewManage() {
    let h = subTabs() + (manageMsg ? '<p class="msg" role="status">' + esc(manageMsg) + "</p>" : "");
    h += '<section>' + eye("C", "Invite") + '<h2>' + MEMBER + 'を招待する</h2><p class="lead">招待リンクを発行して、' + SEND_BY + 'で' + MEMBER + ed("(ジュニアは保護者)", "") + 'に送ります。リンクは1人1回だけ使え、期限が過ぎると使えません。</p>' +
      '<label for="inv-memo">メモ(' + MEMBER + 'の名前など。コーチだけが見ます)</label><input id="inv-memo" maxlength="100" placeholder="' + ed("例:山田 太郎(中2)", "例:山田 太郎(営業部)") + '">' +
      '<label for="inv-days">有効期限</label><select id="inv-days"><option value="1">1日</option><option value="3">3日</option><option value="7" selected>7日</option><option value="14">14日</option><option value="30">30日</option></select>' +
      '<div class="row2"><button class="btn" data-a="inv-new">招待リンクを発行</button></div>';
    if (newInv) {
      h += '<div class="linkbox" role="status"><p class="lab" style="margin-top:0">招待リンク(' + esc(newInv.memo || "メモなし") + ')</p><input id="inv-url" readonly value="' + esc(newInv.url) + '" aria-label="招待リンク"><div class="row2"><button class="btn" data-a="inv-copy">リンクをコピー</button></div>' +
        '<p class="empty" style="margin:6px 0 0">' + esc(fmtDate(newInv.exp, true)) + "まで、1回だけ使えます。このリンクは、この画面を離れると二度と表示できません。</p></div>";
    }
    h += "</section>";

    h += "<section><h2>招待リンクの一覧</h2>";
    if (!invLoaded) h += '<p class="empty">読み込み中…</p>';
    else if (!INV.length) h += '<p class="empty">まだ招待リンクはありません。</p>';
    else h += '<ul class="plist">' + INV.map((i) => {
      const usable = !i.used_at && Date.parse(i.expires_at) > Date.now();
      return '<li><div><b>' + esc(i.memo || "メモなし") + '</b><span class="m">発行 ' + fmtDate(i.created_at) + " ・ " + inviteState(i) + "</span></div>" + (!i.used_at ? '<button class="small" data-a="inv-revoke" data-id="' + esc(i.id) + '">' + (usable ? "取り消す" : "削除") + "</button>" : "") + "</li>";
    }).join("") + "</ul>";
    h += "</section>";

    const ps = Object.values(PROF).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    h += '<section><h2>' + MEMBER + 'の管理</h2><p class="lead">利用停止中の' + MEMBER + 'は、ノートを開けなくなります(記録は残ります)。削除すると、ノートとアカウントが完全に消え、元に戻せません。</p>';
    if (!ps.length) h += '<p class="empty">まだ登録した' + MEMBER + 'はいません。</p>';
    else h += '<ul class="plist">' + ps.map((p) => {
      const nm = p.display_name || (ALL[p.id] && ALL[p.id].st.goal.name) || "名前未入力";
      const btns = confirmDel === p.id
        ? '<button class="small danger" data-a="stu-del2" data-id="' + esc(p.id) + '">本当に削除する(記録も消えます)</button><button class="small" data-a="stu-cancel">やめる</button>'
        : (p.status === "active"
          ? '<button class="small" data-a="stu-status" data-id="' + esc(p.id) + '" data-s="suspended">利用停止</button>'
          : '<button class="small" data-a="stu-status" data-id="' + esc(p.id) + '" data-s="active">再開する</button>') +
          '<button class="small" data-a="stu-del" data-id="' + esc(p.id) + '">削除</button>';
      return '<li><div><b>' + esc(nm) + (p.status === "suspended" ? '<span class="tagline">利用停止中</span>' : "") + '</b><span class="m">登録 ' + fmtDate(p.created_at) + " ・ 最終ログイン " + (p.last_login_at ? fmtDate(p.last_login_at, true) : "なし") + (p.is_minor ? " ・ 18歳未満(保護者同意あり)" : "") + '</span></div><div class="row2" style="margin:0">' + btns + "</div></li>";
    }).join("") + "</ul>";
    h += "</section>";
    return h + secCard();
  }

  // ---------- 画面ロック ----------
  function viewLock() {
    const h = '<section>' + eye("C", "Coach view") + "<h2>管理画面</h2>";
    if (passState === "init") return h + '<p class="empty">読み込み中…</p></section>';
    if (passState === "error") return h + '<p class="msg err" role="alert">パスコードの設定を読み込めませんでした。安全のため、管理画面は開けません。ページを開き直してください。</p></section>';
    if (!PASS) return h + '<p class="lead">最初に、管理画面を開くためのパスコードを決めてください(6文字以上)。</p>' +
      '<label for="pw1">パスコード</label><input id="pw1" type="password" data-pw="1" autocomplete="new-password">' +
      '<label for="pw2">もう一度入力</label><input id="pw2" type="password" data-pw="2" autocomplete="new-password">' +
      '<div class="row2"><button class="btn" data-a="pwset">設定して開く</button></div><p class="msg" role="status">' + esc(pwNote) + "</p></section>";
    return h + '<p class="lead">パスコードを入力すると、' + MEMBER + 'の記録を見られます。</p>' +
      '<label for="pw1">パスコード</label><input id="pw1" type="password" data-pw="1" autocomplete="current-password">' +
      '<div class="row2"><button class="btn" data-a="pwok">開く</button></div><p class="msg" role="status">' + esc(pwNote) + "</p></section>";
  }
  function secCard() {
    return '<section><h2>セキュリティ</h2><p class="lead">操作がないまま10分たつと、自動でロックされます。</p><div class="row2"><button class="small" data-a="lock">今すぐロックする</button><button class="small" data-a="logout">ログアウト</button></div>' +
      '<details data-k="pwchg"' + (open.pwchg ? " open" : "") + ' class="plan"><summary>パスコードを変更する</summary>' +
      '<label for="pw1">新しいパスコード(6文字以上)</label><input id="pw1" type="password" data-pw="1" autocomplete="new-password">' +
      '<label for="pw2">もう一度入力</label><input id="pw2" type="password" data-pw="2" autocomplete="new-password">' +
      '<div class="row2"><button class="btn" data-a="pwchg">変更する</button></div></details><p class="msg" role="status">' + esc(pwNote) + "</p></section>";
  }

  async function doPw(kind: "pwset" | "pwok" | "pwchg") {
    if (pwBusy) return;
    const i1 = document.querySelector<HTMLInputElement>('[data-pw="1"]'), i2 = document.querySelector<HTMLInputElement>('[data-pw="2"]');
    const p1 = i1 ? i1.value : "", p2 = i2 ? i2.value : "";
    pwBusy = true; pwNote = "";
    try {
      if (!(window.crypto && crypto.subtle)) throw new Error("nocrypto");
      if (kind === "pwok") {
        if (Date.now() < lockUntil) pwNote = "間違いが続いたため、30秒ほど待ってからもう一度入力してください。";
        else if (await checkPass(p1, PASS!)) { pwNote = ""; onUnlock(); }
        else {
          tries++; pwNote = "パスコードが違います。";
          if (tries >= 5) { lockUntil = Date.now() + 30000; tries = 0; pwNote = "5回間違えました。30秒ほど待ってからもう一度入力してください。"; }
        }
      } else {
        if (p1.length < 6) pwNote = "パスコードは6文字以上で入力してください。";
        else if (p1 !== p2) pwNote = "2回の入力が一致しません。";
        else {
          const cfg = await makePass(p1);
          await lim(api.setPasscode(cfg), 10000);
          PASS = cfg;
          pwNote = kind === "pwchg" ? "パスコードを変更しました。" : "";
          if (kind === "pwchg") open.pwchg = false;
          if (!unlocked) onUnlock();
        }
      }
    } catch {
      pwNote = "処理に失敗しました。通信を確認して、もう一度お試しください。";
    }
    pwBusy = false;
    ctx.render();
  }

  async function act(fn: () => Promise<unknown>, okMsg: string, failMsg: string) {
    try { await lim(fn(), 15000); manageMsg = okMsg; }
    catch { manageMsg = failMsg; }
    confirmDel = null;
    // 管理操作のあとは、プロフィールと招待だけを読み直す(ノート本文は読み直さない)
    await Promise.all([loadProfiles(), loadInvites()]);
    ctx.render();
  }

  const head = (): Head => ({ privacy: ADMIN_LINE, logout: true });

  return {
    head,
    render() {
      if (!unlocked) return viewLock();
      if (sub === "manage" && !DEMO) return viewManage();
      if (sel && (cur()[sel] || (!DEMO && PROF[sel]))) {
        if (report !== null) { const r = rows().find((x) => x.id === sel)!; return reportHtml(r.name, r.st, today(), report); }
        return viewDetail(sel);
      }
      sel = null;
      return viewList();
    },
    keydown(e) {
      const t = e.target as HTMLInputElement;
      if (e.key === "Enter" && t.dataset && t.dataset.pw && !e.isComposing) {
        e.preventDefault();
        const pn2 = document.querySelector<HTMLInputElement>('[data-pw="2"]');
        if (t.dataset.pw === "1" && pn2) pn2.focus();
        else {
          const pb = document.querySelector<HTMLElement>('[data-a="pwok"],[data-a="pwset"],[data-a="pwchg"]');
          if (pb) pb.click();
        }
      }
    },
    toggle(d) { if (d.dataset.k) open[d.dataset.k] = d.open; },
    change(e) { const c = e.target as HTMLSelectElement; if (c.id === "rp-sel" && report !== null) { report = c.value; ctx.render(); } },
    click(b) {
      const a = b.dataset.a;
      if (!a) return;
      if (a === "pwset" || a === "pwok" || a === "pwchg") { doPw(a); return true; }
      if (a === "logout") { ctx.logout(); return true; }
      if (!unlocked) return;
      if (a === "lock") { doLock(); ctx.render(); scrollTo(0, 0); }
      else if (a === "sub") { sub = b.dataset.s as typeof sub; sel = null; report = null; msg = ""; manageMsg = ""; confirmDel = null; if (sub === "manage") { DEMO = false; loadInvites(); } ctx.render(); scrollTo(0, 0); }
      else if (a === "report") { const r = sel ? rows().find((x) => x.id === sel) : null; report = r ? defaultPeriod(r.st) : null; ctx.render(); scrollTo(0, 0); }
      else if (a === "report-back") { report = null; ctx.render(); scrollTo(0, 0); }
      else if (a === "open") { sel = b.dataset.id!; report = null; msg = ""; ctx.render(); scrollTo(0, 0); }
      else if (a === "back") { sel = null; report = null; msg = ""; ctx.render(); }
      else if (a === "sort") { sortBy = b.dataset.s as typeof sortBy; ctx.render(); }
      else if (a === "acopy") {
        if (sel) { const r = rows().find((x) => x.id === sel); if (r) { msg = copyText(summaryOf(r.st, r.name)) ? "コピーしました。" : "コピーできませんでした。"; ctx.render(); } }
      }
      else if (a === "demo") { DEMO = !DEMO; if (DEMO) { const dm = makeDemo(); DALL = dm.all; DNAMES = dm.nm; } sel = null; msg = ""; ctx.render(); scrollTo(0, 0); }
      else if (a === "inv-new") {
        const memo = (document.getElementById("inv-memo") as HTMLInputElement).value.trim().slice(0, 100);
        const days = +(document.getElementById("inv-days") as HTMLSelectElement).value || 7;
        b.setAttribute("disabled", "");
        lim(api.createInvite(memo, days), 15000).then((r) => {
          newInv = { url: inviteUrl(r.token), exp: r.expires_at, memo };
          manageMsg = "招待リンクを発行しました。";
          loadInvites();
          ctx.render();
          const u = document.getElementById("inv-url") as HTMLInputElement | null; if (u) { u.focus(); u.select(); }
        }).catch(() => { manageMsg = "招待リンクを発行できませんでした。通信を確認して、もう一度お試しください。"; ctx.render(); });
      }
      else if (a === "inv-copy") { if (newInv) { manageMsg = copyText(newInv.url) ? "リンクをコピーしました。" + SEND_BY + "に貼り付けて送れます。" : "コピーできませんでした。リンクを長押ししてコピーしてください。"; ctx.render(); } }
      else if (a === "inv-revoke") act(() => api.revokeInvite(b.dataset.id!), "招待リンクを取り消しました。", "取り消せませんでした。");
      else if (a === "stu-status") {
        const s = b.dataset.s as Profile["status"];
        act(() => api.setStatus(b.dataset.id!, s), s === "suspended" ? "利用を停止しました。" : "利用を再開しました。", "変更できませんでした。");
      }
      else if (a === "stu-del") { confirmDel = b.dataset.id!; ctx.render(); }
      else if (a === "stu-cancel") { confirmDel = null; ctx.render(); }
      else if (a === "stu-del2") { b.setAttribute("disabled", ""); const did = b.dataset.id!; act(() => api.deleteStudent(did).then(() => { delete ALL[did]; }), MEMBER + "を削除しました。", "削除できませんでした。"); }
      else return;
      return true;
    },
    dispose() {
      disposed = true;
      doLock();
      clearInterval(lockTimer);
      document.removeEventListener("click", touch, true);
      document.removeEventListener("keydown", touch, true);
      document.removeEventListener("touchstart", touch, true);
    },
  };
}
