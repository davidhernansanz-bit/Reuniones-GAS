// Weights describe work stages, not wall-clock time. Only finished jobs reach 100.
const fraction = value => Math.max(0, Math.min(1, value || 0));

export function recordingProgress(job) {
  switch (job.status) {
    case 'uploading':
      return job.upload == null ? null : Math.min(29, Math.floor(fraction(job.upload) * 30));
    case 'transcribing':
      return 30 + Math.floor(50 * fraction(job.processed / job.total));
    case 'analyzing':
      return 80 + Math.floor(15 * fraction(job.analysis_percent / 100));
    case 'completed':
    case 'review':
      return 100;
    default:
      return null;
  }
}

export function progressBar(percent) {
  if (percent == null) return '';
  return `<span class="processing-progress"><progress aria-label="Progreso estimado" max="100" value="${percent}"></progress>
    <b>${percent} %${percent < 100 ? ' del total estimado' : ''}</b></span>`;
}
