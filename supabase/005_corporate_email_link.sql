begin;

create table gas_private.team_password_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null
);
revoke all on gas_private.team_password_access from public, anon, authenticated;

create function gas_private.confirmed_corporate_user_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select account.id
  from auth.users as account
  where account.id = (select auth.uid())
    and account.email_confirmed_at is not null
    and (account.banned_until is null or account.banned_until <= now())
    and gas_private.is_corporate_email(account.email);
$$;

create or replace function gas_private.verified_email_user_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select gas_private.confirmed_corporate_user_id()
  where (select auth.jwt() -> 'amr') @> '[{"method":"otp"}]'::jsonb;
$$;

create or replace function gas_private.is_team_member()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.members as member
    join auth.users as account on account.id = member.user_id
    where member.user_id = (select gas_private.confirmed_corporate_user_id())
      and (
        (select gas_private.verified_email_user_id()) = member.user_id
        or (
          (select auth.jwt() -> 'amr') @> '[{"method":"password"}]'::jsonb
          and exists (
            select 1 from gas_private.team_password_access as password_access
            where password_access.user_id = member.user_id and password_access.email = lower(account.email)
          )
        )
      )
  );
$$;

create or replace function public.activate_team_email_member()
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  verified_user uuid := (select gas_private.verified_email_user_id());
begin
  if verified_user is null then
    return gas_private.is_team_member();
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

create function public.team_email_link_enabled()
returns boolean
language sql immutable
set search_path = ''
as $$ select true; $$;

create function public.enable_team_password()
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  verified_user uuid := (select gas_private.verified_email_user_id());
begin
  insert into gas_private.team_password_access (user_id, email)
  select account.id, lower(account.email)
  from auth.users as account
  join public.members as member on member.user_id = account.id
  where account.id = verified_user and nullif(account.encrypted_password, '') is not null
  on conflict (user_id) do update set email = excluded.email;
  return found;
end;
$$;

revoke all on function gas_private.confirmed_corporate_user_id() from public, anon, authenticated;
revoke all on function public.team_email_link_enabled() from public, anon, authenticated;
grant execute on function public.team_email_link_enabled() to anon, authenticated;
revoke all on function public.enable_team_password() from public, anon, authenticated;
grant execute on function public.enable_team_password() to authenticated;

notify pgrst, 'reload schema';

commit;
