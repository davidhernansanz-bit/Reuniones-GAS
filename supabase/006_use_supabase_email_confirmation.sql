begin;

create or replace function gas_private.is_team_member()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members where user_id = (select gas_private.confirmed_corporate_user_id())
  );
$$;

create or replace function public.activate_team_email_member()
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  confirmed_user uuid := (select gas_private.confirmed_corporate_user_id());
begin
  if confirmed_user is null then
    return false;
  end if;

  insert into public.members (user_id, name)
  select id, coalesce(
    nullif(left(btrim(initcap(regexp_replace(split_part(email, '@', 1), '[._+-]+', ' ', 'g'))), 120), ''),
    'Comercial'
  )
  from auth.users where id = confirmed_user
  on conflict (user_id) do nothing;
  return found or exists (select 1 from public.members where user_id = confirmed_user);
end;
$$;

notify pgrst, 'reload schema';

commit;
