-- King of the Hill: initial schema.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
--
-- The server only ever stores ENCRYPTED data. Contacts, meetings and settings
-- are encrypted in the browser before upload; the keys needed to read them
-- never leave the user's device unencrypted.

-- One row per user: the user's data key, locked ("wrapped") two ways.
create table public.user_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- data key locked with a key derived from the user's password
  wrapped_key_pw text not null,
  -- data key locked with the recovery code shown at sign-up
  wrapped_key_recovery text not null,
  recovery_salt text not null,
  kdf_iterations integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Every saved item (contact, meeting, settings) is one encrypted blob.
-- "kind" is the only readable field, so the app can load contacts only, etc.
create table public.vault_items (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('contact', 'meeting', 'settings')),
  ciphertext text not null,
  iv text not null,
  updated_at timestamptz not null default now()
);

create index vault_items_user_kind on public.vault_items (user_id, kind);

-- Row-level security: each signed-in user can only see and change their own rows.
alter table public.user_keys enable row level security;
alter table public.vault_items enable row level security;

create policy "own key row" on public.user_keys
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "own items" on public.vault_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Table permissions, stated explicitly so this works whether or not the project
-- grants API access to new tables automatically. Signed-out visitors get nothing.
revoke all on public.user_keys, public.vault_items from anon;
grant select, insert, update, delete on public.user_keys, public.vault_items to authenticated;

-- Limit blob size so nobody can use the database as free file storage.
alter table public.vault_items
  add constraint vault_items_size check (length(ciphertext) <= 200000);

-- "Delete my account": removes the login and, through the cascades above,
-- every key and item that belongs to it.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
