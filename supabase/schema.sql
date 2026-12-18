begin;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  color text not null default 'slate' check (color in ('rose', 'blue', 'green', 'orange', 'purple', 'slate'))
);

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  contact text not null default '' check (char_length(contact) <= 120),
  color text not null default 'slate' check (color in ('rose', 'blue', 'green', 'orange', 'purple', 'slate')),
  created_at timestamptz not null default now()
);
create unique index companies_name_key on public.companies (lower(btrim(name)));

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  member_id uuid not null references public.members(id),
  date date not null,
  time time,
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'canceled')),
  result text check (result in ('followup', 'won', 'lost', 'no_agreement')),
  service text not null default '' check (char_length(service) <= 120),
  notes text not null default '' check (char_length(notes) <= 4000),
  created_at timestamptz not null default now(),
  check ((status = 'held') = (result is not null))
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  member_id uuid not null references public.members(id),
  due_date date not null,
  title text not null check (char_length(btrim(title)) between 1 and 180),
  notes text not null default '' check (char_length(notes) <= 4000),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.actions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  member_id uuid not null references public.members(id),
  date date not null,
  type text not null check (type in ('email', 'proposal', 'contract', 'note')),
  notes text not null check (char_length(btrim(notes)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create schema gas_private;

create function gas_private.is_team_member()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.members where user_id = (select auth.uid()));
$$;

revoke all on schema gas_private from public, anon, authenticated;
grant usage on schema gas_private to authenticated;
revoke all on function gas_private.is_team_member() from public, anon, authenticated;
grant execute on function gas_private.is_team_member() to authenticated;

alter table public.members enable row level security;
revoke all on public.members from public, anon, authenticated;
grant select on public.members to authenticated;
create policy team_read_members on public.members
  for select to authenticated using ((select gas_private.is_team_member()));

do $$
declare
  target text;
begin
  foreach target in array array['companies', 'meetings', 'tasks', 'actions']
  loop
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on public.%I from public, anon, authenticated', target);
    execute format('grant select, insert, update on public.%I to authenticated', target);
    execute format('create policy team_read on public.%I for select to authenticated using ((select gas_private.is_team_member()))', target);
    execute format('create policy team_insert on public.%I for insert to authenticated with check ((select gas_private.is_team_member()))', target);
    execute format('create policy team_update on public.%I for update to authenticated using ((select gas_private.is_team_member())) with check ((select gas_private.is_team_member()))', target);
  end loop;
end
$$;

commit;
