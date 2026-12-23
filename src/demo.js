export function dateFromToday(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function demoData() {
  const members = [
    { id: 'david', name: 'David Hernansanz', account_type: 'manager', color: 'rose' },
    { id: 'alberto', name: 'Alberto Castillo', account_type: 'manager', color: 'purple' },
    { id: 'fernando', name: 'Fernando', account_type: 'partner', color: 'blue' },
    { id: 'manuel', name: 'Manuel Castillo', account_type: 'partner', color: 'green' },
  ];
  const companies = [
    { id: 'nexo', name: 'Nexo Digital', contact: 'Carlos Mena', color: 'purple' },
    { id: 'altura', name: 'Altura Partners', contact: 'Ana Beltrán', color: 'blue' },
    { id: 'vertex', name: 'Vertex Solutions', contact: 'Javier Vidal', color: 'orange' },
    { id: 'brava', name: 'Brava Studio', contact: 'Lucía Torres', color: 'green' },
    { id: 'nova', name: 'Nova Consulting', contact: 'Pedro Santos', color: 'rose' },
    { id: 'origen', name: 'Origen Tech', contact: 'Sara Romero', color: 'slate' },
    { id: 'prisma', name: 'Prisma Industrial', contact: 'Elena Gil', color: 'blue' },
    { id: 'cobalto', name: 'Cobalto Labs', contact: 'Álvaro Mora', color: 'purple' },
  ];
  const meetingRows = [
    ['nexo', 'david', 0, '10:00', 'held', 'followup', 'Done for You', 'Carlos revisará la propuesta con su socio. Acordamos revisar la decisión en la próxima reunión.'],
    ['altura', 'alberto', 1, '12:00', 'scheduled', '', 'Done for You', 'Presentación del servicio de delegación de ventas B2B.'],
    ['vertex', 'fernando', -1, '16:00', 'held', 'won', 'Done for You', 'Firmado el contrato del paquete de 10 reuniones. Preparar el arranque.'],
    ['brava', 'david', 2, '11:30', 'scheduled', '', '', 'Definir su público objetivo y necesidades comerciales.'],
    ['nova', 'alberto', -2, '09:30', 'held', 'lost', '', 'La empresa ha decidido mantener la captación con su equipo interno.'],
    ['origen', 'fernando', -3, '12:30', 'held', 'followup', 'Done for You', 'Han pedido ejemplos de reuniones con directivos de su sector.'],
    ['cobalto', 'alberto', -4, '11:00', 'held', 'provisional', '', 'Aceptan la propuesta. Falta firmar el contrato.'],
  ];
  const meetings = meetingRows.map(([company_id, member_id, day, time, status, result, service, notes], index) => ({
    id: 'meeting-' + index, company_id, member_id, date: dateFromToday(day), time, status, result: result || null, service, notes,
  }));
  for (const client of companies) client.owner_id = meetings.find(row => row.company_id === client.id)?.member_id || 'manuel';
  companies[0].lead_source = 'Cool Calling';
  Object.assign(companies[2], { lead_source: 'Web', requirements_date: dateFromToday(3) });
  Object.assign(meetings[0], { participant_ids: ['manuel'], decision_date: dateFromToday(2),
    proposal_model: 'B2B', payment_type: 'variable', amount: 450 });
  Object.assign(meetings[2], { proposal_model: 'B2B', payment_type: 'upfront', amount: 5000, meeting_goal: 10 });
  const taskRows = [
    ['nexo', 'david', 0, 'Revisar propuesta con Carlos', 'Confirmar qué decidió con su socio.', 'meeting-0'],
    ['altura', 'alberto', 1, 'Preparar propuesta comercial', 'Incluir el objetivo de 10 reuniones.', 'meeting-1'],
    ['vertex', 'fernando', 2, 'Confirmar fecha de inicio', 'Coordinar el inicio del servicio.', 'meeting-2'],
    ['origen', 'fernando', -1, 'Enviar casos de éxito', 'Elegir casos de su sector.', 'meeting-5'],
  ];
  const tasks = taskRows.map(([company_id, member_id, day, title, notes, meeting_id], index) => ({
    id: 'task-' + index, company_id, member_id, due_date: dateFromToday(day), title, notes, meeting_id, completed_at: null,
  }));
  const actions = [
    { id: 'action-0', company_id: 'nexo', member_id: 'david', date: dateFromToday(0), type: 'proposal', notes: 'Enviamos por correo la propuesta para que Carlos pueda revisarlos con su socio.', meeting_id: 'meeting-0' },
    { id: 'action-1', company_id: 'vertex', member_id: 'fernando', date: dateFromToday(-1), type: 'final', notes: 'Enviamos el contrato para firma.', meeting_id: 'meeting-2' },
  ];
  return { members, companies, meetings, tasks, actions };
}
