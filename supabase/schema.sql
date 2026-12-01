-- Finans Pusulası — Supabase şeması (v8.12.0)
-- Supabase panelinde SQL Editor'e yapıştırıp bir kez çalıştırın. Tekrar çalıştırmak güvenlidir (idempotent):
-- tablolar/sütunlar yoksa oluşturulur, politikalar ve tetikleyiciler silinip aynısı yeniden kurulur, veri silinmez.
--
-- Güvenlik modeli:
--  * Her satır bir kullanıcıya aittir (user_id = auth.users.id). RLS AÇIK ve ZORUNLU (force).
--  * Yalnızca oturum açmış kullanıcı (rol: authenticated) yalnızca KENDİ satırını okuyabilir/yazabilir: auth.uid() = user_id.
--  * anon (oturumsuz) rolün hiçbir yetkisi yoktur; herkese açık erişim yoktur.
--  * Sırlar (API anahtarları, parolalar, eşitleme/kutu anahtarları) buluta gönderilmez; istemci bunları ayıklar.

begin;

-- 1) Yatırımcı profili: anket cevapları ve sonucu
create table if not exists public.profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  answers     jsonb not null default '{}'::jsonb,
  result      jsonb not null default '{}'::jsonb,
  profile     text,
  risk_score  smallint,
  skipped     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.profiles add column if not exists skipped boolean not null default false;
alter table public.profiles drop constraint if exists profiles_profile_chk;
alter table public.profiles add constraint profiles_profile_chk check (profile is null or profile in ('muhafazakar', 'dengeli', 'agresif'));
alter table public.profiles drop constraint if exists profiles_risk_chk;
alter table public.profiles add constraint profiles_risk_chk check (risk_score is null or (risk_score between 0 and 100));
alter table public.profiles drop constraint if exists profiles_size_chk;
alter table public.profiles add constraint profiles_size_chk check (octet_length(answers::text) < 20000 and octet_length(result::text) < 50000);

-- 2) Uygulama verisi: kullanıcı başına tek anlık görüntü (jsonb) + iyimser kilit için sürüm numarası
create table if not exists public.user_state (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  data        jsonb not null,
  version     bigint not null default 1,
  schema      integer,
  device      text,
  counts      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.user_state drop constraint if exists user_state_size_chk;
alter table public.user_state add constraint user_state_size_chk check (octet_length(data::text) < 8000000);
alter table public.user_state drop constraint if exists user_state_version_chk;
alter table public.user_state add constraint user_state_version_chk check (version >= 1);
alter table public.user_state drop constraint if exists user_state_device_chk;
alter table public.user_state add constraint user_state_device_chk check (device is null or char_length(device) <= 60);

-- 3) Zaman damgası ve sürüm koruması (sunucu tarafında; istemci updated_at'i taklit edemez, sürüm geri gidemez)
create or replace function public.fp_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.user_id := old.user_id;
  end if;
  return new;
end $$;

create or replace function public.fp_state_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.version <= old.version then
    raise exception 'version must increase (old %, new %)', old.version, new.version using errcode = '40001';
  end if;
  return new;
end $$;

drop trigger if exists fp_profiles_touch on public.profiles;
create trigger fp_profiles_touch before insert or update on public.profiles for each row execute function public.fp_touch();
drop trigger if exists fp_state_touch on public.user_state;
create trigger fp_state_touch before insert or update on public.user_state for each row execute function public.fp_touch();
drop trigger if exists fp_state_version on public.user_state;
create trigger fp_state_version before update on public.user_state for each row execute function public.fp_state_version();

-- 4) RLS: açık ve zorunlu; yalnızca kendi satırın
alter table public.profiles   enable row level security;
alter table public.profiles   force row level security;
alter table public.user_state enable row level security;
alter table public.user_state force row level security;

drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "profiles_insert_own" on public.profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "profiles_update_own" on public.profiles for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "profiles_delete_own" on public.profiles for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "user_state_select_own" on public.user_state;
drop policy if exists "user_state_insert_own" on public.user_state;
drop policy if exists "user_state_update_own" on public.user_state;
drop policy if exists "user_state_delete_own" on public.user_state;
create policy "user_state_select_own" on public.user_state for select to authenticated using ((select auth.uid()) = user_id);
create policy "user_state_insert_own" on public.user_state for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "user_state_update_own" on public.user_state for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "user_state_delete_own" on public.user_state for delete to authenticated using ((select auth.uid()) = user_id);

-- 5) Yetkiler: anon hiçbir şey; authenticated yalnızca bu tablolarda (satırlar RLS ile süzülür)
revoke all on table public.profiles   from anon, public;
revoke all on table public.user_state from anon, public;
grant select, insert, update, delete on table public.profiles   to authenticated;
grant select, insert, update, delete on table public.user_state to authenticated;
revoke all on function public.fp_touch()         from anon, public;
revoke all on function public.fp_state_version() from anon, public;

commit;

-- Kontrol (isteğe bağlı): iki tablo da rowsecurity = true ve forcerowsecurity = true görünmeli
-- select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in ('profiles', 'user_state');
