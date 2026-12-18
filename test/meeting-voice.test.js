import assert from 'node:assert/strict';
import { test } from 'node:test';
import handler from '../api/meeting-voice.js';

function audio() {
  const pcm = Buffer.alloc(46);
  pcm.write('RIFF', 0);
  pcm.writeUInt32LE(38, 4);
  pcm.write('WAVEfmt ', 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(16000, 24);
  pcm.writeUInt32LE(32000, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36);
  pcm.writeUInt32LE(2, 40);
  return pcm.toString('base64');
}

const body = {
  meeting_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  meeting_date: '2026-01-21',
  dictated_date: '2026-01-21',
  audio: audio(),
};

async function request(t, upstream, overrides = {}) {
  t.mock.method(globalThis, 'fetch', upstream);
  const variables = {
    OPENROUTER_API_KEY: 'test-secret',
    OPENROUTER_TRANSCRIPTION_MODEL: 'google/gemini-2.5-flash',
    VITE_SUPABASE_URL: 'https://test.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable',
  };
  const previous = Object.fromEntries(Object.keys(variables).map(name => [name, process.env[name]]));
  Object.assign(process.env, variables);
  const result = {};
  const res = {
    setHeader() {},
    status(code) { result.code = code; return this; },
    json(value) { result.value = value; return this; },
  };
  try {
    await handler({ method: 'POST', headers: { authorization: 'Bearer test.auth' }, body, ...overrides }, res);
    return result;
  } finally {
    for (const name of Object.keys(variables)) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
}

const completion = content => Response.json({ choices: [{ message: { content } }] });
const transcript = 'Ya envié la propuesta. Se reúne con su socio el día 22. Volvemos a hablar el día 23.';

test('uses the chosen model and keeps the commercial follow-up date', async t => {
  const models = [];
  const result = await request(t, async (url, opts) => {
    const payload = JSON.parse(opts.body);
    if (url.includes('.supabase.co/')) {
      assert.equal(opts.headers.Authorization, 'Bearer test.auth');
      assert.equal(payload.p_meeting_id, body.meeting_id);
      return Response.json(true);
    }
    assert.equal(opts.headers.Authorization, 'Bearer test-secret');
    models.push(payload.model);
    if (models.length === 1) {
      assert.deepEqual(payload.messages[0].content[1].input_audio, { data: body.audio, format: 'wav' });
      return completion(transcript);
    }
    assert.equal(JSON.parse(payload.messages[1].content).transcript, transcript);
    return completion(JSON.stringify({
      result: 'followup', notes: 'El cliente hablará con su socio el 22.',
      task: { title: 'Hablar con el cliente', due_date: '2026-01-23' },
      action: { type: 'proposal', notes: 'Propuesta enviada' },
    }));
  });
  assert.equal(result.code, 200);
  assert.deepEqual(models, ['google/gemini-2.5-flash', 'deepseek/deepseek-v4.1-flash-1214']);
  assert.equal(result.value.draft.task.due_date, '2026-01-23');
  assert.equal(result.value.draft.action.date, '2026-01-21');
  assert.equal(result.value.draft.review, '');
});

test('requires review for invalid dates', async t => {
  const reply = async (url, opts) => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    const { model } = JSON.parse(opts.body);
    if (model.includes('gemini')) return completion(transcript);
    return completion('{\"notes\":\"Acordaron revisar la propuesta.\",\"result\":\"followup\",\"task\":{\"title\":\"Contactar\",\"due_date\":\"2026-02-31\"}}');
  };
  const draft = await request(t, reply);
  assert.equal(draft.value.draft.task.due_date, null);
  assert.match(draft.value.draft.review, /fecha límite/);
});

test('returns the transcript for manual review when DeepSeek fails', async t => {
  const result = await request(t, async (url, opts) => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    if (JSON.parse(opts.body).model.includes('gemini')) return completion(transcript);
    return new Response(null, { status: 404 });
  });
  assert.equal(result.code, 200);
  assert.equal(result.value.transcript, transcript);
  assert.equal(result.value.draft, null);
  assert.match(result.value.warning, /DeepSeek/);
});

test('never calls the model when quota is exhausted', async t => {
  const result = await request(t, async url => {
    assert.match(url, /supabase\.co/);
    return Response.json(false);
  });
  assert.equal(result.code, 429);
});

test('rejects unauthenticated and malformed input before upstream calls', async t => {
  let calls = 0;
  const upstream = async () => { calls++; };
  assert.equal((await request(t, upstream, { headers: {} })).code, 401);
  assert.equal((await request(t, upstream, { body: { ...body, audio: 'Zm9v' } })).code, 400);
  assert.equal(calls, 0);
});
