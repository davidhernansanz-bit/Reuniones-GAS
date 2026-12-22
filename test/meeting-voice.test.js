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
      tasks: [{ title: 'Hablar con el cliente', due_date: '2026-01-23' }],
      actions: [{ type: 'proposal', notes: 'Propuesta enviada' }],
    }));
  });
  assert.equal(result.code, 200);
  assert.deepEqual(destinations, ['test.supabase.co', 'api.deepgram.com', 'openrouter.ai']);
  assert.equal(result.value.draft.tasks[0].due_date, '2026-01-23');
  assert.equal(result.value.draft.actions[0].date, '2026-01-21');
  assert.equal(result.value.draft.review, '');
});

test('creates an internal reminder without attributing an invalid date to the customer', async t => {
  const reply = async url => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    if (url.startsWith('https://api.deepgram.com/')) return transcription(transcript);
    return completion(JSON.stringify({ notes: "Acordaron revisar la propuesta.", result: "followup", tasks: [{ title: "Contactar", due_date: "2026-02-31" }] }));
  };
  const draft = await request(t, reply);
  assert.equal(draft.value.draft.tasks[0].due_date, body.dictated_date);
  assert.match(draft.value.draft.tasks[0].notes, /Sin fecha acordada/);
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

async function classify(t, speech, output) {
  const context = { company: 'Empresa', contact: 'Eva', seller: 'Luis', service: 'B2B', sent: ['proposal'], secret: 'private' };
  const response = await request(t, async (url, opts) => {
    if (url.includes('.supabase.co/')) return Response.json(true);
    if (url.startsWith('https://api.deepgram.com/')) return transcription(speech);
    const payload = JSON.parse(opts.body);
    const input = JSON.parse(payload.messages[1].content);
    assert.equal(payload.reasoning.effort, 'high');
    assert.equal(input.context.contact, 'Eva');
    assert.equal(input.context.company, 'Empresa');
    assert.equal(input.context.secret, undefined);
    assert.deepEqual(input.context.sent, ['proposal']);
    return completion(JSON.stringify({ notes: 'Reunión con Eva.', ...output }));
  }, { body: { ...body, meeting_date: '2025-12-01', context } });
  assert.equal(response.code, 200);
  assert.ok(response.value.draft);
  return response.value.draft;
}

test('resolves multiple reminders from local dictation date and ignores empty actions', async t => {
  const draft = await classify(t, 'Enviar el borrador y retomar el martes que viene.', {
    result:'deferred', tasks:[
      { title:'Enviar borrador', in_days:0, notes:'Con condiciones de pago' },
      { title:'Retomar', next_weekday:2, next_week:true },
      { title:'Revisar en una semana', in_days:7 },
      { title:'Retomar en mayo', month:'2027-05' },
    ], actions:[{type:'note', notes:'Reunión celebrada'}, {type:'email', notes:''}],
  });
  assert.deepEqual(draft.tasks.map(row => row.due_date), ['2026-01-21','2026-01-27','2026-01-28','2027-05-03']);
  assert.equal(draft.tasks[0].notes,'Con condiciones de pago');
  assert.match(draft.tasks[3].notes, /interno/);
  assert.deepEqual(draft.actions, []);
  assert.equal(draft.review,'');
});

test('accepts verbal agreements and independent sent documents', async t => {
  const draft = await classify(t, 'Acepta la propuesta. Ya envié propuesta y borrador.', {
    result:'provisional', actions:[{type:'proposal',notes:'Oferta a Eva'},{type:'draft',notes:'Borrador a Eva'}],
  });
  assert.equal(draft.result,'provisional');
  assert.deepEqual(draft.actions.map(row=>row.type),['proposal','draft']);
  assert.equal(draft.review,'');
});

test('a signed contract counts as won', async t => {
  const draft = await classify(t, 'Ya hemos firmado el contrato.', {result:'won', signature_quote:'hemos firmado el contrato'});
  assert.equal(draft.result,'won');
});

test('guards against closing sales with unsubstantiated signatures', async t => {
  const draft = await classify(t, 'Nos ha dicho que sí.', {result:'won', signature_quote:'ya hemos firmado'});
  assert.equal(draft.result,null);
  assert.ok(draft.review);
});

test('a negation immediately outside the signature quote still prevents a win', async t => {
  const draft = await classify(t, 'Todavía no hemos firmado el contrato.', {result:'won', signature_quote:'hemos firmado el contrato'});
  assert.equal(draft.result,null);
});

test('accepts a signed contract with an accented Spanish verb', async t => {
  const draft = await classify(t, 'Eva firmó ayer.', {result:'won', signature_quote:'Eva firmó ayer'});
  assert.equal(draft.result,'won');
});

test('verbal confirmation is not a signature', async t => {
  const draft = await classify(t, 'Eva confirmó ayer.', {result:'won', signature_quote:'Eva confirmó ayer'});
  assert.equal(draft.result,null);
});

test('rejects invalid MP3 headers before charging quota', async t => {
  let calls = 0;
  const response = await request(t, async () => { calls++; }, {body: {...body, format:'mp3', audio:Buffer.alloc(144).toString('base64')}});
  assert.equal(response.code,400);
  assert.equal(calls,0);
});
