export function dateFromToday(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function demoData() {
  const members = [
    { id: 'david', name: 'David Hernán', color: 'rose' },
    { id: 'laura', name: 'Laura Martín', color: 'purple' },
    { id: 'marcos', name: 'Marcos Ruiz', color: 'blue' },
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
    ['altura', 'laura', 1, '12:00', 'scheduled', '', 'Done for You', 'Presentación del servicio de delegación de ventas B2B.'],
    ['vertex', 'marcos', -1, '16:00', 'held', 'won', 'Done for You', 'Aprobado el paquete de 10 reuniones. Preparar el arranque.'],
    ['brava', 'david', 2, '11:30', 'scheduled', '', '', 'Definir su público objetivo y necesidades comerciales.'],
    ['nova', 'laura', -2, '09:30', 'held', 'lost', '', 'La empresa ha decidido mantener la captación con su equipo interno.'],
    ['origen', 'marcos', -3, '12:30', 'held', 'followup', 'Done for You', 'Han pedido ejemplos de reuniones con directivos de su sector.'],
    ['cobalto', 'laura', -4, '11:00', 'held', 'followup', '', 'Quieren revisar la segmentación antes de cerrar fechas.'],
  ];
  const meetings = meetingRows.map(([company_id, member_id, day, time, status, result, service, notes], index) => ({
    id: 'meeting-' + index, company_id, member_id, date: dateFromToday(day), time, status, result: result || null, service, notes,
  }));
  const taskRows = [
    ['nexo', 'david', 0, 'Revisar propuesta con Carlos', 'Confirmar qué decidió con su socio.', 'meeting-0'],
    ['altura', 'laura', 1, 'Preparar propuesta comercial', 'Incluir el objetivo de 10 reuniones.', 'meeting-1'],
    ['vertex', 'marcos', 2, 'Confirmar firma del contrato', 'Coordinar el inicio del servicio.', 'meeting-2'],
    ['origen', 'marcos', -1, 'Enviar casos de éxito', 'Elegir casos de su sector.', 'meeting-5'],
  ];
  const tasks = taskRows.map(([company_id, member_id, day, title, notes, meeting_id], index) => ({
    id: 'task-' + index, company_id, member_id, due_date: dateFromToday(day), title, notes, meeting_id, completed_at: null,
  }));
  const actions = [
    { id: 'action-0', company_id: 'nexo', member_id: 'david', date: dateFromToday(0), type: 'email', notes: 'Enviamos por correo la propuesta y el contrato para que Carlos pueda revisarlos con su socio.', meeting_id: 'meeting-0' },
    { id: 'action-1', company_id: 'vertex', member_id: 'marcos', date: dateFromToday(-1), type: 'contract', notes: 'Enviamos el contrato para firma.', meeting_id: 'meeting-2' },
  ];
  return { members, companies, meetings, tasks, actions };
}
