-- Run once after 007. The URL below is the production worker for this CRM.
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('meeting-audio','meeting-audio',false, 30000000,
        array['audio/mpeg','audio/mp4','audio/ogg','audio/wav']);

create table public.recording_jobs (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id),
  owner_id uuid not null references auth.users(id),
  status text not null default 'uploading' check (status in
    ('uploading','transcribing','analyzing','completed','review','failed')),
  total int not null default 0 check(total between 0 and 160),
  processed int not null default 0 check(processed between 0 and total),
  message text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  snapshot jsonb not null,
  transcript text not null default '',
  draft jsonb,
  digest text not null default '',
  digest_offset int not null default 0,
  duration numeric not null default 0,
  ticket uuid,
  lease uuid,
  wake_at timestamptz default now() + interval '3 hours',
  attempts integer not null default 0
);
create unique index recording_active on public.recording_jobs(meeting_id)
  where status in ('uploading','transcribing','analyzing');
create index recording_wake on public.recording_jobs(wake_at) where wake_at is not null;
alter table public.recording_jobs enable row level security;
revoke all on public.recording_jobs from public, anon, authenticated;
grant select (id,meeting_id,owner_id,status,total,processed,message,created_at,updated_at,transcript,draft)
  on public.recording_jobs to authenticated;
grant select, update on public.recording_jobs to service_role;
create policy team_recording_status on public.recording_jobs for select to authenticated
  using ((select gas_private.is_team_member()));

-- Immutable audio parts. No client read, delete, overwrite or arbitrary file names.
create policy upload_meeting_audio on storage.objects for insert to authenticated
with check (bucket_id = 'meeting-audio' and name ~ '^[0-9a-f-]{36}/([0-9]|[1-9][0-9]|1[0-5][0-9])$'
  and exists (select from public.recording_jobs j
    where j.id::text = split_part(name,'/',1) and owner_id = (select auth.uid()) and j.status = 'uploading'));

create function public.begin_recording(p_meeting_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  job_id uuid;
begin
  if not public.claim_meeting_voice_usage(p_meeting_id) then
    raise exception 'Voice quota exceeded' using errcode = 'P0001';
  end if;
  insert into public.recording_jobs (meeting_id,owner_id,snapshot)
    select id, auth.uid(), to_jsonb(m) - 'voice_transcript' from public.meetings m
    where id=p_meeting_id and status <> 'canceled'
    returning id into strict job_id;
  return job_id;
end;
$$;

create function public.queue_recording(p_id uuid, p_total integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  job public.recording_jobs;
begin
  if not gas_private.is_team_member() then raise insufficient_privilege; end if;
  select * into strict job from public.recording_jobs where id=p_id and owner_id=auth.uid() for update;
  if job.status <> 'uploading' then return; end if;
  if p_total = 0 then
    update public.recording_jobs set status='failed', message='Subida interrumpida. Vuelve a seleccionar el archivo.' where id=p_id;
    return;
  end if;
  if p_total not between 1 and 160 or exists (
    select from generate_series(0,p_total-1) i where not exists (
      select from storage.objects where bucket_id='meeting-audio' and name=p_id::text || '/' || i::text
    )
  ) then raise exception 'Incomplete upload' using errcode='23514'; end if;
  update public.recording_jobs set status='transcribing', total=p_total where id=p_id;
end;
$$;
revoke all on function public.begin_recording(uuid), public.queue_recording(uuid,integer) from public, anon;
grant execute on function public.begin_recording(uuid), public.queue_recording(uuid,integer) to authenticated;

-- pg_net sends only after commit. One random single-use ticket per invocation.
-- No service credentials, signed media URLs or transcripts pass through pg_net.
create function gas_private.send_recording() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.status <> old.status or new.processed <> old.processed or new.digest_offset <> old.digest_offset then
    new.attempts := 0;
    new.wake_at := now();
  end if;
  if new.wake_at <= now() then
    new.ticket := gen_random_uuid();
    new.lease := null;
    new.attempts := new.attempts + 1;
    new.wake_at := now() + case when new.attempts > 4 then interval '1 hour' else interval '5 minutes' end;
    perform net.http_post(
      url := 'https://reuniones-gas.vercel.app/api/recording-worker',
      body := jsonb_build_object('id',new.id,'ticket',new.ticket),
      timeout_milliseconds := 260000
    );
  end if;
  return new;
end;
$$;
create trigger recording_dispatch before update of status,processed,digest_offset,wake_at
  on public.recording_jobs for each row execute function gas_private.send_recording();

create function gas_private.recover_recordings() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.recording_jobs set status='failed', message='La subida no terminó. Vuelve a subir la reunión.'
    where status='uploading' and wake_at<=now();
  update public.recording_jobs set status='failed', message='No se pudo completar el proceso. Revisa la configuración del servidor.'
    where status in ('transcribing','analyzing') and wake_at<=now() and attempts>=4;
  update public.recording_jobs set wake_at=now() where wake_at<=now();
end;
$$;
revoke all on function gas_private.recover_recordings(), gas_private.send_recording() from public,anon,authenticated;
select cron.schedule('gas-recording-recovery','* * * * *','select gas_private.recover_recordings()');

-- Lock the meeting and commit the summary, linked records and final state together.
-- A stale worker, a repeated callback or a concurrent manual edit cannot overwrite a result.
create function public.finish_recording(p_id uuid, p_lease uuid, p_draft jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  j public.recording_jobs;
  m public.meetings;
  summary text;
  reason text;
begin
  select * into strict j from public.recording_jobs
    where id=p_id and lease=p_lease and status='analyzing' for update;
  select * into strict m from public.meetings where id=j.meeting_id for update;
  summary := concat_ws(E'\n\n',nullif(btrim(m.notes),''), p_draft->>'notes');
  if (to_jsonb(m) - 'voice_transcript') is distinct from j.snapshot then
    reason := 'La reunión cambió durante el proceso. Revisa el resumen antes de incorporarlo.';
  elsif p_draft->>'result' is null or char_length(summary)>12000 or
      (m.result='won' and p_draft->>'result'<>'won') then
    reason := 'Revisa el resumen y el resultado en la ficha de la reunión.';
  end if;
  if reason is null then
    update public.meetings set status='held', result=p_draft->>'result', notes=summary where id=m.id;
    insert into public.tasks (company_id,meeting_id,member_id,title,due_date,notes)
      select distinct m.company_id,m.id,m.member_id,t.title,t.due_date,coalesce(t.notes,'')
      from jsonb_to_recordset(p_draft->'tasks') t(title text,due_date date,notes text)
      where not exists (select from public.tasks x where x.company_id=m.company_id
        and lower(x.title)=lower(t.title) and x.due_date=t.due_date);
    insert into public.actions (company_id,meeting_id,member_id,type,date,notes)
      select distinct m.company_id,m.id,m.member_id,a.type,a.date,a.notes
      from jsonb_to_recordset(p_draft->'actions') a(type text,date date,notes text)
      where not exists (select from public.actions x where x.company_id=m.company_id
        and x.type=a.type and x.date=a.date and (x.notes=a.notes or a.type in ('proposal','draft','final')));
  end if;
  update public.recording_jobs set status=case when reason is null then 'completed' else 'review' end,
    draft=case when reason is not null then p_draft end, message=coalesce(reason,'')
    where id=j.id;
end;
$$;
revoke all on function public.finish_recording(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finish_recording(uuid,uuid,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
