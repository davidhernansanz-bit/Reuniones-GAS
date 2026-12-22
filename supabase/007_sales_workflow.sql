-- Apply once after 006. Keep historical results and the previous RPCs readable.
begin;

alter table public.meetings
  drop constraint meetings_result_check,
  add constraint meetings_result_check check (result in
    ('followup','provisional','won','deferred','lost','no_show','no_agreement')),
  drop constraint meetings_voice_transcript_check,
  add constraint meetings_voice_transcript_check check (char_length(voice_transcript) between 1 and 40000),
  drop constraint meetings_notes_check,
  add constraint meetings_notes_check check (char_length(notes) <= 12000);

alter table public.actions
  drop constraint actions_type_check,
  add constraint actions_type_check check (type in
    ('email','proposal','contract','draft','final','note','proposal_reset','draft_reset','final_reset'));

alter table gas_private.meeting_workflow_requests
  add column bundle_saved boolean not null default false;

create function public.save_meeting_bundle(
  p_request_id uuid, p_meeting jsonb, p_company jsonb,
  p_tasks jsonb, p_actions jsonb, p_transcript text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  saved jsonb;
  meeting public.meetings;
begin
  -- 002 checks team access and locks the unique request before saving the meeting.
  saved := public.save_meeting_workflow(p_request_id, p_meeting, p_company);
  select * into strict meeting from public.meetings where id = (saved->'meeting'->>'id')::uuid;
  update gas_private.meeting_workflow_requests
    set bundle_saved = true, voice_transcript_saved = p_transcript is not null
    where user_id = (select auth.uid()) and id = p_request_id and not bundle_saved;
  if found then
    if p_transcript is not null then
      update public.meetings set voice_transcript = btrim(p_transcript)
        where id = meeting.id returning * into meeting;
    end if;

    insert into public.tasks (company_id, meeting_id, member_id, due_date, title, notes)
      select meeting.company_id, meeting.id, coalesce(t.member_id,meeting.member_id),
             t.due_date, t.title, coalesce(t.notes,'')
        from jsonb_to_recordset(p_tasks) as t(member_id uuid, due_date date, title text, notes text);
    insert into public.actions (company_id, meeting_id, member_id, date, type, notes)
      select meeting.company_id, meeting.id, meeting.member_id, a.date, a.type, a.notes
        from jsonb_to_recordset(p_actions) as a(date date, type text, notes text);
  end if;
  return jsonb_build_object('company', saved->'company', 'meeting', to_jsonb(meeting),
    'tasks', coalesce((select jsonb_agg(t) from public.tasks t where t.meeting_id = meeting.id), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(a) from public.actions a where a.meeting_id = meeting.id), '[]'::jsonb));
end;
$$;

-- Complete a delivery and log the selected sends together, once per open task.
create function public.complete_delivery(p_task_id uuid, p_documents text[], p_date date)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  task public.tasks;
  actor uuid;
  entries jsonb;
begin
  select id into strict actor from public.members where user_id = (select auth.uid());
  update public.tasks set completed_at = now()
    where id = p_task_id and completed_at is null returning * into strict task;
  if not p_documents <@ array['proposal','draft','final']::text[] then
    raise exception 'Invalid document' using errcode = '23514';
  end if;
  with sent as (
    insert into public.actions(company_id, meeting_id, member_id, date, type, notes)
      select distinct task.company_id, task.meeting_id, actor, p_date, doc,
        left(concat_ws(E'\n',task.title, nullif(task.notes,'')),4000)
      from unnest(p_documents) doc
    returning *
  ) select jsonb_agg(sent) into entries from sent;
  return jsonb_build_object('task', to_jsonb(task), 'actions', coalesce(entries,'[]'::jsonb));
end;
$$;
revoke all on function public.save_meeting_bundle(uuid,jsonb,jsonb,jsonb,jsonb,text) from public, anon;
grant execute on function public.save_meeting_bundle(uuid,jsonb,jsonb,jsonb,jsonb,text) to authenticated;
revoke all on function public.complete_delivery(uuid,text[],date) from public, anon;
grant execute on function public.complete_delivery(uuid,text[],date) to authenticated;
notify pgrst, 'reload schema';
commit;
