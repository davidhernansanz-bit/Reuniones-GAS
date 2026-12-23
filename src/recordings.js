import { beginRecording, queueRecording, uploadRecordingPart } from './store.js';

export const uploads = new Map();
const warn = event => {
  event.preventDefault();
  event.returnValue = true;
};

export async function verifyRecordingServer() {
  const response = await fetch('/api/recording-worker', {
    cache: 'no-store', signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  const info = response && await response.json().catch(() => null);
  if (response?.ok && info?.ready === true) return;

  let message = 'No se pudo contactar con el servidor de grabaciones. Comprueba tu conexión y vuelve a intentarlo.';
  if (response) {
    if (response.status === 401 || response.status === 403) {
      message = 'Vercel ha bloqueado el acceso al servidor de grabaciones. Revisa la protección del despliegue.';
    } else if (response.status === 404 || response.ok) {
      message = 'Este despliegue no incluye el servidor de grabaciones. Revisa /api/recording-worker en Vercel.';
    } else {
      message = typeof info?.error === 'string' ? info.error :
        `El servidor de grabaciones devolvió HTTP ${response.status}. Revisa los registros de Vercel.`;
    }
  }
  throw Object.assign(new Error(message), { userMessage: message + ' El archivo sigue seleccionado. Puedes volver a pulsar Guardar y procesar.' });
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
  const entry = { status: 'uploading', upload: 0, label: 'Extrayendo el audio…' };
  uploads.set(meetingId, entry);
  window.addEventListener('beforeunload', warn);
  refresh();
  let total = 0;
  try {
    let part = await nextPart(worker, { file });
    entry.id = await beginRecording(meetingId);
    let seconds = 0;
    while (!part.done) {
      if (total >= 160) throw new Error('El audio es demasiado grande. Prueba con MP3 o M4A.');
      const report = ratio => {
        const uploaded = seconds + (part.seconds - seconds) * ratio;
        entry.upload = part.duration > 0 ? Math.min(1, uploaded / part.duration) : 0;
        const label = 'Subiendo audio · Parte ' + (total + 1) + ' · ' + Math.min(99, Math.floor(entry.upload * 100)) + ' % subido';
        if (label === entry.label) return;
        entry.label = label;
        refresh();
      };
      report(0);
      await uploadRecordingPart(entry.id, total, part.buffer, part.type, report);
      report(1);
      seconds = part.seconds;
      total++;
      part = await nextPart(worker, {});
    }
    entry.label = 'Preparando la transcripción…';
    refresh();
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
    transcribing: 'Transcribiendo · Parte ' + Math.min(job.processed + 1, job.total) + ' de ' + job.total,
    analyzing: 'Analizando acuerdos y tareas…',
    completed: 'Resumen guardado',
    review: 'Resumen para revisar',
    failed: 'No se pudo procesar',
  })[job.status];
}
