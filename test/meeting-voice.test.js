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

async function request(t, upstream, overrides = {}, environment = {}) {
  t.mock.method(globalThis, 'fetch', upstream);
  const variables = {
    DEEPGRAM_API_KEY: 'test-deepgram-secret',
    OPENROUTER_API_KEY: 'test-openrouter-secret',
    VITE_SUPABASE_URL: 'https://test.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable',
    ...environment,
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
const transcription = value => Response.json({ results: { channels: [{ alternatives: [{ transcript: value }] }] } });

test('transcribes WAV with Deepgram Nova-3, then sends only the transcript to DeepSeek', async t => {
  const destinations = [];
  const result = await request(t, async (url, opts) => {
    destinations.push(new URL(url).hostname);
    if (url.includes('.supabase.co/')) {
      assert.equal(opts.headers.Authorization, 'Bearer test.auth');
      assert.equal(JSON.parse(opts.body).p_meeting_id, body.meeting_id);
      return Response.json(true);
    }
    if (url.startsWith('https://api.deepgram.com/')) {
      assert.equal(url, 'https://api.deepgram.com/v1/listen?smart_format=true&language=es&model=nova-3');
      assert.equal(opts.method, 'POST');
      assert.equal(opts.headers.Authorization, 'Token test-deepgram-secret');
      assert.equal(opts.headers['Content-Type'], 'audio/wav');
      assert.deepEqual(opts.body, Buffer.from(body.audio, 'base64'));
      return transcription(transcript);
    }
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(opts.headers.Authorization, 'Bearer test-openrouter-secret');
    const payload = JSON.parse(opts.body);
    assert.equal(payload.model, 'deepseek/deepseek-v4.1-flash-1214');
    assert.deepEqual(payload.messages.map(({ role }) => role), ['system', 'user']);
    assert.deepEqual(JSON.parse(payload.messages[1].content), {
      transcript, meeting_date: body.meeting_date, dictated_date: body.dictated_date,
    });
    assert.equal(payload.messages.every(({ content }) => typeof content === 'string'), true);
    assert.equal(opts.body.includes(body.audio), false);
    return completion(JSON.stringify({
      result: 'followup', notes: 'El cliente hablará con su socio el 22.',
      task: { title: 'Hablar con el cliente', due_date: '2026-01-23' },
      action: { type: 'proposal', notes: 'Propuesta enviada' },
    }));
  });
  assert.equal(result.code, 200);
  assert.deepEqual(destinations, ['test.supabase.co', 'api.deepgram.com', 'openrouter.ai']);
  assert.equal(result.value.draft.task.due_date, '2026-01-23');
  assert.equal(result.value.draft.action.date, '2026-01-21');
  assert.equal(result.value.draft.review, '');
});

test('requires review for invalid dates', async t => {
  const reply = async url => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    if (url.startsWith('https://api.deepgram.com/')) return transcription(transcript);
    return completion('{\"notes\":\"Acordaron revisar la propuesta.\",\"result\":\"followup\",\"task\":{\"title\":\"Contactar\",\"due_date\":\"2026-02-31\"}}');
  };
  const draft = await request(t, reply);
  assert.equal(draft.value.draft.task.due_date, null);
  assert.match(draft.value.draft.review, /fecha límite/);
});

test('returns the transcript for manual review when DeepSeek fails', async t => {
  const result = await request(t, async url => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    if (url.startsWith('https://api.deepgram.com/')) return transcription(transcript);
    return new Response(null, { status: 404 });
  });
  assert.equal(result.code, 200);
  assert.equal(result.value.transcript, transcript);
  assert.equal(result.value.draft, null);
  assert.match(result.value.warning, /DeepSeek/);
});

test('skips classification when Deepgram detects no speech', async t => {
  const result = await request(t, async url => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    assert.match(url, /^https:\/\/api\.deepgram\.com\//);
    return transcription(' ');
  });
  assert.equal(result.code, 422);
  assert.match(result.value.error, /No se detectó voz/);
});

test('reports Deepgram credential failures without calling OpenRouter', async t => {
  const result = await request(t, async url => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    assert.match(url, /^https:\/\/api\.deepgram\.com\//);
    return new Response(null, { status: 401 });
  });
  assert.equal(result.code, 502);
  assert.match(result.value.error, /Deepgram rechazó la clave/);
});

test('checks the Deepgram key before consuming quota', async t => {
  let calls = 0;
  const result = await request(t, async () => { calls++; }, {}, { DEEPGRAM_API_KEY: '' });
  assert.equal(result.code, 503);
  assert.match(result.value.error, /DEEPGRAM_API_KEY/);
  assert.equal(calls, 0);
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
