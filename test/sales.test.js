import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientRecords, dateMatches, proposalValues, proposalText, sellerIds, sellerName } from '../src/sales.js';
import { reportSheets } from '../src/export.js';
import { demoData, dateFromToday } from '../src/demo.js';

const upfront = { proposal_model: 'B2B', payment_type: 'upfront', amount: '5000', meeting_goal: '10' };

test('Upfront requires a positive total and an integer number of meetings', () => {
  const proposal = proposalValues(upfront);
  assert.equal(proposal.amount, 5000);
  assert.equal(proposal.meeting_goal, 10);
  assert.match(proposalText(proposal), /5\.000.*en total · 10 reuniones/);
  for (const meeting_goal of ['', '0', '-1', '1.5']) assert.throws(() => proposalValues({ ...upfront, meeting_goal }));
  for (const amount of ['', '0', '-1', '1.456', 'NaN']) assert.throws(() => proposalValues({ ...upfront, amount }));
});

test('Variable is a unit fee, with optional goal only for B2B. Removing a proposal clears all fields', () => {
  const variable = { ...upfront, payment_type: 'variable', amount: '35.70' };
  assert.equal(proposalValues(variable).meeting_goal, 10);
  assert.equal(proposalValues({ ...variable, meeting_goal: '' }).meeting_goal, null);
  const individual = proposalValues({ ...upfront, proposal_model: 'B2C', amount: '35.70' });
  assert.equal(individual.meeting_goal, null);
  assert.equal(individual.payment_type, 'variable');
  assert.match(proposalText(individual), /35,7.*por reunión/);
  assert.ok(Object.values(proposalValues({ ...upfront, proposal_model: '' })).every(v => v === null));
});

test('A range includes both days and excludes missing dates when filtering', () => {
  const range = { from: '2026-03-01', to: '2026-03-31' };
  for (const d of Object.values(range)) assert.ok(dateMatches(d,range));
  assert.ok(!dateMatches('2026-04-01',range));
  assert.ok(!dateMatches('2026-02-28',{from:range.from}));
  assert.ok(!dateMatches(null,range));
  assert.ok(dateMatches(null,{}));
  assert.ok(!dateMatches(null,{},true));
});

test('Last attended meeting, next appointment, owner and last proposal are independent', () => {
  const data = demoData();
  const first = data.meetings[0];
  data.companies[0].owner_id = 'alberto';
  data.meetings.push(
    { id: 'later', company_id: 'nexo', member_id: 'manuel', date: dateFromToday(), time: '19:00', status:'held', result:'no_show' },
    { id: 'new', company_id: 'nexo', member_id: 'fernando', date: dateFromToday(2), status: 'scheduled' },
    { id: 'cancel', company_id: 'nexo', member_id: 'david', date: dateFromToday(3), status: 'canceled' },
  );
  const [record] = clientRecords(data,dateFromToday());
  assert.equal(record.last,first);
  assert.equal(record.proposal,first);
  assert.equal(record.ownerId,'alberto');
  assert.equal(record.stage,'scheduled');
  assert.equal(record.next.id,'new');
  assert.equal(record.decision_date,first.decision_date);
});

test('Excel includes all participants once, filters linked rows, and uses numeric cells for prices', () => {
  const data = demoData();
  const meeting = data.meetings[2];
  meeting.participant_ids = ['manuel','manuel',meeting.member_id];
  meeting.notes = '=1+2';
  assert.deepEqual(sellerIds(meeting),[meeting.member_id,'manuel']);
  assert.equal(sellerName(data.members[1]),'Alberto Castillo (Manager)');
  const sheets = reportSheets(data,[meeting],false);
  assert.deepEqual(sheets.map(s => s.sheet),['Reuniones','Gestiones','Tareas']);
  for (const sheet of sheets) {
    assert.equal(sheet.data.length,2);
    assert.equal(sheet.data[1][0].value,'Vertex Solutions');
    assert.equal(sheet.autoFilter.to.column, sheet.data[0].length);
  }
  const [header,row] = sheets[0].data;
  const cell = title => row[header.findIndex(c=>c.value===title)];
  assert.equal(cell('Todos los comerciales').value,'Fernando (Socio), Manuel Castillo (Socio)');
  assert.equal(cell('Importe total (€)').value,5000);
  assert.equal(cell('Precio por reunión (€)'),null);
  assert.equal(cell('Objetivo reuniones').value,10);
  assert.equal(cell('Fecha reunión').type,Date);
  assert.equal(cell('Acuerdos y notas').type,String);
});

test('Client report includes standalone actions for selected clients only', () => {
  const data = demoData();
  data.actions.push({company_id:'nexo',type:'note',notes:'Independiente'});
  const [nexo] = clientRecords(data,dateFromToday());
  const [clients,actions] = reportSheets(data,[nexo],true);
  assert.equal(actions.data.length,3);
  assert.equal(clients.data[1][clients.data[0].findIndex(c=>c.value==='Precio por reunión (€)')].value,450);
  assert.equal(clients.data[1][clients.data[0].findIndex(c=>c.value==='Importe total (€)')],null);
});
