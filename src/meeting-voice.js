import { dateFromToday } from './demo.js';
import { processMeetingVoice } from './store.js';

const maxSeconds = 90;
const sampleRate = 16_000;

async function toWavBase64(blob) {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  const OfflineAudioContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!AudioContext || !OfflineAudioContext) throw new Error('Este navegador no puede preparar audio.');
  if (blob.size > 15_000_000) throw new Error('El archivo de audio pesa más de 15 MB.');

  const audioContext = new AudioContext();
  let decoded;
  try {
    decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
  } catch {
    throw new Error('No se pudo leer el audio. Prueba con WAV, MP3 o una grabación nueva.');
  } finally {
    await audioContext.close();
  }
  if (decoded.duration > maxSeconds + 0.3) throw new Error('La nota puede durar como máximo 90 segundos.');

  const context = new OfflineAudioContext(1, Math.min(maxSeconds * sampleRate, Math.ceil(decoded.duration * sampleRate)), sampleRate);
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start();
  const pcm = (await context.startRendering()).getChannelData(0);

  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  function label(at, value) {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  }
  label(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  label(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const sample = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('No se pudo preparar el audio.'));
    reader.readAsDataURL(new Blob([buffer], { type: 'audio/wav' }));
  });
}

export function mountMeetingVoice(form, applyDraft) {
  const section = form.querySelector('[data-voice]');
  const record = section.querySelector('[data-record]');
  if (!record) return () => {};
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

  function setFeedback(message, error = false) {
    feedback.textContent = message;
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
    processed = false;
    if (playbackUrl) URL.revokeObjectURL(playbackUrl);
    playbackUrl = URL.createObjectURL(blob);
    playback.src = playbackUrl;
    playback.hidden = false;
    process.disabled = false;
    recordText.textContent = 'Grabar de nuevo';
    setFeedback('Audio listo para procesar.');
  }

  record.addEventListener('click', async () => {
    if (recorder?.state === 'recording') {
      recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setFeedback('Tu navegador no puede grabar aquí. Puedes adjuntar un audio.', true);
      return;
    }
    record.disabled = true;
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
        file.disabled = false;
        submit.disabled = false;
        if (chunks.length) setAudio(new Blob(chunks, { type: recorder.mimeType }));
        else {
          recordText.textContent = 'Grabar audio';
          process.disabled = !blob || processed;
          setFeedback('La grabación está vacía.', true);
        }
      }, { once: true });
      recorder.start();
      file.disabled = true;
      submit.disabled = true;
      process.disabled = true;
      recordText.textContent = 'Detener grabación';
      const started = Date.now();
      const elapsed = () => setFeedback('Grabando · ' + Math.floor((Date.now() - started) / 1000) + ' s / 90 s');
      elapsed();
      clock = setInterval(elapsed, 500);
      stopTimer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, maxSeconds * 1000);
    } catch {
      releaseRecording();
      setFeedback('No se pudo abrir el micrófono. Revisa el permiso del navegador o adjunta un audio.', true);
    } finally {
      record.disabled = false;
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
    if (!date.reportValidity()) return;
    const meetingDate = date.value;
    const companyId = form.elements.company_id.value;
    const companyName = form.elements.company_name?.value;
    process.disabled = record.disabled = file.disabled = submit.disabled = true;
    setFeedback('Transcribiendo y extrayendo acuerdos…');
    try {
      const audio = await toWavBase64(blob);
      if (signal.aborted) return;
      const result = await processMeetingVoice({
        audio, meeting_id: form.dataset.id || null, meeting_date: meetingDate, dictated_date: dateFromToday(),
      }, signal);
      if (signal.aborted) return;
      processed = true;
      submit.disabled = false;
      const review = applyDraft(result, { meetingDate, companyId, companyName });
      if (review || !form.reportValidity()) {
        setFeedback(review || 'Completa los datos de la reunión y pulsa Guardar reunión.', true);
      } else {
        setFeedback('Transcripción lista. Guardando reunión…');
        form.requestSubmit();
      }
    } catch (error) {
      if (!signal.aborted) setFeedback(error.message || 'No se pudo procesar la nota.', true);
    } finally {
      if (!signal.aborted) {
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
