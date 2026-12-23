import { results, sentDocuments } from './commercial.js';

export const stages = [
  { id: 'scheduled', label: 'Agendada', color: 'slate' },
  ...['followup', 'provisional', 'won'].map(id => ({ id, label: results[id][0], color: results[id][1] })),
];

export const otherStages = [
  ...['deferred', 'lost', 'no_show'].map(id => ({ id, label: results[id][0], color: results[id][1] })),
  { id: 'canceled', label: 'Cancelada', color: 'slate' },
  { id: 'no_agreement', label: 'Sin acuerdo (anterior)', color: 'slate' },
];

export function groupRecords(records, key) {
  const grouped = new Map();
  for (const record of records) {
    const value = record[key];
    if (!grouped.has(value)) grouped.set(value, []);
    grouped.get(value).push(record);
  }
  return grouped;
}

export const byMeetingDate = (a, b) => a.date.localeCompare(b.date) ||
  (a.time ?? '').localeCompare(b.time ?? '') || (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
  a.id.localeCompare(b.id);

export function pipelineRecords({ companies, meetings, tasks, actions = [] }, today, view = 'active') {
  const history = groupRecords(actions, 'company_id');
  const appointments = groupRecords(meetings.toSorted(byMeetingDate), 'company_id');
  const openTasks = groupRecords(tasks.filter(row => !row.completed_at).toSorted((a, b) =>
    a.due_date.localeCompare(b.due_date) || a.title.localeCompare(b.title, 'es')), 'company_id');
  return companies.filter(company => Boolean(company.archived_at) === (view === 'archived')).map(company => {
    const clientMeetings = appointments.get(company.id) ?? [];
    const rows = openTasks.get(company.id) ?? [];
    const lastMeeting = clientMeetings.findLast(row => row.status === 'held');
    const pending = clientMeetings.filter(row => row.status === 'scheduled' &&
      (!lastMeeting || byMeetingDate(lastMeeting, row) < 0));
    const nextMeeting = pending.find(row => row.date >= today);
    const staleMeeting = pending.find(row => row.date < today);
    const task = rows[0];
    const active = stages.some(stage => stage.id === lastMeeting?.result);
    const scheduled = nextMeeting ?? staleMeeting;
    if (view === 'active' && !active && !scheduled) return null;
    if (view === 'complete' && !clientMeetings.length) return null;
    // A canceled appointment alone never reopens an opportunity.
    const canceled = !lastMeeting && !scheduled ? clientMeetings.at(-1) : null;
    const stage = active ? lastMeeting.result : scheduled ? 'scheduled' : lastMeeting?.result ?? canceled?.status;
    const reference = stage === 'scheduled' ? scheduled : lastMeeting ?? canceled;
    const needsNextStep = !company.archived_at && ['followup', 'provisional'].includes(stage) && !task && !nextMeeting;
    return {
      company, stage, reference, lastMeeting: lastMeeting ?? canceled, nextMeeting, staleMeeting, task, needsNextStep,
      sent: sentDocuments(history.get(company.id) ?? []),
      memberId: reference?.member_id ?? task?.member_id,
      service: reference?.service || '',
    };
  }).filter(Boolean);
}
