import { mountRecording } from './meeting-media.js';
import { progressBar } from './progress.js';
import { dateFromToday } from './demo.js';
import { processMeetingVoice } from './store.js';

const maxSeconds = 600;
const sampleRate = 16_000;

async function toMp3Base64(blob, signal, progress) {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  const OfflineAudioContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!AudioContext || !OfflineAudioContext) throw new Error('Este navegador no puede preparar audio.');
  if (blob.size > 65_000_000) throw new Error('Para archivos de más de 65 MB, abre Reunión completa y pulsa «Usar audio de la nota».');

  const audioContext = new AudioContext({ sampleRate });
  let decoded;
  try {
    decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
  } catch {
    throw new Error('No se pudo leer el audio. Prueba con WAV, MP3 o una grabación nueva.');
  } finally {
    await audioContext.close();
  }
  if (decoded.duration > maxSeconds + 0.3) throw new Error('Para más de 10 minutos, abre Reunión completa y pulsa «Usar audio de la nota».');

  const context = new OfflineAudioContext(1, Math.min(maxSeconds * sampleRate, Math.ceil(decoded.duration * sampleRate)), sampleRate);
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start();
  const pcm = (await context.startRendering()).getChannelData(0);

  signal.throwIfAborted();
  const worker = new Worker(new URL('./audio-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    worker.onmessage = ({ data }) => typeof data === 'number' ? progress(data) : resolve(data);
    worker.onerror = () => reject(new Error('No se pudo comprimir la nota de voz.'));
    worker.postMessage(pcm, [pcm.buffer]);
  }).finally(() => worker.terminate());
}

export function mountMeetingVoice(form, voiceContext, applyDraft) {
  const section = form.querySelector('[data-voice]');
  const record = section.querySelector('[data-record]');
  if (!record) return () => {};
  const recording = mountRecording(form);
  const clear = section.querySelector('[data-clear-quick]');
  const recordText = record.querySelector('span');
  const file = section.querySelector('input[type="file"]');
  const playback = section.querySelector('audio');
  const process = section.querySelector('[data-process-voice]');
  const feedback = section.querySelector('[role="status"]');
  const submit = form.querySelector('button[type="submit"]');
  const controller = new AbortController();
  const { signal } = controller;

  let stream;
  let recorder;
  let stopTimer;
  let clock;
  let blob;
  let playbackUrl;
  let processed = false;

  function setFeedback(message, error = false, percent = null) {
    feedback.textContent = message;
    if (percent != null) feedback.insertAdjacentHTML('beforeend', progressBar(percent));
    feedback.classList.toggle('voice-error', error);
  }

  function releaseRecording() {
    clearInterval(clock);
    clearTimeout(stopTimer);
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
  }

  function setAudio(next) {
    blob = next;
    recording.setNote(blob);
    processed = false;
    if (playbackUrl) URL.revokeObjectURL(playbackUrl);
    playbackUrl = URL.createObjectURL(blob);
    playback.src = playbackUrl;
    playback.hidden = clear.hidden = false;
    process.disabled = false;
    recordText.textContent = 'Grabar de nuevo';
    setFeedback('Audio listo para procesar.');
  }

  clear.addEventListener('click', () => {
    if (submit.disabled || stream || processed) return;
    blob = null;
    playback.pause();
    playback.removeAttribute('src');
    URL.revokeObjectURL(playbackUrl);
    playbackUrl = null;
    playback.hidden = clear.hidden = process.disabled = true;
    recording.setNote(null);
    recordText.textContent = 'Grabar audio';
    setFeedback('');
  });

  record.addEventListener('click', async () => {
    if (recorder?.state === 'recording') {
      recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setFeedback('Tu navegador no puede grabar aquí. Puedes adjuntar un audio.', true);
      return;
    }
    record.disabled = file.disabled = process.disabled = submit.disabled = true;
    recording.setBusy('Responde a la solicitud de acceso al micrófono para continuar.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) {
        releaseRecording();
        return;
      }
      recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
      recorder.addEventListener('stop', () => {
        releaseRecording();
        if (signal.aborted) return;
        file.disabled = submit.disabled = false;
        recording.setBusy();
        if (chunks.length) setAudio(new Blob(chunks, { type: recorder.mimeType }));
        else {
          recordText.textContent = 'Grabar audio';
          process.disabled = !blob || processed;
          setFeedback('La grabación está vacía.', true);
        }
      }, { once: true });
      recorder.start();
      recording.setBusy('Detén la grabación en Nota de voz rápida para elegir un archivo.');
      recordText.textContent = 'Detener grabación';
      const started = Date.now();
      const elapsed = () => {
        const seconds = Math.floor((Date.now() - started) / 1000);
        setFeedback('Grabando · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + ' / 10:00');
      };
      elapsed();
      clock = setInterval(elapsed, 500);
      stopTimer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, maxSeconds * 1000);
    } catch {
      releaseRecording();
      setFeedback('No se pudo abrir el micrófono. Revisa el permiso del navegador o adjunta un audio.', true);
    } finally {
      record.disabled = false;
      if (!stream) {
        file.disabled = submit.disabled = false;
        process.disabled = !blob || processed;
        recording.setBusy();
      }
    }
  });

  file.addEventListener('change', () => {
    const selected = file.files?.[0];
    if (selected) setAudio(selected);
    file.value = '';
  });

  process.addEventListener('click', async () => {
    if (!blob || processed || submit.disabled) return;
    const date = form.elements.date;
    if (form.querySelector('[data-company-search]')?.reportValidity() === false) return;
    if (!date.reportValidity() || !form.elements.company_id.reportValidity() ||
        !form.elements.member_id.reportValidity() || (form.elements.company_name && !form.elements.company_name.reportValidity())) return;
    const context = voiceContext(form);
    const dictatedDate = dateFromToday();
    const meetingDate = date.value;
    const companyId = form.elements.company_id.value;
    const companyName = form.elements.company_name?.value;
    process.disabled = record.disabled = file.disabled = submit.disabled = true;
    recording.setBusy('Espera a que termine el procesamiento de la nota de voz.');
    setFeedback('Preparando audio…', false, 0);
    try {
      const audio = await toMp3Base64(blob, signal, value => setFeedback('Comprimiendo audio…', false, value));
      if (signal.aborted) return;
      setFeedback('Transcribiendo y extrayendo acuerdos…', false, 30);
      const result = await processMeetingVoice({
        audio, format: 'mp3', context, meeting_id: form.dataset.id || null, meeting_date: meetingDate, dictated_date: dictatedDate,
      }, signal);
      if (signal.aborted) return;
      processed = true;
      recording.setNote(null);
      clear.hidden = true;
      submit.disabled = false;
      const review = applyDraft(result, { meetingDate, companyId, companyName });
      if (review || !form.reportValidity()) {
        setFeedback(review || 'Completa los datos de la reunión y pulsa Guardar reunión.', true);
      } else {
        setFeedback('Análisis completado. Guardando reunión…', false, 100);
        form.requestSubmit();
      }
    } catch (error) {
      if (!signal.aborted) setFeedback(error.message || 'No se pudo procesar la nota.', true);
    } finally {
      if (!signal.aborted) {
        recording.setBusy();
        process.disabled = processed;
        record.disabled = file.disabled = false;
        if (form.dataset.saving !== 'true') submit.disabled = false;
      }
    }
  });

  return () => {
    controller.abort();
    if (recorder?.state === 'recording') recorder.stop();
    releaseRecording();
    if (playbackUrl) URL.revokeObjectURL(playbackUrl);
  };
}
