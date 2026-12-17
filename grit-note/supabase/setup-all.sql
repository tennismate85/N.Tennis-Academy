-- =============================================================
-- GRITノート:Supabase の SQL Editor に、このファイルの中身を全部貼り付けて1回だけ実行する。
-- (supabase/migrations/ の3つのファイルを順番につなげたもの。中身は同じ)
-- =============================================================

-- ----- supabase/migrations/20261217000000_init.sql -----
-- =====================================================================
-- GRITノート 初期スキーマ
--   受講者は「自分の行のみ読み書き」、コーチは「全員の行を読むのみ」を
--   Row Level Security で強制する。画面側の制御には頼らない。
-- =====================================================================

-- ---------- テーブル ----------

create table public.profiles (
  id                  uuid primary key references auth.users(id) on delete cascade,
  role                text not null check (role in ('student','coach')),
  display_name        text not null default '' check (char_length(display_name) <= 100),
  status              text not null default 'active' check (status in ('active','suspended')),
  created_at          timestamptz not null default now(),
  last_login_at       timestamptz,
  consent_at          timestamptz,
  is_minor            boolean not null default false,
  guardian_name       text check (char_length(guardian_name) <= 100),
  guardian_contact    text check (char_length(guardian_contact) <= 200),
  guardian_consent_at timestamptz
);

create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  token_hash  text not null unique,
  created_by  uuid references auth.users(id) on delete set null,
  memo        text not null default '' check (char_length(memo) <= 100),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_by     uuid references auth.users(id) on delete set null,
  used_at     timestamptz
);

create table public.notes (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  constraint notes_is_object check (jsonb_typeof(data) = 'object'),
  constraint notes_max_size  check (octet_length(data::text) <= 262144)  -- 256KB
);

create table public.coach_settings (
  user_id        uuid primary key references public.profiles(id) on delete cascade,
  passcode_hash  text not null check (char_length(passcode_hash) between 20 and 200),
  salt           text not null check (char_length(salt) between 8 and 200),
  iterations     int  not null check (iterations >= 100000),
  updated_at     timestamptz not null default now()
);

-- ---------- 判定用の関数(RLS の再帰を避けるため security definer) ----------

create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'          -- 2段階認証を通ったセッションのみ
     and exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'coach' and p.status = 'active');
$$;

create or replace function public.is_active_student() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'student' and p.status = 'active');
$$;

-- ---------- updated_at はサーバー時刻 ----------

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger notes_touch before insert or update on public.notes
  for each row execute function public.touch_updated_at();
create trigger coach_settings_touch before insert or update on public.coach_settings
  for each row execute function public.touch_updated_at();

-- ---------- Row Level Security ----------

alter table public.profiles       enable row level security;
alter table public.invites        enable row level security;
alter table public.notes          enable row level security;
alter table public.coach_settings enable row level security;

alter table public.profiles       force row level security;
alter table public.invites        force row level security;
alter table public.notes          force row level security;
alter table public.coach_settings force row level security;

-- profiles: 本人は自分の行だけ、コーチは全員を読む。書き込みは RPC 経由のみ。
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_coach());

-- notes: 受講者は自分の行のみ読み書き。コーチは読むのみ。削除は RPC 経由のみ。
create policy notes_select on public.notes for select to authenticated
  using ((user_id = auth.uid() and public.is_active_student()) or public.is_coach());
create policy notes_insert on public.notes for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_student());
create policy notes_update on public.notes for update to authenticated
  using (user_id = auth.uid() and public.is_active_student())
  with check (user_id = auth.uid() and public.is_active_student());

-- invites: コーチだけが見られる。未使用のものだけ取り消せる。作成は RPC 経由。
create policy invites_select on public.invites for select to authenticated
  using (public.is_coach());
create policy invites_delete on public.invites for delete to authenticated
  using (public.is_coach() and used_at is null);

-- coach_settings: コーチ本人の行のみ。
create policy coach_settings_select on public.coach_settings for select to authenticated
  using (user_id = auth.uid() and public.is_coach());
create policy coach_settings_insert on public.coach_settings for insert to authenticated
  with check (user_id = auth.uid() and public.is_coach());
create policy coach_settings_update on public.coach_settings for update to authenticated
  using (user_id = auth.uid() and public.is_coach())
  with check (user_id = auth.uid() and public.is_coach());

-- ---------- テーブル権限(最小限) ----------

revoke all on public.profiles, public.invites, public.notes, public.coach_settings from anon, authenticated;
grant select                 on public.profiles       to authenticated;
grant select, delete         on public.invites        to authenticated;
grant select, insert, update on public.notes          to authenticated;
grant select, insert, update on public.coach_settings to authenticated;

-- ---------- 新規ユーザー作成時:招待トークンと同意を検証 ----------
-- 招待のない登録は auth.users への挿入ごと失敗させる(公開の登録を事実上無効化)。
-- コーチは service_role でのみ作成できる app_metadata.role = 'coach' で判定する。

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  tok   text  := m ->> 'invite_token';
  inv   public.invites%rowtype;
  minor boolean;
begin
  if coalesce(new.raw_app_meta_data ->> 'role', '') = 'coach' then
    insert into public.profiles (id, role, display_name, consent_at)
    values (new.id, 'coach', left(coalesce(m ->> 'display_name', ''), 100), now());
    return new;
  end if;

  if tok is null or tok = '' then
    raise exception 'INVITE_REQUIRED';
  end if;

  select * into inv from public.invites
   where token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex')
   for update;
  if not found              then raise exception 'INVITE_INVALID'; end if;
  if inv.used_at is not null then raise exception 'INVITE_USED';    end if;
  if inv.expires_at <= now() then raise exception 'INVITE_EXPIRED'; end if;

  if coalesce(m ->> 'consent', '') <> 'true' then
    raise exception 'CONSENT_REQUIRED';
  end if;

  minor := coalesce(m ->> 'is_minor', 'true') <> 'false';   -- 不明なときは未成年として扱う
  if minor and (
       coalesce(btrim(m ->> 'guardian_name'), '') = ''
    or coalesce(btrim(m ->> 'guardian_contact'), '') = ''
    or coalesce(m ->> 'guardian_consent', '') <> 'true') then
    raise exception 'GUARDIAN_CONSENT_REQUIRED';
  end if;

  update public.invites set used_by = new.id, used_at = now() where id = inv.id;

  insert into public.profiles (id, role, display_name, consent_at, is_minor,
                               guardian_name, guardian_contact, guardian_consent_at)
  values (new.id, 'student', left(btrim(coalesce(m ->> 'display_name', '')), 100), now(), minor,
          case when minor then left(btrim(m ->> 'guardian_name'), 100) end,
          case when minor then left(btrim(m ->> 'guardian_contact'), 200) end,
          case when minor then now() end);

  -- 認証側のメタデータには招待トークンや保護者情報を残さない
  update auth.users
     set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                              - 'invite_token' - 'guardian_name' - 'guardian_contact'
   where id = new.id;

  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RPC ----------

-- 招待リンクの状態(登録画面の案内用)。トークンの一致以外の情報は返さない。
create or replace function public.invite_status(p_token text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare inv public.invites%rowtype;
begin
  if p_token is null or char_length(p_token) < 32 or char_length(p_token) > 128 then
    return 'invalid';
  end if;
  select * into inv from public.invites
   where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if not found then return 'invalid'; end if;
  if inv.used_at is not null then return 'used'; end if;
  if inv.expires_at <= now() then return 'expired'; end if;
  return 'ok';
end $$;

-- 招待リンクの発行(コーチのみ)。平文トークンはこの戻り値でだけ渡し、DBにはハッシュを保存。
create or replace function public.create_invite(p_memo text, p_days int default 7)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  t   text;
  rid uuid;
  exp timestamptz;
begin
  if not public.is_coach() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'BAD_DAYS'; end if;
  t   := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  exp := now() + make_interval(days => p_days);
  insert into public.invites (token_hash, created_by, memo, expires_at)
  values (encode(sha256(convert_to(t, 'UTF8')), 'hex'), auth.uid(),
          left(coalesce(btrim(p_memo), ''), 100), exp)
  returning invites.id into rid;
  return query select rid, t, exp;
end $$;

-- 受講者の利用停止・再開(コーチのみ)
create or replace function public.coach_set_status(p_user uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_coach() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_status not in ('active','suspended') then raise exception 'BAD_STATUS'; end if;
  update public.profiles set status = p_status where id = p_user and role = 'student';
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

-- 受講者の完全削除(コーチのみ)。auth.users から消し、profiles / notes はカスケードで消える。
create or replace function public.coach_delete_student(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_coach() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'student') then
    raise exception 'NOT_FOUND';
  end if;
  delete from auth.users where id = p_user;
end $$;

-- 受講者本人による退会(ノートとプロフィールを完全に削除)
create or replace function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'student') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

-- 最終ログイン日時の記録(本人の行の last_login_at だけを更新)
create or replace function public.touch_login() returns void
language sql volatile security definer set search_path = '' as $$
  update public.profiles set last_login_at = now() where id = auth.uid();
$$;

revoke all on function public.is_coach(), public.is_active_student(),
  public.invite_status(text), public.create_invite(text, int),
  public.coach_set_status(uuid, text), public.coach_delete_student(uuid),
  public.delete_my_account(), public.touch_login(), public.handle_new_user(),
  public.touch_updated_at()
  from public, anon, authenticated;

grant execute on function public.invite_status(text)              to anon, authenticated;
grant execute on function public.is_coach(), public.is_active_student() to authenticated;
grant execute on function public.create_invite(text, int)         to authenticated;
grant execute on function public.coach_set_status(uuid, text)     to authenticated;
grant execute on function public.coach_delete_student(uuid)       to authenticated;
grant execute on function public.delete_my_account()              to authenticated;
grant execute on function public.touch_login()                    to authenticated;

-- ---------- Realtime(管理画面の自動更新)。RLS が適用される ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notes;
  end if;
end $$;

-- ----- supabase/migrations/20261217010000_restore_users.sql -----
-- =====================================================================
-- バックアップからの受講者の復元に対応する(scripts/restore.mjs から使う)。
-- service_role でユーザーを作るときに app_metadata.restore_profile を付けると、
-- 招待トークンなしで受講者のプロフィールを元の内容で作り直す。
-- app_metadata は受講者の画面(anon key)からは設定できないため、登録の制限は弱まらない。
-- =====================================================================

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  tok   text  := m ->> 'invite_token';
  inv   public.invites%rowtype;
  minor boolean;
begin
  if coalesce(new.raw_app_meta_data ->> 'role', '') = 'coach' then
    insert into public.profiles (id, role, display_name, consent_at)
    values (new.id, 'coach', left(coalesce(m ->> 'display_name', ''), 100), now());
    return new;
  end if;

  -- バックアップからの復元(service_role だけが設定できる app_metadata で指定)。
  -- 元の同意日時・保護者情報を引き継ぎ、招待トークンは使わない。
  if jsonb_typeof(new.raw_app_meta_data -> 'restore_profile') = 'object' then
    declare r jsonb := new.raw_app_meta_data -> 'restore_profile';
    begin
      insert into public.profiles (id, role, display_name, status, created_at, consent_at, is_minor,
                                   guardian_name, guardian_contact, guardian_consent_at)
      values (new.id, 'student',
              left(coalesce(r ->> 'display_name', ''), 100),
              case when r ->> 'status' = 'suspended' then 'suspended' else 'active' end,
              coalesce((r ->> 'created_at')::timestamptz, now()),
              (r ->> 'consent_at')::timestamptz,
              coalesce((r ->> 'is_minor')::boolean, false),
              left(r ->> 'guardian_name', 100),
              left(r ->> 'guardian_contact', 200),
              (r ->> 'guardian_consent_at')::timestamptz);
    end;
    -- 復元用の情報は認証側に残さない
    update auth.users set raw_app_meta_data = raw_app_meta_data - 'restore_profile' where id = new.id;
    return new;
  end if;

  if tok is null or tok = '' then
    raise exception 'INVITE_REQUIRED';
  end if;

  select * into inv from public.invites
   where token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex')
   for update;
  if not found              then raise exception 'INVITE_INVALID'; end if;
  if inv.used_at is not null then raise exception 'INVITE_USED';    end if;
  if inv.expires_at <= now() then raise exception 'INVITE_EXPIRED'; end if;

  if coalesce(m ->> 'consent', '') <> 'true' then
    raise exception 'CONSENT_REQUIRED';
  end if;

  minor := coalesce(m ->> 'is_minor', 'true') <> 'false';   -- 不明なときは未成年として扱う
  if minor and (
       coalesce(btrim(m ->> 'guardian_name'), '') = ''
    or coalesce(btrim(m ->> 'guardian_contact'), '') = ''
    or coalesce(m ->> 'guardian_consent', '') <> 'true') then
    raise exception 'GUARDIAN_CONSENT_REQUIRED';
  end if;

  update public.invites set used_by = new.id, used_at = now() where id = inv.id;

  insert into public.profiles (id, role, display_name, consent_at, is_minor,
                               guardian_name, guardian_contact, guardian_consent_at)
  values (new.id, 'student', left(btrim(coalesce(m ->> 'display_name', '')), 100), now(), minor,
          case when minor then left(btrim(m ->> 'guardian_name'), 100) end,
          case when minor then left(btrim(m ->> 'guardian_contact'), 200) end,
          case when minor then now() end);

  -- 認証側のメタデータには招待トークンや保護者情報を残さない
  update auth.users
     set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                              - 'invite_token' - 'guardian_name' - 'guardian_contact'
   where id = new.id;

  return new;
end $$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ----- supabase/migrations/20261217020000_coach_invite.sql -----
-- =====================================================================
-- コーチのアカウントを、コマンドを使わずに作れるようにする。
-- Supabase の SQL Editor で
--     select * from public.create_coach_invite('コーチの名前');
-- を実行すると、コーチ用の招待トークンが出る。公開URLの後ろに #/join/トークン を付けて開き、
-- 受講者と同じ登録画面で登録すると、コーチのアカウントになる。
-- この関数は SQL Editor(管理者)からだけ実行でき、画面や API からは呼べない。
-- =====================================================================

alter table public.invites add column if not exists role text not null default 'student'
  check (role in ('student', 'coach'));

create or replace function public.create_coach_invite(p_memo text default 'コーチ')
returns table (token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  t   text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  exp timestamptz := now() + interval '1 day';
begin
  insert into public.invites (token_hash, memo, expires_at, role)
  values (encode(sha256(convert_to(t, 'UTF8')), 'hex'), left(coalesce(btrim(p_memo), ''), 100), exp, 'coach');
  return query select t, exp;
end $$;

revoke all on function public.create_coach_invite(text) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  tok   text  := m ->> 'invite_token';
  inv   public.invites%rowtype;
  minor boolean;
begin
  if coalesce(new.raw_app_meta_data ->> 'role', '') = 'coach' then
    insert into public.profiles (id, role, display_name, consent_at)
    values (new.id, 'coach', left(coalesce(m ->> 'display_name', ''), 100), now());
    return new;
  end if;

  -- バックアップからの復元(service_role だけが設定できる app_metadata で指定)。
  -- 元の同意日時・保護者情報を引き継ぎ、招待トークンは使わない。
  if jsonb_typeof(new.raw_app_meta_data -> 'restore_profile') = 'object' then
    declare r jsonb := new.raw_app_meta_data -> 'restore_profile';
    begin
      insert into public.profiles (id, role, display_name, status, created_at, consent_at, is_minor,
                                   guardian_name, guardian_contact, guardian_consent_at)
      values (new.id, 'student',
              left(coalesce(r ->> 'display_name', ''), 100),
              case when r ->> 'status' = 'suspended' then 'suspended' else 'active' end,
              coalesce((r ->> 'created_at')::timestamptz, now()),
              (r ->> 'consent_at')::timestamptz,
              coalesce((r ->> 'is_minor')::boolean, false),
              left(r ->> 'guardian_name', 100),
              left(r ->> 'guardian_contact', 200),
              (r ->> 'guardian_consent_at')::timestamptz);
    end;
    -- 復元用の情報は認証側に残さない
    update auth.users set raw_app_meta_data = raw_app_meta_data - 'restore_profile' where id = new.id;
    return new;
  end if;

  if tok is null or tok = '' then
    raise exception 'INVITE_REQUIRED';
  end if;

  select * into inv from public.invites
   where token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex')
   for update;
  if not found              then raise exception 'INVITE_INVALID'; end if;
  if inv.used_at is not null then raise exception 'INVITE_USED';    end if;
  if inv.expires_at <= now() then raise exception 'INVITE_EXPIRED'; end if;

  if coalesce(m ->> 'consent', '') <> 'true' then
    raise exception 'CONSENT_REQUIRED';
  end if;

  -- コーチ用の招待(SQL Editor の create_coach_invite でだけ作れる)
  if inv.role = 'coach' then
    update public.invites set used_by = new.id, used_at = now() where id = inv.id;
    insert into public.profiles (id, role, display_name, consent_at)
    values (new.id, 'coach', left(btrim(coalesce(m ->> 'display_name', '')), 100), now());
    update auth.users
       set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                                - 'invite_token' - 'guardian_name' - 'guardian_contact'
     where id = new.id;
    return new;
  end if;

  minor := coalesce(m ->> 'is_minor', 'true') <> 'false';   -- 不明なときは未成年として扱う
  if minor and (
       coalesce(btrim(m ->> 'guardian_name'), '') = ''
    or coalesce(btrim(m ->> 'guardian_contact'), '') = ''
    or coalesce(m ->> 'guardian_consent', '') <> 'true') then
    raise exception 'GUARDIAN_CONSENT_REQUIRED';
  end if;

  update public.invites set used_by = new.id, used_at = now() where id = inv.id;

  insert into public.profiles (id, role, display_name, consent_at, is_minor,
                               guardian_name, guardian_contact, guardian_consent_at)
  values (new.id, 'student', left(btrim(coalesce(m ->> 'display_name', '')), 100), now(), minor,
          case when minor then left(btrim(m ->> 'guardian_name'), 100) end,
          case when minor then left(btrim(m ->> 'guardian_contact'), 200) end,
          case when minor then now() end);

  -- 認証側のメタデータには招待トークンや保護者情報を残さない
  update auth.users
     set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                              - 'invite_token' - 'guardian_name' - 'guardian_contact'
   where id = new.id;

  return new;
end $$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
