begin;

create function gas_private.is_corporate_email(address text)
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(lower(address) ~ '^[^@[:space:]]+@gascoolcalling[.]com$', false);
$$;

create function gas_private.require_corporate_email()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.email is not distinct from old.email then
      return new;
    end if;
  end if;
  if not gas_private.is_corporate_email(new.email) then
    raise exception 'Only @gascoolcalling.com email accounts can be registered'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger gas_require_corporate_email
before insert or update of email on auth.users
for each row execute function gas_private.require_corporate_email();

create function gas_private.verified_email_user_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select account.id
  from auth.users as account
  where account.id = (select auth.uid())
    and account.email_confirmed_at is not null
    and (account.banned_until is null or account.banned_until <= now())
    and gas_private.is_corporate_email(account.email)
    and (select auth.jwt() -> 'amr') @> '[{"method":"otp"}]'::jsonb;
$$;

create or replace function gas_private.is_team_member()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members where user_id = (select gas_private.verified_email_user_id())
  );
$$;

create function public.team_email_code_enabled()
returns boolean
language sql immutable
set search_path = ''
as $$ select true; $$;

create function public.activate_team_email_member()
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  verified_user uuid := (select gas_private.verified_email_user_id());
begin
  if verified_user is null then
    return false;
  end if;

  insert into public.members (user_id, name)
  select id, coalesce(
    nullif(left(btrim(initcap(regexp_replace(split_part(email, '@', 1), '[._+-]+', ' ', 'g'))), 120), ''),
    'Comercial'
  )
  from auth.users where id = verified_user
  on conflict (user_id) do nothing;
  return found or exists (select 1 from public.members where user_id = verified_user);
end;
$$;

revoke all on function gas_private.is_corporate_email(text) from public, anon, authenticated;
revoke all on function gas_private.require_corporate_email() from public, anon, authenticated;
revoke all on function gas_private.verified_email_user_id() from public, anon, authenticated;
revoke all on function public.team_email_code_enabled() from public, anon, authenticated;
grant execute on function public.team_email_code_enabled() to anon, authenticated;
revoke all on function public.activate_team_email_member() from public, anon, authenticated;
grant execute on function public.activate_team_email_member() to authenticated;

notify pgrst, 'reload schema';

commit;
