export const stages = [
  { id: 'unplanned', label: 'Por agendar', color: 'slate', icon: 'clock' },
  { id: 'scheduled', label: 'Agendada', color: 'blue', icon: 'calendar' },
  { id: 'followup', label: 'En seguimiento', color: 'orange', icon: 'target' },
  { id: 'won', label: 'Ganada', color: 'green', icon: 'trophy' },
  { id: 'closed', label: 'Cerrada', color: 'rose', icon: 'close' },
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

export function pipelineRecords({ companies, meetings, tasks }, today) {
  const appointments = groupRecords(meetings.filter(row => row.status !== 'canceled').toSorted(byMeetingDate), 'company_id');
  const openTasks = groupRecords(tasks.filter(row => !row.completed_at).toSorted((a, b) =>
    a.due_date.localeCompare(b.due_date) || a.title.localeCompare(b.title, 'es')), 'company_id');
  return companies.map(company => {
    const clientMeetings = appointments.get(company.id) ?? [];
    const rows = openTasks.get(company.id) ?? [];
    const lastMeeting = clientMeetings.findLast(row => row.status === 'held');
    const nextMeeting = clientMeetings.find(row => row.status === 'scheduled' && row.date >= today);
    const staleMeeting = clientMeetings.find(row => row.status === 'scheduled' && row.date < today);
    const task = rows[0];
    const reference = lastMeeting ?? nextMeeting ?? staleMeeting;
    const stage = !lastMeeting ? (nextMeeting || staleMeeting ? 'scheduled' : 'unplanned') :
      ({ won: 'won', followup: 'followup', lost: 'closed', no_agreement: 'closed' })[lastMeeting.result] ?? 'unplanned';
    const needsNextStep = stage === 'followup' && !task && !nextMeeting;
    return {
      company, stage, lastMeeting, nextMeeting, staleMeeting, task, needsNextStep,
      memberId: reference?.member_id ?? task?.member_id,
      service: reference?.service || '',
    };
  });
}
