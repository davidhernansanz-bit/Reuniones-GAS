import { byMeetingDate, groupRecords } from './pipeline.js';
import { results } from './commercial.js';

export const roles = { manager: 'Manager', partner: 'Socio' };
export const sources = ['Cool Calling', 'Ads', 'Web'];
export const pricing = { upfront: 'Upfront', variable: 'Variable' };
export const stageNames = {
  scheduled: 'Agendada', held: 'Realizada', canceled: 'Cancelada',
  ...Object.fromEntries(Object.entries(results).map(([id, [label]]) => [id, label])),
  no_agreement: 'Sin acuerdo (anterior)', none: 'Sin reuniones',
};
export const sellerName = seller => seller ? seller.name + (roles[seller.account_type] ? ' (' + roles[seller.account_type] + ')' : '') : 'Sin asignar';
export const sellerIds = meeting => [...new Set([meeting?.member_id, ...(meeting?.participant_ids ?? [])].filter(Boolean))];
export const attended = row => row.status === 'held' && row.result !== 'no_show';

export function proposalValues(values) {
  const model = values.proposal_model || null;
  const payment = !model ? null : model === 'B2C' ? 'variable' : values.payment_type;
  const amount = model ? Number(values.amount) : null;
  const goal = model === 'B2B' && values.meeting_goal ? Number(values.meeting_goal) : null;
  if (model) {
    if (!['B2B','B2C'].includes(model) || !Object.hasOwn(pricing, payment)) throw new Error('Selecciona el modelo y la forma de pago.');
    if (!(amount > 0 && amount <= 9999999999.99) || Number(amount.toFixed(2)) !== amount) throw new Error('Indica un importe positivo con un máximo de dos decimales.');
    if (payment === 'upfront' && !goal) throw new Error('Indica cuántas reuniones incluye la propuesta Upfront.');
    if (goal !== null && (!Number.isInteger(goal) || goal <= 0 || goal > 2147483647)) throw new Error('El objetivo debe ser un número entero positivo.');
  }
  return { proposal_model: model, payment_type: payment, amount, meeting_goal: goal };
}

const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2, useGrouping:'always' });
export function proposalText(row) {
  if (!row?.proposal_model) return '';
  const rate = euro.format(row.amount) + (row.payment_type === 'variable' ? ' por reunión' : ' en total');
  return [row.proposal_model, pricing[row.payment_type], rate, row.meeting_goal ? row.meeting_goal + ' reuniones' : ''].filter(Boolean).join(' · ');
}

export function dateMatches(date, { from, to }, requireDate = false) {
  if (!date) return !from && !to && !requireDate;
  return (!from || date >= from) && (!to || date <= to);
}

export function clientRecords(data, today) {
  const byClient = groupRecords(data.meetings.toSorted(byMeetingDate), 'company_id');
  return data.companies.map(client => {
    const rows = byClient.get(client.id) ?? [];
    const last = rows.findLast(row => attended(row) && row.date <= today);
    const outcome = rows.findLast(row => row.status === 'held');
    const upcoming = rows.filter(row => row.status === 'scheduled' && (!outcome || byMeetingDate(row, outcome) > 0));
    const next = upcoming.find(row => row.date >= today);
    const scheduled = next ?? upcoming[0];
    const current = scheduled && !['followup','provisional','won'].includes(outcome?.result) ? scheduled : outcome ?? rows.at(-1);
    return {
      client, last, next, current, count: rows.length, stage: current?.result || current?.status || 'none',
      ownerId: client.owner_id || last?.member_id || current?.member_id,
      date: last?.date, decision_date: rows.findLast(row => row.status !== 'canceled' && row.decision_date)?.decision_date,
      requirements_date: client.requirements_date,
      proposal: rows.findLast(row => row.status !== 'canceled' && row.proposal_model),
    };
  });
}
