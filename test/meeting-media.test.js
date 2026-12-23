import test from 'node:test';
import assert from 'node:assert/strict';
import { mountRecording, selectedRecording } from '../src/meeting-media.js';

function setup() {
  const elements = new Map();
  const element = selector => {
    if (!elements.has(selector)) elements.set(selector, Object.assign(new EventTarget(), { disabled: false }));
    return elements.get(selector);
  };
  const form = { querySelector: element };
  const controls = mountRecording(form);
  return { form, controls, element, file: element('[data-recording]') };
}

test('an attached quick note does not block the full file picker or get queued by mistake', () => {
  const { form, controls, element, file } = setup();
  const note = new File(['note'], 'note.webm');
  controls.setNote(note);
  assert.ok(!file.disabled);
  assert.equal(selectedRecording(form), undefined);
  const video = new File(['video'], 'meeting.mp4');
  file.files = [video];
  file.dispatchEvent(new Event('change'));
  assert.equal(selectedRecording(form), video);
  assert.equal(element('[data-voice]').hidden, true);
  assert.equal(element('[type=submit]').textContent, 'Guardar y procesar');

  element('[data-remove-file]').dispatchEvent(new Event('click'));
  assert.equal(selectedRecording(form), undefined);
  assert.equal(element('[data-voice]').hidden, false);
  assert.equal(element('[data-reuse-note]').hidden, false);
  element('[data-reuse-note]').dispatchEvent(new Event('click'));
  assert.equal(selectedRecording(form), note);
  assert.equal(element('[data-filename]').textContent, note.name);
});

test('the full picker unlocks when recording or processing ends even if the quick note remains', () => {
  const { form, controls, file, element } = setup();
  controls.setNote(new Blob(['voice']));
  controls.setBusy('Grabando');
  assert.equal(file.disabled, true);
  assert.equal(element('[data-upload-hint]').textContent, 'Grabando');
  assert.equal(element('[data-reuse-note]').hidden, true);
  controls.setBusy();
  assert.equal(file.disabled, false);
  assert.equal(element('[data-upload-hint]').textContent, '');
  assert.equal(element('[data-reuse-note]').hidden, false);
  controls.setNote(null);
  assert.equal(element('[data-reuse-note]').hidden, true);
  assert.equal(selectedRecording(form), undefined);
});
