-- The auth.users trigger and the confirmed-user checks share this rule.
-- Replacing the functions preserves the trigger, accounts and existing grants.
begin;

create or replace function gas_private.is_corporate_email(address text)
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(
    lower(address) ~ '^[^@[:space:]]+@(gascoolcalling|aszendit)[.]com$',
    false
  );
$$;

create or replace function gas_private.require_corporate_email()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.email is not distinct from old.email then
    return new;
  end if;
  if not gas_private.is_corporate_email(new.email) then
    raise exception 'A permitted corporate email address is required'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function gas_private.is_corporate_email(text) from public, anon, authenticated;
revoke all on function gas_private.require_corporate_email() from public, anon, authenticated;
commit;
