export const results = {
  followup: ['Seguimiento', 'orange', 'Hay una propuesta o decisión en curso.'],
  deferred: ['Retomar más adelante', 'purple', 'Hay interés, pero el cliente prefiere esperar. Puedes verlo en el pipeline completo.'],
  provisional: ['Venta provisional', 'blue', 'El cliente ha aceptado la oferta y falta firmar el contrato.'],
  won: ['Venta cerrada', 'green', 'El contrato ya está firmado.'],
  lost: ['Descartada', 'rose', 'El cliente rechaza la oferta o no hay encaje.'],
  no_show: ['No presentado', 'slate', 'El cliente no asistió. Puedes agendar una nueva reunión.'],
};

export const documents = {
  proposal: ['Propuesta', 'Propuesta enviada'],
  draft: ['Borrador de contrato', 'Borrador de contrato enviado'],
  final: ['Contrato final', 'Contrato final enviado'],
};

export const actionTypes = {
  email: 'Correo enviado',
  ...Object.fromEntries(Object.entries(documents).map(([key, [, label]]) => [key, label])),
  contract: 'Contrato enviado (sin especificar)',
  note: 'Nota',
};

export function sentDocuments(actions) {
  const sent = {};
  // Corrections supersede earlier entries, even if a send was backdated.
  for (const action of actions.toSorted((a, b) => (a.created_at || a.date).localeCompare(b.created_at || b.date))) {
    if (Object.hasOwn(documents, action.type)) sent[action.type] = action;
    if (action.type.endsWith('_reset')) delete sent[action.type.slice(0, -6)];
  }
  return sent;
}

export function suggestedDocuments(title) {
  if (!/\b(enviar|enviarle|mandar|mandarle|remitir|pasar|envío)\b/i.test(title)) return [];
  const keys = [];
  if (/\bpropuesta\b/i.test(title)) keys.push('proposal');
  if (/\bborrador\b/i.test(title)) keys.push('draft');
  if (/contrato (final|definitivo|para (la )?firma)/i.test(title)) keys.push('final');
  return keys;
}

export function taskGroup(task, today) {
  return task.completed_at ? 'completed' : task.due_date <= today ? 'open' : 'upcoming';
}
