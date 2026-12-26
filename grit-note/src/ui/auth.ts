/** ログイン・招待リンクからの登録・パスワード再設定・2段階認証・各種案内の画面 */
import { BIZ, MEMBER, ed } from "../lib/edition";
import { ApiError, type InviteState, type MfaEnroll } from "../lib/api";
import { esc } from "../lib/esc";
import { type Ctx, type Head, type Screen, eye, lim } from "./common";
import { clearAllCaches as clearDemoCaches } from "../lib/cache";

const val = (f: HTMLFormElement, n: string) => ((f.elements.namedItem(n) as HTMLInputElement | null)?.value || "").trim();
const raw = (f: HTMLFormElement, n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value || "";
const checked = (f: HTMLFormElement, n: string) => !!(f.elements.namedItem(n) as HTMLInputElement | null)?.checked;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const noHead = (): Head => ({});

function errText(e: unknown, fallback: string) {
  const c = e instanceof ApiError ? e.code : "";
  if (c === "RATE_LIMIT") return "試行回数が多すぎます。しばらく待ってから、もう一度お試しください。";
  if (c === "WEAK_PASSWORD") return "パスワードが弱すぎます。もっと長く、推測されにくいものにしてください。";
  if (c === "SAME_PASSWORD") return "今までと違うパスワードを入力してください。";
  if (e instanceof Error && e.message === "TIMEOUT") return "通信に時間がかかっています。通信を確認して、もう一度お試しください。";
  return fallback;
}

function brand(sub: string) {
  return '<section>' + eye("G", "GRIT 4 Steps") + "<h2>" + esc(sub) + "</h2>";
}

// ---------- ログイン ----------
let loginFails = 0, loginLockUntil = 0;

export function loginScreen(ctx: Ctx, notice = ""): Screen {
  let note = notice, busy = false, forgot = false, sent = false;
  return {
    head: noHead,
    render() {
      if (forgot) {
        return brand("パスワードの再設定") +
          (sent
            ? '<p class="note">入力したメールアドレスが登録されていれば、再設定用のメールを送りました。メールのリンクを開いて、新しいパスワードを決めてください。</p><div class="row2"><button class="small" data-a="back">ログイン画面にもどる</button></div></section>'
            : '<p class="lead">登録したメールアドレスを入力してください。再設定用のリンクをメールで送ります。</p><form data-form="forgot" novalidate><label for="fe">メールアドレス</label><input id="fe" name="email" type="email" autocomplete="email" inputmode="email" required>' +
              '<div class="row2"><button class="btn" type="submit"' + (busy ? " disabled" : "") + '>再設定メールを送る</button><button class="small" type="button" data-a="back">もどる</button></div></form><p class="msg" role="status">' + esc(note) + "</p></section>");
      }
      return brand("ログイン") +
        '<p class="lead">' + MEMBER + 'もコーチも、メールアドレスとパスワードでログインします。</p>' +
        '<form data-form="login" novalidate><label for="le">メールアドレス</label><input id="le" name="email" type="email" autocomplete="username" inputmode="email" required>' +
        '<label for="lp">パスワード</label><input id="lp" name="password" type="password" autocomplete="current-password" required>' +
        '<div class="row2"><button class="btn" type="submit"' + (busy ? " disabled" : "") + ">" + (busy ? "ログイン中…" : "ログイン") + "</button></div></form>" +
        '<p class="msg" role="status">' + esc(note) + "</p>" +
        '<div class="row2"><button class="small" data-a="forgot">パスワードを忘れた方</button></div>' +
        '<p class="empty" style="margin-top:12px">アカウントは、コーチから届く招待リンクで作成します。招待リンクがない場合は、コーチに連絡してください。</p></section>' +
        (import.meta.env.VITE_PREVIEW === "1"
          ? '<section class="demo-box"><h2>見本の画面です</h2><p class="lead">実際のサーバーにはつながっていません。入力した内容は、このブラウザの中にだけ保存されます。下のボタンから試せます。</p>' +
            '<div class="row2"><button class="btn" data-a="demo-join">' + MEMBER + 'として登録してみる</button><button class="small" data-a="demo-student">見本の' + MEMBER + 'でログイン</button><button class="small" data-a="demo-coach">コーチでログイン</button></div>' +
            '<p class="empty" style="margin:8px 0 0">コーチの2段階認証のコードは 000000 です。</p>' +
            '<p class="empty" style="margin:4px 0 0">見本の' + MEMBER + 'は、4週間が終わったところです。「T 行動」から「次の4週間を始める」と「これまでの記録」を試せます。</p>' +
            '<div class="row2"><button class="small" data-a="demo-reset">見本データを最初に戻す</button></div></section>'
          : "") +
        '<p class="empty foot"><a href="./privacy.html">プライバシーポリシー</a> ・ <a href="./terms.html">利用規約</a></p>';
    },
    click(b) {
      if (b.dataset.a === "forgot") { forgot = true; sent = false; note = ""; ctx.render(); return true; }
      if (b.dataset.a === "back") { forgot = false; note = ""; ctx.render(); return true; }
      if (b.dataset.a === "demo-join") { location.hash = "#/join/mockinvite0000000000000000000000000000000000"; return true; }
      if (b.dataset.a === "demo-reset") {
        import("../lib/mock-backend").then((m) => { m.resetMock(); clearDemoCaches(); note = "見本データを最初の状態に戻しました。"; ctx.render(); });
        return true;
      }
      if (b.dataset.a === "demo-student" || b.dataset.a === "demo-coach") {
        const coach = b.dataset.a === "demo-coach";
        (document.getElementById("le") as HTMLInputElement).value = coach ? "coach@example.com" : "student@example.com";
        (document.getElementById("lp") as HTMLInputElement).value = coach ? "coach1234" : "student123";
        document.querySelector<HTMLFormElement>('form[data-form="login"]')?.requestSubmit();
        return true;
      }
    },
    async submit(f) {
      if (busy) return;
      if (f.dataset.form === "forgot") {
        const email = val(f, "email");
        if (!EMAIL.test(email)) { note = "メールアドレスを正しく入力してください。"; ctx.render(); return; }
        busy = true; ctx.render();
        try { await lim(ctx.api.requestPasswordReset(email), 15000); sent = true; note = ""; }
        catch (e) { note = errText(e, "送信できませんでした。通信を確認して、もう一度お試しください。"); }
        busy = false; ctx.render();
        return;
      }
      const email = val(f, "email"), pw = raw(f, "password");
      if (Date.now() < loginLockUntil) { note = "間違いが続いたため、30秒ほど待ってからもう一度お試しください。"; ctx.render(); return; }
      if (!EMAIL.test(email) || !pw) { note = "メールアドレスとパスワードを入力してください。"; ctx.render(); return; }
      busy = true; note = ""; ctx.render();
      try {
        await lim(ctx.api.signIn(email, pw), 15000);
        loginFails = 0;
        busy = false;
        await ctx.route();
        return;
      } catch (e) {
        const c = e instanceof ApiError ? e.code : "";
        if (c === "EMAIL_NOT_CONFIRMED") note = "メールアドレスの確認が済んでいません。登録時に届いたメールのリンクを開いてください。";
        else if (c === "LOGIN_FAILED") {
          loginFails++;
          note = "メールアドレスまたはパスワードが違います。";
          if (loginFails >= 5) { loginFails = 0; loginLockUntil = Date.now() + 30000; note = "5回間違えました。30秒ほど待ってからもう一度お試しください。"; }
        } else note = errText(e, "ログインできませんでした。通信を確認して、もう一度お試しください。");
      }
      busy = false; ctx.render();
      const pi = document.getElementById("lp") as HTMLInputElement | null;
      const ei = document.getElementById("le") as HTMLInputElement | null;
      if (ei) ei.value = email;
      if (pi) pi.focus();
    },
  };
}

// ---------- 招待リンクからの登録 ----------
export function joinScreen(ctx: Ctx, token: string): Screen {
  let state: InviteState | "loading" | "error" = "loading";
  let note = "", busy = false, minor: boolean | null = BIZ ? false : null, done: "confirm" | null = null;
  const form: Record<string, string> = {};

  (async () => {
    try { state = await lim(ctx.api.inviteStatus(token), 10000); }
    catch { state = "error"; }
    ctx.render();
  })();

  function keep() {
    const f = document.querySelector<HTMLFormElement>('form[data-form="join"]');
    if (!f) return;
    ["name", "email", "gname", "gcontact"].forEach((n) => { form[n] = raw(f, n); });
  }

  return {
    head: noHead,
    render() {
      if (ctx.session) {
        return brand("招待リンクで登録") + '<p class="lead">いまは別のアカウント(' + esc(ctx.session.email) + ")でログインしています。新しく登録するには、先にログアウトしてください。</p>" +
          '<div class="row2"><button class="btn" data-a="logout-join">ログアウトして登録する</button><button class="small" data-a="cancel">登録しないでもどる</button></div></section>';
      }
      if (done === "confirm") {
        return brand("確認メールを送りました") + '<p class="note">登録したメールアドレスに、確認のメールを送りました。メールのリンクを開くと、ログインできるようになります。</p><div class="row2"><button class="small" data-a="cancel">ログイン画面へ</button></div></section>';
      }
      if (state === "loading") return brand("招待リンクで登録") + '<p class="empty">招待リンクを確認しています…</p></section>';
      if (state === "error") return brand("招待リンクで登録") + '<p class="msg err" role="alert">招待リンクを確認できませんでした。通信を確認して、ページを開き直してください。</p></section>';
      if (state !== "ok") {
        const why = state === "used" ? "この招待リンクは、すでに使われています。" : state === "expired" ? "この招待リンクは、有効期限が切れています。" : "この招待リンクは正しくありません。";
        return brand("招待リンクで登録") + '<p class="msg err" role="alert">' + why + "</p><p class=\"lead\">コーチに、新しい招待リンクを発行してもらってください。すでに登録済みの方は、ログインしてください。</p><div class=\"row2\"><button class=\"small\" data-a=\"cancel\">ログイン画面へ</button></div></section>";
      }
      const v = (n: string) => esc(form[n] || "");
      return brand(ed("GRIT4ステップに登録", "アカウントの登録")) +
        '<p class="lead">コーチからの招待で、あなたのノートを作ります。</p>' +
        '<div class="consent"><b>はじめに、読んでください</b><ul>' +
        "<li>あなたが書いた目標・気持ち・毎日の行動の記録は、<b>あなたとコーチだけ</b>が見ます。</li>" +
        "<li>ほかの" + MEMBER + "には、あなたの名前も記録も<b>見えません</b>。</li>" +
        "<li>コーチは記録を読みますが、書き換えることはありません。</li>" +
        ed("", "<li>会社の機密情報や、お客様・同僚の個人名は<b>書かないでください</b>。「A社」「上司」のように書きましょう。</li>") +
        "<li>やめたくなったら、いつでも退会して、記録を完全に消せます。</li>" +
        '</ul><p class="empty" style="margin:4px 0 0">くわしくは <a href="./privacy.html" target="_blank" rel="noopener">プライバシーポリシー</a> と <a href="./terms.html" target="_blank" rel="noopener">利用規約</a> を読んでください。</p></div>' +
        '<form data-form="join" novalidate>' +
        '<label for="jn">お名前(コーチに表示されます)</label><input id="jn" name="name" maxlength="50" autocomplete="name" placeholder="例:山田 太郎" value="' + v("name") + '">' +
        '<label for="je">メールアドレス' + ed("(ジュニアは保護者のメールアドレスでも可)", "") + '</label><input id="je" name="email" type="email" autocomplete="email" inputmode="email" value="' + v("email") + '">' +
        '<label for="jp">パスワード(8文字以上)</label><input id="jp" name="password" type="password" autocomplete="new-password" minlength="8">' +
        '<label for="jp2">パスワード(もう一度)</label><input id="jp2" name="password2" type="password" autocomplete="new-password" minlength="8">' +
        (BIZ ? "" : '<fieldset><legend class="lab">年齢</legend>' +
        '<label class="chk"><input type="radio" name="age" value="adult" data-a="age"' + (minor === false ? " checked" : "") + '><span>18歳以上</span></label>' +
        '<label class="chk"><input type="radio" name="age" value="minor" data-a="age"' + (minor === true ? " checked" : "") + "><span>18歳未満</span></label></fieldset>" +
        '<div class="guard"' + (minor ? "" : " hidden") + '><p class="lab" style="margin-top:0">保護者の方へ</p><p class="empty" style="margin:0 0 4px">18歳未満の方は、保護者の同意が必要です。保護者の方が入力してください。</p>' +
          '<label for="jg">保護者の氏名</label><input id="jg" name="gname" maxlength="50" value="' + v("gname") + '">' +
          '<label for="jgc">保護者の連絡先(電話番号またはメールアドレス)</label><input id="jgc" name="gcontact" maxlength="100" value="' + v("gcontact") + '">' +
          '<label class="chk"><input type="checkbox" name="gconsent"><span>保護者として、上の説明を読み、子どもがGRIT4ステップを使うことに同意します。</span></label></div>') +
        '<label class="chk"><input type="checkbox" name="consent"><span>' + ed("", "私は18歳以上です。") + '上の説明を読み、コーチが自分の記録を見ることに同意します。</span></label>' +
        '<div class="row2"><button class="btn" type="submit"' + (busy ? " disabled" : "") + ">" + (busy ? "登録中…" : "同意して登録する") + "</button></div></form>" +
        '<p class="msg err" id="join-msg" role="alert">' + esc(note) + "</p></section>";
    },
    change(e) {
      // 入力中のパスワードなどを消さないよう、フォームは描き直さずに保護者欄の表示だけを切り替える
      const t = e.target as HTMLInputElement;
      if (t.name === "age") {
        minor = t.value === "minor";
        const g = document.querySelector<HTMLElement>(".guard");
        if (g) g.hidden = !minor;
      }
    },
    click(b) {
      if (b.dataset.a === "cancel") { history.replaceState(null, "", location.pathname); ctx.route(); return true; }
      if (b.dataset.a === "logout-join") { ctx.logout().then(() => { location.hash = "#/join/" + token; ctx.route(); }); return true; }
    },
    async submit(f) {
      if (busy) return;
      keep();
      const name = val(f, "name"), email = val(f, "email"), pw = raw(f, "password"), pw2 = raw(f, "password2");
      note = "";
      if (!name) note = "お名前を入力してください。";
      else if (!EMAIL.test(email)) note = "メールアドレスを正しく入力してください。";
      else if (pw.length < 8) note = "パスワードは8文字以上にしてください。";
      else if (pw !== pw2) note = "2回入力したパスワードが一致しません。";
      else if (minor === null) note = "年齢(18歳以上/18歳未満)を選んでください。";
      else if (minor && (!val(f, "gname") || !val(f, "gcontact"))) note = "保護者の氏名と連絡先を入力してください。";
      else if (minor && !checked(f, "gconsent")) note = "保護者の同意にチェックを入れてください。";
      else if (!checked(f, "consent")) note = "説明を読んで、同意にチェックを入れてください。同意しないと登録できません。";
      const say = (t: string) => { const m = document.getElementById("join-msg"); if (m) m.textContent = t; };
      const btn = f.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (note) { say(note); return; }
      busy = true; say(""); if (btn) { btn.disabled = true; btn.textContent = "登録中…"; }
      try {
        const needConfirm = await lim(ctx.api.signUp({
          token, email, password: pw, displayName: name, consent: true, isMinor: !!minor,
          guardianName: val(f, "gname"), guardianContact: val(f, "gcontact"), guardianConsent: checked(f, "gconsent"),
        }), 20000);
        busy = false;
        if (needConfirm) { done = "confirm"; ctx.render(); return; }
        history.replaceState(null, "", location.pathname);
        await ctx.route();
      } catch (e) {
        busy = false;
        // 招待が使えなくなっていないか確認し直す
        try { state = await ctx.api.inviteStatus(token); } catch { /* そのまま */ }
        note = errText(e, "登録できませんでした。すでに登録済みのメールアドレスでないか確認して、もう一度お試しください。");
        if (state !== "ok") { ctx.render(); return; }
        if (btn) { btn.disabled = false; btn.textContent = "同意して登録する"; }
        say(note);
      }
    },
  };
}

// ---------- パスワードの再設定(メールのリンクから) ----------
export function resetScreen(ctx: Ctx, bad = false): Screen {
  let note = "", busy = false;
  return {
    head: noHead,
    render() {
      if (bad || !ctx.session) return brand("パスワードの再設定") + '<p class="msg err" role="alert">再設定用のリンクが正しくないか、期限が切れています。もう一度、再設定メールを送ってください。</p><div class="row2"><button class="small" data-a="done">ログイン画面へ</button></div></section>';
      return brand("新しいパスワード") + '<form data-form="reset" novalidate><label for="rp">新しいパスワード(8文字以上)</label><input id="rp" name="p1" type="password" autocomplete="new-password">' +
        '<label for="rp2">もう一度入力</label><input id="rp2" name="p2" type="password" autocomplete="new-password">' +
        '<div class="row2"><button class="btn" type="submit"' + (busy ? " disabled" : "") + '>変更する</button></div></form><p class="msg err" role="alert">' + esc(note) + "</p></section>";
    },
    click(b) { if (b.dataset.a === "done") { history.replaceState(null, "", location.pathname); ctx.route(); return true; } },
    async submit(f) {
      const p1 = raw(f, "p1"), p2 = raw(f, "p2");
      if (p1.length < 8) note = "パスワードは8文字以上にしてください。";
      else if (p1 !== p2) note = "2回の入力が一致しません。";
      else {
        busy = true; note = ""; ctx.render();
        try {
          await lim(ctx.api.updatePassword(p1), 15000);
          busy = false;
          history.replaceState(null, "", location.pathname);
          await ctx.route();
          return;
        } catch (e) { note = errText(e, "変更できませんでした。もう一度お試しください。"); }
        busy = false;
      }
      ctx.render();
    },
  };
}

// ---------- コーチの2段階認証 ----------
export function mfaScreen(ctx: Ctx, factorId: string | null): Screen {
  let enroll: MfaEnroll | null = null, note = "", busy = false, loadErr = false;
  if (!factorId) {
    (async () => {
      try { enroll = await lim(ctx.api.mfaEnroll(), 15000); } catch { loadErr = true; }
      ctx.render();
    })();
  }
  return {
    head: () => ({ logout: true }),
    render() {
      let h = brand("2段階認証");
      if (!factorId) {
        if (loadErr) return h + '<p class="msg err" role="alert">2段階認証の準備ができませんでした。ページを開き直してください。</p></section>';
        if (!enroll) return h + '<p class="empty">準備しています…</p></section>';
        h += '<p class="lead">コーチのアカウントは、2段階認証が必要です。スマホの認証アプリ(Google Authenticator、Microsoft Authenticator など)で、下のQRコードを読み取ってください。</p>' +
          '<div class="qr"><img src="' + esc(enroll.qr) + '" alt="2段階認証の設定用QRコード" width="180" height="180"></div>' +
          '<p class="empty">読み取れない場合は、このキーを手で入力してください:<br><code>' + esc(enroll.secret) + "</code></p>";
      } else {
        h += '<p class="lead">認証アプリに表示されている6桁のコードを入力してください。</p>';
      }
      return h + '<form data-form="mfa" novalidate>' + (ctx.api.kind === "mock" ? '<p class="note">見本では、コード 000000 で進めます。</p>' : "") + '<label for="mc">6桁のコード</label><input id="mc" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*">' +
        '<div class="row2"><button class="btn" type="submit"' + (busy ? " disabled" : "") + ">確認する</button></div></form><p class=\"msg err\" role=\"alert\">" + esc(note) + "</p></section>";
    },
    after() { const c = document.getElementById("mc") as HTMLInputElement | null; if (c && !note) c.focus(); },
    async submit(f) {
      if (busy) return;
      const code = val(f, "code").replace(/\s/g, "");
      if (!/^\d{6}$/.test(code)) { note = "6桁の数字を入力してください。"; ctx.render(); return; }
      const fid = factorId || (enroll && enroll.factorId);
      if (!fid) return;
      busy = true; note = ""; ctx.render();
      try { await lim(ctx.api.mfaVerify(fid, code), 15000); busy = false; await ctx.route(); return; }
      catch (e) { note = errText(e, "コードが違います。もう一度入力してください。"); }
      busy = false; ctx.render();
    },
  };
}

// ---------- 案内 ----------
export function infoScreen(ctx: Ctx, title: string, body: string, opts: { logout?: boolean; retry?: boolean } = {}): Screen {
  return {
    head: () => ({ logout: !!opts.logout }),
    render() {
      return brand(title) + '<p class="lead">' + esc(body) + '</p><div class="row2">' +
        (opts.retry ? '<button class="btn" data-a="retry">もう一度読み込む</button>' : "") +
        (opts.logout ? '<button class="small" data-a="logout">ログアウト</button>' : "") + "</div></section>";
    },
    click(b) {
      if (b.dataset.a === "retry") { ctx.route(); return true; }
      if (b.dataset.a === "logout") { ctx.logout(); return true; }
    },
  };
}
