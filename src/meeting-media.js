// Only the recording explicitly chosen in the full meeting panel is queued.
// A quick note stays available if the user cancels or removes that selection.
const recordings = new WeakMap();
export const selectedRecording = form => recordings.get(form);

export function mountRecording(form) {
  const file = form.querySelector('[data-recording]');
  if (!file) return;
  const submit = form.querySelector('[type=submit]');
  const voice = form.querySelector('[data-voice]');
  const full = form.querySelector('[data-full]');
  const clear = form.querySelector('[data-remove-file]');
  const reuse = form.querySelector('[data-reuse-note]');
  const status = form.querySelector('[data-upload-hint]');
  let note;

  function refresh() {
    const selected = recordings.get(form);
    voice.hidden = Boolean(selected);
    clear.hidden = !selected;
    reuse.hidden = !note || Boolean(selected) || file.disabled;
    form.querySelector('[data-filename]').textContent = selected ? selected.name || 'Audio de la nota de voz' : '';
    submit.textContent = selected ? 'Guardar y procesar' : 'Guardar reunión';
  }

  file.addEventListener('change', () => {
    if (!file.files[0]) return;
    recordings.set(form, file.files[0]);
    refresh();
  });
  reuse.addEventListener('click', () => {
    if (!note || file.disabled) return;
    recordings.set(form, note);
    refresh();
  });
  clear.addEventListener('click', () => {
    file.value = '';
    recordings.delete(form);
    refresh();
  });
  voice.addEventListener('toggle', () => {
    if (voice.open) full.open = false;
    else voice.querySelector('audio').pause();
  });
  full.addEventListener('toggle', () => {
    if (full.open) voice.open = false;
  });

  return {
    setNote(blob) {
      note = blob;
      refresh();
    },
    setBusy(message = '') {
      file.disabled = Boolean(message);
      status.textContent = message;
      refresh();
    },
  };
}
