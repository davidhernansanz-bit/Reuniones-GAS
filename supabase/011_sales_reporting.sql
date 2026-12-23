-- Apply once after 010. Account type is a reporting attribute, never an access grant.
begin;

alter table public.members add column account_type text check (account_type in ('manager','partner'));

-- Match existing display names or the local part of the corporate email only once.
-- Profile edits after this migration never reclassify the person.
with labels as (
  select m.id, regexp_replace(lower(m.name), '[^a-z]', '', 'g') as display,
    regexp_replace(lower(split_part(u.email, '@', 1)), '[^a-z]', '', 'g') as login
  from public.members m join auth.users u on u.id=m.user_id
)
update public.members m set account_type = case
  when l.login ~ '^(alberto|david)' or l.display ~ '^(alberto|david)' then 'manager'
  when l.login in ('acastillo','dhernansanz') then 'manager'
  when l.login ~ '^(fernando|manuel|mcastillo)' or l.display ~ '^(fernando|manuel|mcastillo)' or l.display='castillo' then 'partner'
end from labels l where m.id=l.id;

create function public.update_my_profile(p_name text, p_account_type text)
returns public.members language plpgsql security definer set search_path = '' as $$
declare
  profile public.members;
begin
  if not gas_private.is_team_member() then raise insufficient_privilege; end if;
  update public.members set name = btrim(p_name), account_type = p_account_type
    where user_id=auth.uid() returning * into strict profile;
  return profile;
end;
$$;
revoke all on function public.update_my_profile(text,text) from public, anon;
grant execute on function public.update_my_profile(text,text) to authenticated;

alter table public.companies
  add column owner_id uuid references public.members(id),
  add column lead_source text check (lead_source in ('Cool Calling','Ads','Web')),
  add column requirements_date date;

update public.companies c set owner_id = (
  select m.member_id from public.meetings m
  where m.company_id=c.id and m.status <> 'canceled'
  order by (m.status='held' and m.result<>'no_show') desc, m.date desc, m.time desc nulls last, m.created_at desc, m.id desc limit 1
);

alter table public.meetings
  add column decision_date date,
  add column proposal_model text check (proposal_model in ('B2B','B2C')),
  add column payment_type text check (payment_type in ('upfront','variable')),
  add column amount numeric(12,2) check (amount>0 and amount <> 'NaN'::numeric),
  add column meeting_goal integer check (meeting_goal>0),
  add constraint meetings_proposal_check check (
    (proposal_model is null and payment_type is null and amount is null and meeting_goal is null)
    or (proposal_model is not null and payment_type is not null and amount is not null and (
      (proposal_model='B2B' and (payment_type='variable' or meeting_goal is not null))
      or (proposal_model='B2C' and payment_type='variable' and meeting_goal is null)
    ))
  );

-- member_id remains the lead seller and default assignee for tasks.
create table public.meeting_participants (
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  member_id uuid not null references public.members(id),
  primary key (meeting_id,member_id)
);
alter table public.meeting_participants enable row level security;
revoke all on public.meeting_participants from public, anon, authenticated;
grant select on public.meeting_participants to authenticated;
create policy team_read on public.meeting_participants for select to authenticated
  using ((select gas_private.is_team_member()));

alter table gas_private.meeting_workflow_requests add column sales_saved boolean not null default false;

-- Extend the idempotent 007 transaction. All edits, including participants, roll
-- back together. Only update client fields explicitly changed in the form.
create function public.save_sales_meeting(
  p_request_id uuid, p_meeting jsonb, p_company jsonb, p_tasks jsonb, p_actions jsonb,
  p_transcript text, p_client_changes jsonb, p_participants uuid[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved jsonb;
  m public.meetings;
  c public.companies;
begin
  saved := public.save_meeting_bundle(p_request_id,p_meeting,p_company,p_tasks,p_actions,p_transcript);
  select * into strict m from public.meetings where id=(saved->'meeting'->>'id')::uuid for update;
  update gas_private.meeting_workflow_requests set sales_saved=true
    where user_id=auth.uid() and id=p_request_id and not sales_saved;
  if found then
    update public.meetings set decision_date=(p_meeting->>'decision_date')::date,
      proposal_model=p_meeting->>'proposal_model', payment_type=p_meeting->>'payment_type',
      amount=(p_meeting->>'amount')::numeric, meeting_goal=(p_meeting->>'meeting_goal')::integer
      where id=m.id returning * into strict m;

    delete from public.meeting_participants where meeting_id=m.id;
    insert into public.meeting_participants(meeting_id, member_id)
      select distinct m.id, extra from unnest(p_participants) as extra where extra <> m.member_id;

    update public.companies set
      owner_id=coalesce(owner_id,m.member_id),
      lead_source=case when p_client_changes ? 'lead_source' then p_client_changes->>'lead_source' else lead_source end,
      requirements_date=case when p_client_changes ? 'requirements_date'
        then (p_client_changes->>'requirements_date')::date else requirements_date end
      where id=m.company_id;
  end if;
  select * into strict c from public.companies where id=m.company_id;
  return saved || jsonb_build_object('company',to_jsonb(c),'meeting',to_jsonb(m) ||
    jsonb_build_object('participant_ids',array(select member_id from public.meeting_participants where meeting_id=m.id)));
end;
$$;
revoke all on function public.save_sales_meeting(uuid,jsonb,jsonb,jsonb,jsonb,text,jsonb,uuid[]) from public, anon;
grant execute on function public.save_sales_meeting(uuid,jsonb,jsonb,jsonb,jsonb,text,jsonb,uuid[]) to authenticated;
notify pgrst, 'reload schema';
commit;
