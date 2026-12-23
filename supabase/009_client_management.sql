-- Apply once after 008. Existing clients remain active.
begin;

alter table public.companies add column archived_at timestamptz;

-- Expose a count of the text already condensed without transferring the transcript
-- or granting access to worker tickets, leases or internal prompts.
alter table public.recording_jobs add column analysis_percent integer
  generated always as (
    case when digest_offset > 0 then
      least(100, floor(100.0 * digest_offset / greatest(1, char_length(transcript)))::int)
    else 0 end
  ) stored;
grant select (analysis_percent) on public.recording_jobs to authenticated;

create function public.delete_company(p_id uuid, p_confirmation text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  expected text;
begin
  if auth.uid() is null or not gas_private.is_team_member() then
    raise insufficient_privilege;
  end if;
  select name into strict expected from public.companies where id = p_id for update;
  if btrim(p_confirmation) is distinct from btrim(expected) then
    raise exception 'Company name mismatch' using errcode = '22023';
  end if;

  -- Prevent a new recording from being attached while checking its cleanup state.
  perform 1 from public.meetings where company_id = p_id for update;
  if exists (
    select from public.recording_jobs j join public.meetings m on m.id = j.meeting_id
    where m.company_id = p_id and
      (j.status in ('uploading','transcribing','analyzing') or j.wake_at is not null)
  ) then
    raise exception 'Recording still active or awaiting storage cleanup' using errcode = '55006';
  end if;

  delete from public.recording_jobs j using public.meetings m
    where m.id = j.meeting_id and m.company_id = p_id;
  delete from gas_private.meeting_workflow_requests where company_id = p_id;
  delete from public.actions where company_id = p_id;
  delete from public.tasks where company_id = p_id;
  delete from public.meetings where company_id = p_id;
  delete from public.companies where id = p_id;
end;
$$;
revoke all on function public.delete_company(uuid,text) from public,anon;
grant execute on function public.delete_company(uuid,text) to authenticated;
notify pgrst, 'reload schema';
commit;
