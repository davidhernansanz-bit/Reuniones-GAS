import { beginRecording, queueRecording, uploadRecordingPart } from './store.js';

export const uploads = new Map();
const warn = event => {
  event.preventDefault();
  event.returnValue = true;
};

export async function verifyRecordingServer() {
  const response = await fetch('/api/recording-worker', { cache:'no-store' }).catch(() => null);
  if (!response?.ok || !(await response.json().catch(() => null))?.ready) {
    throw Object.assign(new Error(), { userMessage: 'El servidor de grabaciones no está disponible. Comprueba SUPABASE_SERVICE_ROLE_KEY en Vercel.' });
  }
}

export function mountRecording(form) {
  const file = form.querySelector('[data-recording]');
  if (!file) return;
  const submit = form.querySelector('[type=submit]');
  const voice = form.querySelector('[data-voice]');
  const clear = form.querySelector('[data-remove-file]');
  const update = () => {
    const selected = file.files[0];
    voice.hidden = Boolean(selected);
    clear.hidden = !selected;
    form.querySelector('[data-filename]').textContent = selected?.name ?? '';
    submit.textContent = selected ? 'Guardar y procesar' : 'Guardar reunión';
  };
  file.addEventListener('change', update);
  clear.addEventListener('click', () => { file.value = ''; update(); });
  // Keep the quick dictation and full recording paths mutually exclusive.
  voice.addEventListener('toggle', () => {
    if (voice.open) form.querySelector('[data-full]').open = false;
  });
  form.querySelector('[data-full]').addEventListener('toggle', event => {
    if (event.target.open) voice.open = false;
  });
}

function nextPart(worker, message) {
  return new Promise((resolve, reject) => {
    worker.onerror = () => reject(new Error('No se pudo preparar la grabación.'));
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
    worker.postMessage(message);
  });
}

export async function uploadRecording(meetingId, file, refresh) {
  if (uploads.has(meetingId)) throw new Error('Ya hay una subida en curso.');
  const worker = new Worker(new URL('./recording-upload-worker.js', import.meta.url), { type: 'module' });
  const entry = { label: 'Extrayendo el audio…' };
  uploads.set(meetingId, entry);
  window.addEventListener('beforeunload', warn);
  refresh();
  let total = 0;
  try {
    let part = await nextPart(worker, { file });
    entry.id = await beginRecording(meetingId);
    while (!part.done) {
      entry.label = 'Subiendo audio · Parte ' + (total + 1);
      refresh();
      if (total >= 160) throw new Error('El audio es demasiado grande. Prueba con MP3 o M4A.');
      await uploadRecordingPart(entry.id, total, part.buffer, part.type);
      total++;
      entry.label = part.duration > 0 ? 'Audio subido · ' + Math.min(99, Math.floor(part.seconds / part.duration * 100)) + ' %' : 'Preparando la siguiente parte…';
      refresh();
      part = await nextPart(worker, {});
    }
    await queueRecording(entry.id, total);
  } catch (error) {
    if (entry.id) await queueRecording(entry.id, 0).catch(() => {});
    throw error;
  } finally {
    worker.terminate();
    uploads.delete(meetingId);
    if (!uploads.size) window.removeEventListener('beforeunload', warn);
    refresh();
  }
}

export function recordingLabel(job) {
  return ({
    uploading: 'Subida sin terminar',
    transcribing: 'Transcribiendo · Parte ' + (job.processed + 1) + ' de ' + job.total,
    analyzing: 'Analizando acuerdos y tareas…',
    completed: 'Resumen guardado',
    review: 'Resumen para revisar',
    failed: 'No se pudo procesar',
  })[job.status];
}
