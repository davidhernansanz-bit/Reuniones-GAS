begin;

alter table public.meetings
  add column voice_transcript text check (char_length(voice_transcript) between 1 and 12000);
alter table gas_private.meeting_workflow_requests
  add column voice_transcript_saved boolean not null default false;

create table gas_private.meeting_voice_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  total integer not null check (total between 1 and 20),
  primary key (user_id, day)
);
revoke all on gas_private.meeting_voice_usage from public, anon, authenticated;

create function public.claim_meeting_voice_usage(p_meeting_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  today date := (now() at time zone 'UTC')::date;
begin
  if actor is null or not (select gas_private.is_team_member()) or
    (p_meeting_id is not null and not exists (select 1 from public.meetings where id = p_meeting_id)) then
    raise exception 'Meeting access required' using errcode = '42501';
  end if;

  insert into gas_private.meeting_voice_usage as usage (user_id, day, total)
  values (actor, today, 1)
  on conflict (user_id, day) do update set total = usage.total + 1
  where usage.total < 20;
  return found;
end;
$$;

create function public.save_meeting_voice_workflow(
  p_request_id uuid,
  p_meeting jsonb,
  p_company jsonb,
  p_task jsonb,
  p_action jsonb,
  p_transcript text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved jsonb;
  updated public.meetings;
begin
  if p_transcript is null or char_length(btrim(p_transcript)) not between 1 and 12000 then
    raise exception 'Invalid voice transcript' using errcode = '23514';
  end if;

  saved := public.save_meeting_workflow(p_request_id, p_meeting, p_company, p_task, p_action);
  update gas_private.meeting_workflow_requests
  set voice_transcript_saved = true
  where user_id = (select auth.uid()) and id = p_request_id and not voice_transcript_saved;
  if not found then
    return saved;
  end if;

  update public.meetings
  set voice_transcript = btrim(p_transcript)
  where id = (saved->'meeting'->>'id')::uuid
  returning * into updated;

  if not found then
    raise exception 'Meeting not found' using errcode = 'P0002';
  end if;

  return jsonb_set(saved, '{meeting}', to_jsonb(updated));
end;
$$;

revoke all on function public.claim_meeting_voice_usage(uuid) from public, anon, authenticated;
grant execute on function public.claim_meeting_voice_usage(uuid) to authenticated;
revoke all on function public.save_meeting_voice_workflow(uuid, jsonb, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.save_meeting_voice_workflow(uuid, jsonb, jsonb, jsonb, jsonb, text) to authenticated;

commit;
