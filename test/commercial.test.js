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
