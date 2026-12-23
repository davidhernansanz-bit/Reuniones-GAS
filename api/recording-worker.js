import { createClient } from '@supabase/supabase-js';
import { analyzeRecording, RecordingError, transcribePart } from '../server/recordings.js';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const bucket = 'meeting-audio';

async function checked(operation) {
  const { data, error } = await operation;
  if (error) throw error;
  return data;
}

async function contextFor(db, job) {
  const m = job.snapshot;
  const [company, seller, history, open_tasks, actions] = await Promise.all([
    checked(db.from('companies').select('name,contact').eq('id', m.company_id).single()),
    checked(db.from('members').select('name').eq('id', m.member_id).single()),
    checked(db.from('meetings').select('date,result,notes').eq('company_id', m.company_id)
      .neq('id', m.id).eq('status','held').lte('date',m.date).order('date',{ascending:false}).limit(3)),
    checked(db.from('tasks').select('title,due_date').eq('company_id', m.company_id)
      .is('completed_at',null).order('due_date').limit(20)),
    checked(db.from('actions').select('type,created_at').eq('company_id', m.company_id).order('created_at',{ascending:false}).limit(100)),
  ]);
  const sent = ['proposal','draft','final'].filter(key =>
    actions.find(row => row.type === key || row.type === key + '_reset')?.type === key);
  return { company: company.name, contact: company.contact, seller: seller.name, service: m.service,
    current_notes: m.notes, history, open_tasks, sent };
}

export async function runJob(db, id, ticket, env) {
  const lease = crypto.randomUUID();
  const job = await checked(db.from('recording_jobs').update({ ticket: null, lease })
    .eq('id', id).eq('ticket', ticket).is('lease',null).select().maybeSingle());
  if (!job) return false;
  const storage = db.storage.from(bucket);
  const update = changes => checked(db.from('recording_jobs').update(changes).eq('id',id).eq('lease',lease));
  const processing = ['transcribing','analyzing'].includes(job.status);
  try {
    if (job.status === 'transcribing') {
      const blob = await checked(storage.download(id + '/' + job.processed));
      const progress = await transcribePart(blob, env.DEEPGRAM_API_KEY, job);
      await update(progress);
    } else if (job.status === 'analyzing') {
      const result = await analyzeRecording(job, env.OPENROUTER_API_KEY, await contextFor(db, job));
      if (result.progress) await update(result.progress);
      else await checked(db.rpc('finish_recording', { p_id: id, p_lease: lease, p_draft: result.draft }));
    } else if (['completed','review','failed'].includes(job.status)) {
      const items = await checked(storage.list(id, { limit: 200 }));
      if (items.length) await checked(storage.remove(items.map(item => id + '/' + item.name)));
      await update({ wake_at: null, lease: null, digest: '' });
    }
  } catch (error) {
    // Cleanup also retries, without ever changing an already committed meeting.
    if (!processing) throw error;
    if (error instanceof RecordingError || job.attempts >= 3) {
      const message = error instanceof RecordingError ? error.message : job.status === 'analyzing' ?
        'No se pudo analizar la reunión. Puedes consultar la transcripción.' :
        'No se pudo transcribir el audio. Vuelve a subir el archivo.';
      await update({ status: 'failed', message });
    } else {
      await update({ wake_at: new Date(Date.now() + 30000 * job.attempts).toISOString() });
    }
  }
  return true;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const env = process.env;
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key || !env.VITE_SUPABASE_URL || !env.DEEPGRAM_API_KEY || !env.OPENROUTER_API_KEY) {
    return res.status(503).json({ error: 'Falta configurar el procesamiento de reuniones en Vercel.' });
  }
  if (req.method === 'GET') return res.status(200).json({ ready: true });
  if (req.method !== 'POST') return res.status(405).end();
  const { id, ticket } = req.body ?? {};
  if (!uuid.test(id) || !uuid.test(ticket)) return res.status(403).end();
  try {
    const db = createClient(env.VITE_SUPABASE_URL, key, { auth: { persistSession:false, autoRefreshToken:false } });
    return res.status(await runJob(db,id,ticket,env) ? 204 : 403).end();
  } catch {
    // The durable lease expires even when the process is killed mid-request.
    return res.status(503).end();
  }
}
