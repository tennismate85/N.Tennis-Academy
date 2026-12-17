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
