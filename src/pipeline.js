import { results, sentDocuments } from './commercial.js';

export const stages = [
  { id: 'scheduled', label: 'Agendada', color: 'slate' },
  ...['followup', 'provisional', 'won'].map(id => ({ id, label: results[id][0], color: results[id][1] })),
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

const byMeetingDate = (a, b) => a.date.localeCompare(b.date) ||
  (a.time ?? '').localeCompare(b.time ?? '') || (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
  a.id.localeCompare(b.id);

export function pipelineRecords({ companies, meetings, tasks, actions = [] }, today) {
  const history = groupRecords(actions, 'company_id');
  const appointments = groupRecords(meetings.filter(row => row.status !== 'canceled').toSorted(byMeetingDate), 'company_id');
  const openTasks = groupRecords(tasks.filter(row => !row.completed_at).toSorted((a, b) =>
    a.due_date.localeCompare(b.due_date) || a.title.localeCompare(b.title, 'es')), 'company_id');
  return companies.map(company => {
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
    if (!active && !scheduled) return null;
    const stage = active ? lastMeeting.result : 'scheduled';
    const reference = active ? lastMeeting : scheduled;
    const needsNextStep = ['followup', 'provisional'].includes(stage) && !task && !nextMeeting;
    return {
      company, stage, lastMeeting, nextMeeting, staleMeeting, task, needsNextStep,
      sent: sentDocuments(history.get(company.id) ?? []),
      memberId: reference?.member_id ?? task?.member_id,
      service: reference?.service || '',
    };
  }).filter(Boolean);
}
