import { icon } from './icons.js';

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
export const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
export const byName = (a, b) => a.name.localeCompare(b.name, 'es');
export function button(label, action, glyph, cls = 'button secondary', id = '') {
  return `<button type="button" class="${cls}" data-action="${action}"${id ? ` data-id="${escape(id)}"` : ''}>${glyph ? icon(glyph, 17) : ''}${label}</button>`;
}

export function options(items, selected, placeholder = '') {
  return (placeholder ? `<option value="">${escape(placeholder)}</option>` : '') + items.map(([value, name]) =>
    `<option value="${escape(value)}"${String(value) === String(selected) ? ' selected' : ''}>${escape(name)}</option>`).join('');
}

export function field(label, name, value = '', type = 'text', required = false, max = 120) {
  return `<label>${label}<input type="${type}" name="${name}" value="${escape(value)}"${required ? ' required' : ''}${type === 'text' ? ` maxlength="${max}"` : ''}></label>`;
}

export function select(label, name, entries, value, placeholder = 'Seleccionar', required = true) {
  return `<label><span id="label-${name}">${label}</span><select name="${name}" aria-labelledby="label-${name}"${required ? ' required' : ''}>${options(entries, value, placeholder)}</select></label>`;
}
