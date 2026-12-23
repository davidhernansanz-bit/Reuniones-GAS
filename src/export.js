import writeExcelFile from 'write-excel-file/browser';
import { actionTypes } from './commercial.js';
import { pricing, roles, sellerIds, sellerName, stageNames } from './sales.js';

const text = value => value == null || value === '' ? null : { type: String, value: String(value).slice(0,32767), wrap: true };
const date = value => value ? { type: Date, value: new Date(value + 'T00:00:00Z'), format: 'dd/mm/yyyy' } : null;
const number = (value, format = '0') => value == null ? null : { type: Number, value: Number(value), format };
const money = value => number(value, '#,##0.00 "€"');

function sheet(title, columns, rows) {
  const header = columns.map(([value]) => ({ type: String, value, fontWeight: 'bold', color: '#ffffff', backgroundColor: '#252532' }));
  return {
    sheet: title, stickyRowsCount: 1, autoFilter: { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } },
    columns: columns.map(([,width]) => ({width})),
    data: [header, ...rows.map(row => row.map(cell => cell && typeof cell === 'object' ? cell : text(cell)))],
  };
}

export function reportSheets(data, rows, clients) {
  const members = new Map(data.members.map(m => [m.id,m]));
  const companies = new Map(data.companies.map(c => [c.id,c]));
  const meetings = new Map(data.meetings.map(m => [m.id,m]));
  const name = id => sellerName(members.get(id));
  const selected = new Set(rows.map(row => clients ? row.client.id : row.id));
  const relevant = row => selected.has(clients ? row.company_id : row.meeting_id);
  const primary = sheet(clients ? 'Clientes' : 'Reuniones', [
    ['Empresa',30],['Contacto',24],['Fuente',17],['Propietario',32],
    ...(clients ? [['Última reunión',19],['Próxima cita',18],['Nº de citas',15]] : [['Fecha reunión',19],['Hora',12]]),
    [clients ? 'Estado actual' : 'Resultado',25],['Comercial principal',29],['Tipo de cuenta',19],['Todos los comerciales',52],
    ['Servicio',24],['Fecha de decisión',22],['Toma de requisitos',23],['Modelo',13],['Pago',15],
    ['Importe total (€)',22],['Precio por reunión (€)',26],['Objetivo reuniones',23],
    ['Fecha propuesta',21],['Acuerdos y notas',65],['Archivado',16],
  ], rows.map(row => {
    const client = clients ? row.client : companies.get(row.company_id);
    const meeting = clients ? row.current : row;
    const proposal = clients ? row.proposal : row;
    const lead = members.get(meeting?.member_id);
    return [
      client?.name, client?.contact, client?.lead_source, name(client?.owner_id || row.ownerId || meeting?.member_id),
      ...(clients ? [date(row.date),date(row.next?.date),number(row.count)] : [date(row.date),row.time?.slice(0,5)]),
      stageNames[clients ? row.stage : row.result || row.status],lead?.name,roles[lead?.account_type],
      sellerIds(meeting).map(name).join(', '),meeting?.service,date(row.decision_date),date(client?.requirements_date),
      proposal?.proposal_model,pricing[proposal?.payment_type],proposal?.payment_type === 'upfront' ? money(proposal.amount) : null,
      proposal?.payment_type === 'variable' ? money(proposal.amount) : null,number(proposal?.meeting_goal),
      date(proposal?.proposal_model && proposal.date), (clients ? row.last ?? meeting : meeting)?.notes, client?.archived_at ? 'Sí' : 'No',
    ];
  }));
  const common = [['Empresa',30],['Reunión',18],['Hora',12],['Responsable',32]];
  const context = item => {
    const meeting = meetings.get(item.meeting_id);
    return [companies.get(item.company_id)?.name,date(meeting?.date),meeting?.time?.slice(0,5),name(item.member_id)];
  };
  const actions = data.actions.filter(relevant).map(row => [...context(row),date(row.date),actionTypes[row.type] || 'Envío desmarcado',row.notes]);
  const tasks = data.tasks.filter(relevant).map(row => [...context(row),date(row.due_date),row.title,row.notes,row.completed_at ? 'Completada' : 'Pendiente']);
  return [primary,
    sheet('Gestiones',[...common,['Fecha gestión',18],['Tipo',36],['Detalle',64]],actions),
    sheet('Tareas',[...common,['Fecha límite',18],['Tarea',38],['Detalle',64],['Estado',17]],tasks)];
}

export async function exportReport(data, rows, clients, today) {
  await writeExcelFile(reportSheets(data,rows,clients)).toFile('GAS-' + (clients ? 'Clientes' : 'Reuniones') + '-' + today + '.xlsx');
}
