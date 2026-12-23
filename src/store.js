import { createClient } from '@supabase/supabase-js';
import { demoData } from './demo.js';

const storageKey = 'gas-reuniones-demo-v1';
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
function readEmailCallback() {
  const { hash, search } = window.location;
  const params = new URLSearchParams(search);
  for (const [name, value] of new URLSearchParams(hash.slice(1))) params.set(name, value);
  return {
    token: params.has('refresh_token') ? params.get('access_token') : null,
    failed: params.has('error_code'),
    type: params.get('type'),
  };
}
let emailCallback = readEmailCallback();
let client = null;
if (url && key) {
  try {
    client = createClient(url, key);
  } catch {
    client = null;
  }
}
export const configurationError = !client && Boolean(url || key || import.meta.env.VITE_GAS_MODE === 'team');
export const demoMode = !client && !configurationError;
const tables = ['members', 'companies', 'meetings', 'tasks', 'actions'];

export async function session() {
  if (configurationError || !client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session;
}

export function onSignOut(callback) {
  client?.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') queueMicrotask(callback);
  });
}

export async function signIn(email, password) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session;
}

export function takeEmailLinkResult(active) {
  if (!emailCallback) return '';
  const { token, failed, type } = emailCallback;
  emailCallback = null;
  if (!failed && !token) return '';
  const cleanUrl = new URL(window.location.href);
  cleanUrl.hash = '';
  for (const name of ['access_token', 'refresh_token', 'expires_at', 'expires_in', 'token_type', 'type', 'error', 'error_code', 'error_description']) {
    cleanUrl.searchParams.delete(name);
  }
  window.history.replaceState(null, '', cleanUrl);
  if (!token || active?.access_token !== token || failed) return 'invalid';
  return type === 'recovery' || type === 'invite' ? 'set-password' : 'verified';
}

export async function signUp(email, password) {
  const { data, error } = await client.auth.signUp({
    email, password, options: { emailRedirectTo: new URL('/', window.location.origin).href },
  });
  if (error) throw error;
  return data.session;
}

export async function activateTeamEmailMember() {
  const { data, error } = await client.rpc('activate_team_email_member');
  if (error?.code === 'PGRST202') return null;
  if (error) throw error;
  return data === true;
}

export async function setTeamPassword(password) {
  const { error } = await client.auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut(scope = 'global') {
  if (!client) return;
  const { error } = await client.auth.signOut({ scope });
  if (error) throw error;
}

function readDemo() {
  const stored = localStorage.getItem(storageKey);
  if (stored) return JSON.parse(stored);
  const data = demoData();
  localStorage.setItem(storageKey, JSON.stringify(data));
  return data;
}

export async function loadData() {
  if (demoMode) return readDemo();
  const data = Object.fromEntries(await Promise.all(tables.map(async table => [table, await loadRows(table)])));
  if (data.meetings.length && 'decision_date' in data.meetings[0]) {
    const meetings = new Map(data.meetings.map(row => [row.id, row]));
    for (const link of await loadRows('meeting_participants', ['meeting_id', 'member_id'])) {
      const row = meetings.get(link.meeting_id);
      if (row) (row.participant_ids ??= []).push(link.member_id);
    }
  }
  return data;
}

async function loadRows(table, order = ['id']) {
  const rows = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const query = client.from(table).select('*');
    for (const key of order) query.order(key);
    const { data, error } = await query.range(offset, offset + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

export async function updateMyProfile(name, accountType) {
  if (demoMode) {
    const demo = readDemo();
    return saveRecord('members', { id: demo.members[0].id, name, account_type: accountType });
  }
  const { data, error } = await client.rpc('update_my_profile', { p_name: name, p_account_type: accountType }).single();
  if (error) throw error;
  return data;
}

function writeDemoRecord(data, table, record) {
  const id = record.id || crypto.randomUUID();
  const rows = data[table];
  const index = rows.findIndex(row => row.id === id);
  const saved = { created_at: new Date().toISOString(), ...rows[index], ...record, id };
  if (table === 'companies' && rows.some(row =>
    row.id !== id && row.name.trim().toLowerCase() === saved.name.trim().toLowerCase()
  )) {
    throw Object.assign(new Error('Ya existe un cliente con ese nombre.'), { code: '23505' });
  }
  if (index < 0) rows.push(saved);
  else rows[index] = saved;
  return saved;
}

export async function saveMeetingWorkflow({ requestId, meeting, newCompany, tasks, actions, transcript, clientChanges }) {
  if (!demoMode) {
    const args = { p_request_id: requestId, p_meeting: meeting, p_company: newCompany,
      p_tasks: tasks, p_actions: actions, p_transcript: transcript || null };
    const { data, error } = await client.rpc('save_sales_meeting', {
      ...args, p_client_changes: clientChanges, p_participants: meeting.participant_ids,
    });
    // Preserve simple saves during rollout, but never silently drop new fields.
    if (error?.code === 'PGRST202' && !meeting.participant_ids.length &&
        !meeting.proposal_model && !meeting.decision_date && !Object.keys(clientChanges).length) {
      const legacy = await client.rpc('save_meeting_bundle', args);
      if (legacy.error) throw legacy.error;
      return legacy.data;
    }
    if (error) throw error;
    return data;
  }
  const data = readDemo();
  const oldMeeting = data.meetings.find(row => row.id === meeting.id);
  if (meeting.id && !oldMeeting) {
    throw Object.assign(new Error('No se encontró la reunión.'), { code: 'P0002' });
  }
  const company = newCompany ? writeDemoRecord(data, 'companies', newCompany) :
    data.companies.find(row => row.id === meeting.company_id);
  if (oldMeeting && oldMeeting.company_id !== company.id &&
    [...data.tasks, ...data.actions].some(row => row.meeting_id === oldMeeting.id)) {
    throw Object.assign(new Error('La reunión tiene gestiones vinculadas.'), { code: '23503' });
  }
  Object.assign(company, clientChanges);
  company.owner_id ??= meeting.member_id;
  const savedMeeting = writeDemoRecord(data, 'meetings', { ...meeting, company_id: company.id });
  const links = { company_id: company.id, meeting_id: savedMeeting.id };
  if (transcript) savedMeeting.voice_transcript = transcript;
  const savedTasks = tasks.map(task => writeDemoRecord(data, 'tasks', { ...task, ...links, member_id: task.member_id || savedMeeting.member_id }));
  const savedActions = actions.map(action => writeDemoRecord(data, 'actions', { ...action, ...links, member_id: savedMeeting.member_id }));
  localStorage.setItem(storageKey, JSON.stringify(data));
  return { company, meeting: savedMeeting, tasks: savedTasks, actions: savedActions };
}

export async function completeDelivery(id, documents, date) {
  if (!demoMode) {
    const { data, error } = await client.rpc('complete_delivery', { p_task_id: id, p_documents: documents, p_date: date });
    if (error) throw error;
    return data;
  }
  const data = readDemo();
  const task = writeDemoRecord(data, 'tasks', { id, completed_at: new Date().toISOString() });
  const actions = documents.map(type => writeDemoRecord(data, 'actions', {
    type, date, member_id: data.members[0].id, company_id: task.company_id,
    meeting_id: task.meeting_id, notes: [task.title, task.notes].filter(Boolean).join('\n').slice(0, 4000),
  }));
  localStorage.setItem(storageKey, JSON.stringify(data));
  return { task, actions };
}

export async function processMeetingVoice(payload, signal) {
  const active = await session();
  if (!active) throw new Error('Inicia sesión con tu cuenta comercial para procesar audio.');
  const response = await fetch('/api/meeting-voice', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + active.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.transcript) {
    throw new Error(result?.error || 'No se pudo procesar la nota de voz.');
  }
  return result;
}

export async function saveRecord(table, record) {
  if (demoMode) {
    const data = readDemo();
    const saved = writeDemoRecord(data, table, record);
    localStorage.setItem(storageKey, JSON.stringify(data));
    return saved;
  }
  const { id, ...values } = record;
  const query = client.from(table);
  const mutation = id ? query.update(values).eq('id', id) : query.insert(values);
  const { data, error } = await mutation.select().single();
  if (error) throw error;
  return data;
}

export async function listRecordings(meetingId) {
  const fields = 'id,owner_id,meeting_id,status,total,processed,message,created_at';
  const fetchJobs = columns => {
    const query = client.from('recording_jobs').select(columns).order('created_at', { ascending: false });
    return meetingId ? query.eq('meeting_id',meetingId) : query.limit(50);
  };
  let { data, error } = await fetchJobs(fields + ',analysis_percent');
  // Keep the 008 queue visible while the team applies 009.
  if (error?.code === '42703') ({ data, error } = await fetchJobs(fields));
  if (error) throw error;
  return data;
}

export async function recordingText(id) {
  const { data, error } = await client.from('recording_jobs').select('transcript,draft').eq('id',id).single();
  if (error) throw error;
  return data;
}

export async function beginRecording(meetingId) {
  const { data, error } = await client.rpc('begin_recording', { p_meeting_id: meetingId });
  if (error) {
    const message = ({
      '23505':'Ya hay una grabación en curso para esta reunión.',
      P0001:'Has alcanzado el límite de grabaciones de hoy.',
      PGRST202:'Aplica la migración 008 en Supabase para procesar reuniones completas.',
    })[error.code];
    throw new Error(message || 'No se pudo iniciar la subida. Comprueba el acceso a la reunión.');
  }
  return data;
}

export async function queueRecording(id, total) {
  const { error } = await client.rpc('queue_recording', { p_id:id, p_total:total });
  if (error) throw new Error('No se pudo poner la reunión en cola.');
}

export async function uploadRecordingPart(id, index, buffer, contentType, onProgress) {
  const active = await session();
  if (!active) throw new Error('Vuelve a iniciar sesión para subir la grabación.');
  // The Storage SDK uses fetch, which does not expose upload progress.
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = () => reject(new Error('Error al subir el audio. Comprueba la conexión y el espacio en Supabase Storage.'));
    request.open('POST', url.replace(/\/+$/, '') + '/storage/v1/object/meeting-audio/' + id + '/' + index);
    request.setRequestHeader('Authorization', 'Bearer ' + active.access_token);
    request.setRequestHeader('apikey', key);
    request.setRequestHeader('Content-Type', contentType);
    request.upload.onprogress = event => onProgress(event.loaded / buffer.byteLength);
    request.onerror = request.onabort = request.ontimeout = fail;
    request.timeout = 900000;
    request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : fail();
    request.send(buffer);
  });
}

export async function deleteCompany(id, confirmation) {
  if (demoMode) {
    const data = readDemo();
    const client = data.companies.find(row => row.id === id);
    if (!client || confirmation.trim() !== client.name.trim()) throw Object.assign(new Error(), {code:'22023'});
    data.companies = data.companies.filter(row => row.id !== id);
    for (const table of ['meetings', 'tasks', 'actions']) {
      data[table] = data[table].filter(row => row.company_id !== id);
    }
    localStorage.setItem(storageKey, JSON.stringify(data));
    return;
  }
  const { error } = await client.rpc('delete_company', { p_id: id, p_confirmation: confirmation });
  if (error) throw error;
}
