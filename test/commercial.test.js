import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pipelineRecords, stages } from '../src/pipeline.js';
import { sentDocuments, taskGroup, suggestedDocuments } from '../src/commercial.js';

const today = '2026-01-21';

test('pipeline shows four stages, hides dormant clients and reopens on a new appointment', () => {
  const ids = ['lost','no_agreement','deferred','no_show','followup','provisional','won'];
  const companies = [...ids,'new'].map(id => ({id}));
  const meetings = ids.map(result => ({id:result, company_id:result, status:'held', result, date:today}));
  const records = () => pipelineRecords({companies, meetings, tasks:[]},today);
  assert.deepEqual(stages.map(stage=>stage.id),['scheduled','followup','provisional','won']);
  assert.deepEqual(records().map(row=>row.company.id),['followup','provisional','won']);
  meetings.push({id:'rebooked',company_id:'no_show',status:'scheduled',date:'2026-01-22'});
  assert.equal(records().find(row=>row.company.id==='no_show').stage, 'scheduled');
});

test('tasks for today include overdue work and exclude future or completed items', () => {
  assert.deepEqual(['2026-01-20',today,'2026-01-22'].map(due_date => taskGroup({due_date},today)),['open','open','upcoming']);
  assert.equal(taskGroup({due_date:today,completed_at:today},today),'completed');
});

test('sending two documents leaves the final contract outstanding and corrections keep history', () => {
  const actions=['proposal','draft','contract'].map(type=>({type,date:today}));
  assert.deepEqual(Object.keys(sentDocuments(actions)),['proposal','draft']);
  assert.deepEqual(suggestedDocuments('Enviar propuesta y borrador al cliente'),['proposal','draft']);
  assert.deepEqual(suggestedDocuments('Revisar propuesta'),[]);
  actions.push({type:'draft_reset',date:'2026-01-22'});
  assert.deepEqual(Object.keys(sentDocuments(actions)),['proposal']);
});

test('complete pipeline keeps dormant results and canceled-only histories separate from archived clients', () => {
  const ids = ['deferred','lost','no_show','no_agreement','followup'];
  const companies = [...ids,'canceled','new'].map(id => ({id}));
  const meetings = ids.map(result => ({id:result, company_id:result, status:'held', result, date:today}));
  meetings.push({id:'c', company_id:'canceled', status:'canceled', date:today});
  const list = view => pipelineRecords({companies, meetings, tasks:[]},today,view);
  assert.deepEqual(list('complete').map(row=>row.stage), [...ids,'canceled']);
  companies[4].archived_at = today;
  companies.at(-1).archived_at = today;
  assert.deepEqual(list('active'),[]);
  assert.deepEqual(list('archived').map(row=>row.company.id),['followup','new']);
  assert.ok(list('archived').every(row=>!row.needsNextStep));
  assert.ok(list('complete').every(row=>!row.company.archived_at));
  companies[4].archived_at = null;
  assert.equal(list('active')[0].stage,'followup');
  meetings.push({id:'rebooked', company_id:'no_show', status:'scheduled', date:'2026-01-22'});
  const rebooked = list('complete').filter(row=>row.company.id==='no_show');
  assert.equal(rebooked.length,1);
  assert.equal(rebooked[0].stage,'scheduled');
  assert.equal(rebooked[0].lastMeeting.result,'no_show');
});
