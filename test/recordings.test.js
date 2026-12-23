import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { runJob } from '../api/recording-worker.js';
import { analyzeRecording, transcribePart, speakerText } from '../server/recordings.js';
import { audioParts } from '../src/recording-media.js';

const env = { DEEPGRAM_API_KEY: 'test-deepgram', OPENROUTER_API_KEY: 'test-openrouter' };
const snapshot = { id: crypto.randomUUID(), company_id: crypto.randomUUID(), member_id:crypto.randomUUID(), date:'2026-01-21' };
const initial = () => ({
  id: crypto.randomUUID(), ticket: crypto.randomUUID(), lease: null, status:'transcribing',
  total:2, processed:0, transcript:'', duration:0, attempts:1, digest:'', digest_offset:0, snapshot,
});
const asr = (speech, duration = 300) => Response.json({
  metadata:{ duration }, results:{ utterances: speech.map((transcript, speaker) => ({ transcript, speaker })) },
});
const completion = content => Response.json({ choices: [{message:{content}}] });

function database(job, storage, finish) {
  // Emulate REST conditionals while using the production Supabase client, including storage paths.
  const fetch = async (target, options) => {
    const { pathname, searchParams } = new URL(target);
    const body = options.body && JSON.parse(options.body);
    if (pathname === '/rest/v1/recording_jobs') {
      assert.equal(searchParams.get('id'), 'eq.' + job.id);
      if (body.ticket === null) {
        assert.equal(searchParams.get('lease'), 'is.null');
        if (searchParams.get('ticket') !== 'eq.' + job.ticket || job.lease) return Response.json([]);
        Object.assign(job, body);
        return Response.json([job]);
      }
      assert.equal(searchParams.get('lease'), 'eq.' + job.lease);
      Object.assign(job, body);
      return new Response(null,{status:204});
    }
    if (pathname === '/rest/v1/rpc/finish_recording') {
      assert.equal(body.p_lease, job.lease);
      assert.equal(body.p_id, job.id);
      finish(body.p_draft);
      return new Response(null,{status:204});
    }
    if (pathname.startsWith('/storage/v1/')) return storage(pathname, body);
    if (pathname === '/rest/v1/companies') return Response.json({name:'Compañía',contact:'Ana'});
    if (pathname === '/rest/v1/members') return Response.json({name:'Luis'});
    if (['/rest/v1/tasks','/rest/v1/actions','/rest/v1/meetings'].includes(pathname)) return Response.json([]);
    throw new Error('Unexpected request: ' + pathname);
  };
  return createClient('https://example.supabase.co','fake-server-credential',{ global:{fetch},auth:{persistSession:false} });
}

test('worker survives distinct invocations, rejects replay, saves once and deletes only this recording', async t => {
  const job = initial();
  const id = job.id;
  const results = [];
  let removed = [];
  const db = database(job, (path, body) => {
    if (path === '/storage/v1/object/list/meeting-audio') {
      assert.equal(body.prefix,id);
      return Response.json([{name:'0'},{name:'1'}]);
    }
    if (path === '/storage/v1/object/meeting-audio') {
      removed = body.prefixes;
      return Response.json([]);
    }
    assert.equal(path, '/storage/v1/object/meeting-audio/' + id + '/' + job.processed);
    return new Response('audio-' + job.processed, {headers:{'Content-Type':'audio/mp4'}});
  }, draft=>results.push(draft));
  let modelInput;
  t.mock.method(globalThis,'fetch',async (target,options)=>{
    const url = new URL(target);
    if (url.hostname === 'api.deepgram.com') {
      assert.equal(url.searchParams.get('diarize'),'true');
      assert.equal(url.searchParams.get('language'),'es');
      assert.equal(options.headers.Authorization,'Token test-deepgram');
      assert.equal(await options.body.text(), 'audio-' + job.processed);
      return job.processed === 0 ? asr(['Propuesta enviada.', 'La reviso.']) : asr(['Hablamos en una semana.']);
    }
    assert.equal(url.hostname,'openrouter.ai');
    modelInput = JSON.parse(JSON.parse(options.body).messages[1].content);
    return completion(JSON.stringify({ result:'followup', notes:'Ana revisará la propuesta.',
      tasks:[{title:'Contactar con Ana',in_days:7}],actions:[{type:'proposal',notes:'Se envió la propuesta'}] }));
  });
  const firstTicket = job.ticket;
  const dispatch = async () => {
    job.lease = null;
    job.ticket = crypto.randomUUID();
    await runJob(db,id,job.ticket,env);
  };
  assert.equal(await runJob(db,id,firstTicket,env),true);
  assert.equal(job.processed,1);
  assert.equal(await runJob(db,id,firstTicket,env),false);
  await dispatch();
  assert.equal(job.status,'analyzing');
  await dispatch();
  assert.equal(results.length,1);
  assert.equal(results[0].tasks[0].due_date,'2026-01-28');
  assert.equal(modelInput.context.contact,'Ana');
  assert.equal(modelInput.dictated_date,snapshot.date);
  assert.match(modelInput.transcript,/Voz 2: La reviso\.\n\nParte 2\nVoz 1: Hablamos/);
  assert.doesNotMatch(JSON.stringify(modelInput),/audio-0|test-deepgram/);
  job.status='completed';
  await dispatch();
  assert.deepEqual(removed,[id+'/0',id+'/1']);
  assert.equal(job.wake_at,null);
});

test('long transcripts preserve all windows and use their combined content to classify', async t => {
  const job = { ...initial(), transcript: 'a'.repeat(120000) + 'Decisión final' };
  const windows = [];
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    const { transcript } = JSON.parse(JSON.parse(options.body).messages[1].content);
    windows.push(transcript);
    return completion(windows.length === 4 ? '{"result":"deferred","notes":"Retomar en mayo"}' : 'Tramo ' + windows.length);
  });
  while (job.digest_offset < job.transcript.length) Object.assign(job,(await analyzeRecording(job,'test',{})).progress);
  const { draft } = await analyzeRecording(job,'test',{});
  assert.equal(windows.slice(0,3).join(''),job.transcript);
  assert.match(windows[3], /Tramo 1\s+Tramo 2\s+Tramo 3/);
  assert.equal(draft.result,'deferred');
});

test('silent recordings and excess durations cannot create a meeting result', async t => {
  const job = {...initial(),total:1};
  t.mock.method(globalThis,'fetch',async ()=>asr([]));
  await assert.rejects(transcribePart(new Blob(),'test',job), /No se detectó/);
  await assert.rejects(transcribePart(new Blob(),'test',{...job,duration:10800}), /duración/);
  assert.equal(speakerText({results:{channels:[{alternatives:[{transcript:'Voz'}]}]}},1),'Parte 1\nVoz');
});

test('transient failures schedule another attempt and permanent ones stop',async () => {
  const job = initial();
  const db = database(job,()=>new Response(null,{status:503}));
  await runJob(db,job.id,job.ticket,env);
  assert.ok(Date.parse(job.wake_at)>Date.now());
  assert.equal(job.status,'transcribing');
  Object.assign(job,{ticket:crypto.randomUUID(),lease:null,attempts:3});
  await runJob(db,job.id,job.ticket,env);
  assert.equal(job.status,'failed');
});

test('media extraction rejects unreadable files', async () => {
  await assert.rejects(audioParts(new Blob(['bad media'])).next(),/audio/);
});

test('a full-length WAV is split into independently readable parts without losing samples', async () => {
  const size = 1205 * 8000 * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(size + 36,4);
  header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16);
  header.writeUInt16LE(1,20);
  header.writeUInt16LE(1,22);
  header.writeUInt32LE(8000,24);
  header.writeUInt32LE(16000,28);
  header.writeUInt16LE(2,32);
  header.writeUInt16LE(16,34);
  header.write('data',36);
  header.writeUInt32LE(size,40);
  let count = 0;
  let received = 0;
  for await (const part of audioParts(new Blob([header,Buffer.alloc(size)]))) {
    assert.equal(part.type,'audio/wav');
    const data = Buffer.from(part.buffer);
    assert.equal(data.toString('ascii',0,4),'RIFF');
    received += data.readUInt32LE(data.indexOf('data')+4);
    count++;
  }
  assert.equal(count,2);
  assert.equal(received,size);
});
