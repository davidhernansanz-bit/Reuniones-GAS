import { createClient } from '@supabase/supabase-js';
import { demoData } from './demo.js';

const storageKey = 'gas-reuniones-demo-v1';
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const callback = new URLSearchParams(window.location.hash.slice(1));
let emailSessionToken = ['signup', 'magiclink', 'recovery'].includes(callback.get('type')) ? callback.get('access_token') : null;
let emailLinkError = callback.has('error_code');
callback.delete('access_token');
callback.delete('refresh_token');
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

export async function teamAuthMode() {
  for (const [mode, procedure] of [['link', 'team_email_link_enabled'], ['code', 'team_email_code_enabled']]) {
    const { data, error } = await client.rpc(procedure);
    if (error?.code === 'PGRST202') continue;
    if (error) throw error;
    if (data === true) return mode;
  }
  return 'legacy';
}

export function takeEmailLinkResult(active) {
  const result = emailLinkError ? 'invalid' : emailSessionToken && active?.access_token === emailSessionToken ? 'verified' : '';
  emailSessionToken = null;
  if (emailLinkError) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  emailLinkError = false;
  return result;
}

export async function sendTeamEmailCode(email) {
  const { error } = await client.auth.signInWithOtp({
    email, options: { shouldCreateUser: true, emailRedirectTo: new URL('/', window.location.origin).href },
  });
  if (error) throw error;
}

export async function verifyTeamEmailCode(email, token) {
  const { data, error } = await client.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw error;
  if (!data.session) throw new Error('No se pudo iniciar la sesión.');
}

export async function activateTeamEmailMember() {
  const { data, error } = await client.rpc('activate_team_email_member');
  if (error) throw error;
  return data === true;
}

export async function setTeamPassword(password) {
  const { error } = await client.auth.updateUser({ password });
  if (error) throw error;
}

export async function enableTeamPassword() {
  const { data, error } = await client.rpc('enable_team_password');
  if (error) throw error;
  if (data !== true) throw new Error('No se pudo habilitar el acceso con contraseña.');
}

export async function signOut() {
  if (!client) return;
  const { error } = await client.auth.signOut();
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
  const results = await Promise.all(tables.map(async table => {
    const rows = [];
    const size = 500;
    for (let offset = 0; ; offset += size) {
      const { data, error } = await client.from(table).select('*').order('id').range(offset, offset + size - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < size) return [table, rows];
    }
  }));
  return Object.fromEntries(results);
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

export async function saveMeetingWorkflow({ requestId, meeting, newCompany, task, action, transcript }) {
  if (!demoMode) {
    const args = {
      p_request_id: requestId,
      p_meeting: meeting,
      p_company: newCompany,
      p_task: task,
      p_action: action,
    };
    if (transcript) args.p_transcript = transcript;
    const { data, error } = await client.rpc(transcript ? 'save_meeting_voice_workflow' : 'save_meeting_workflow', args);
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
  const savedMeeting = writeDemoRecord(data, 'meetings', { ...meeting, company_id: company.id });
  const links = { company_id: company.id, meeting_id: savedMeeting.id };
  const savedTask = task ? writeDemoRecord(data, 'tasks', { ...task, ...links, member_id: task.member_id || savedMeeting.member_id }) : null;
  const savedAction = action ? writeDemoRecord(data, 'actions', { ...action, ...links, member_id: savedMeeting.member_id }) : null;
  localStorage.setItem(storageKey, JSON.stringify(data));
  return { company, meeting: savedMeeting, task: savedTask, action: savedAction };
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
