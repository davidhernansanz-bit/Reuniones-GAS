begin;

alter table public.meetings add constraint meetings_id_company_key unique (id, company_id);
alter table public.tasks add column meeting_id uuid;
alter table public.actions add column meeting_id uuid;

alter table public.tasks add constraint tasks_meeting_company_fk
  foreign key (meeting_id, company_id) references public.meetings (id, company_id);
alter table public.actions add constraint actions_meeting_company_fk
  foreign key (meeting_id, company_id) references public.meetings (id, company_id);
create index tasks_meeting_id_idx on public.tasks (meeting_id) where meeting_id is not null;
create index actions_meeting_id_idx on public.actions (meeting_id) where meeting_id is not null;

create table gas_private.meeting_workflow_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  company_id uuid,
  meeting_id uuid,
  task_id uuid,
  action_id uuid,
  primary key (user_id, id)
);
revoke all on gas_private.meeting_workflow_requests from public, anon, authenticated;

create function public.save_meeting_workflow(
  p_request_id uuid,
  p_meeting jsonb,
  p_company jsonb default null,
  p_task jsonb default null,
  p_action jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  request gas_private.meeting_workflow_requests;
  meeting public.meetings;
  linked_task public.tasks;
  linked_action public.actions;
  company_id_to_save uuid;
  meeting_id_to_save uuid := (p_meeting->>'id')::uuid;
begin
  if actor is null or not (select gas_private.is_team_member()) then
    raise exception 'Team membership required' using errcode = '42501';
  end if;

  insert into gas_private.meeting_workflow_requests (user_id, id)
    values (actor, p_request_id) on conflict do nothing;

  if not found then
    select * into request from gas_private.meeting_workflow_requests
      where (user_id, id) = (actor, p_request_id);
  else
    if p_company is not null then
      insert into public.companies (name, contact, color)
      values (p_company->>'name', coalesce(p_company->>'contact', ''), coalesce(p_company->>'color', 'slate'))
      returning id into company_id_to_save;
    else
      company_id_to_save := (p_meeting->>'company_id')::uuid;
    end if;

    if meeting_id_to_save is null then
      insert into public.meetings (company_id, member_id, date, time, status, result, service, notes)
      values (company_id_to_save, (p_meeting->>'member_id')::uuid, (p_meeting->>'date')::date,
        (p_meeting->>'time')::time, p_meeting->>'status', p_meeting->>'result',
        coalesce(p_meeting->>'service', ''), coalesce(p_meeting->>'notes', ''))
      returning * into meeting;
    else
      update public.meetings
      set company_id = company_id_to_save, member_id = (p_meeting->>'member_id')::uuid,
        date = (p_meeting->>'date')::date, time = (p_meeting->>'time')::time,
        status = p_meeting->>'status', result = p_meeting->>'result',
        service = coalesce(p_meeting->>'service', ''), notes = coalesce(p_meeting->>'notes', '')
      where id = meeting_id_to_save
      returning * into meeting;
      if not found then
        raise exception 'Meeting not found' using errcode = 'P0002';
      end if;
    end if;

    if p_task is not null then
      insert into public.tasks (company_id, meeting_id, member_id, due_date, title)
      values (meeting.company_id, meeting.id, coalesce((p_task->>'member_id')::uuid, meeting.member_id),
        (p_task->>'due_date')::date, p_task->>'title')
      returning * into linked_task;
    end if;

    if p_action is not null then
      insert into public.actions (company_id, meeting_id, member_id, date, type, notes)
      values (meeting.company_id, meeting.id, meeting.member_id, (p_action->>'date')::date,
        p_action->>'type', p_action->>'notes')
      returning * into linked_action;
    end if;

    update gas_private.meeting_workflow_requests
    set company_id = meeting.company_id, meeting_id = meeting.id, task_id = linked_task.id, action_id = linked_action.id
    where (user_id, id) = (actor, p_request_id)
    returning * into request;
  end if;

  return jsonb_build_object(
    'company', (select to_jsonb(row) from public.companies row where row.id = request.company_id),
    'meeting', (select to_jsonb(row) from public.meetings row where row.id = request.meeting_id),
    'task', (select to_jsonb(row) from public.tasks row where row.id = request.task_id),
    'action', (select to_jsonb(row) from public.actions row where row.id = request.action_id)
  );
end;
$$;

revoke all on function public.save_meeting_workflow(uuid, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_meeting_workflow(uuid, jsonb, jsonb, jsonb, jsonb)
  to authenticated;

commit;
