import { icon } from './icons.js';
import { escape, normalize, byName, field, select } from './ui.js';
import { pricing, sources, sellerName } from './sales.js';

export const sourceField = value => select('Fuente del lead', 'lead_source', sources.map(item => [item,item]), value, 'Sin indicar', false);

export function clientPicker(client) {
  return `<div class="client-picker">
    <input type="hidden" name="company_id" value="${escape(client?.id)}">
    <div class="picker-row"><label>Cliente
      <span class="picker-search">${icon('search',16)}<input data-company-search type="search" role="combobox" aria-controls="company-options" aria-expanded="false" aria-autocomplete="list" autocomplete="off" placeholder="Buscar empresa o contacto…" value="${escape(client?.name)}" required></span>
    </label><button type="button" class="button secondary" data-create-client>${icon('plus',15)}Crear cliente</button></div>
    <div id="company-options" role="listbox" hidden></div>
    <div data-new-company hidden>
      <button type="button" class="text-button" data-search-again>${icon('search',15)}Buscar un cliente existente</button>
      <div class="form-grid">${field('Nombre de la empresa','company_name')}${field('Persona de contacto','contact')}</div>
    </div>
  </div>`;
}

function bindPicker(form, companies, onChange) {
  const box = form.querySelector('.client-picker');
  if (!box) return;
  const fields = form.elements;
  const search = box.querySelector('[data-company-search]');
  const choices = box.querySelector('#company-options');
  const available = companies.filter(row => !row.archived_at || row.id === fields.company_id.value).toSorted(byName);
  let matches = [];
  let active = -1;
  function close() {
    choices.hidden = true;
    search.setAttribute('aria-expanded', 'false');
    search.removeAttribute('aria-activedescendant');
  }
  function show() {
    const term = fields.company_id.value ? '' : normalize(search.value.trim());
    matches = available.filter(row => normalize(row.name + ' ' + row.contact).includes(term)).slice(0,40);
    active = -1;
    choices.innerHTML = matches.map((row,i) => `<button role="option" type="button" id="company-${i}" data-index="${i}" tabindex="-1">${escape(row.name)}<small>${escape(row.contact)}</small></button>`).join('') ||
      '<small>Sin coincidencias. Puedes crear un cliente.</small>';
    choices.hidden = false;
    search.setAttribute('aria-expanded', 'true');
    search.removeAttribute('aria-activedescendant');
  }
  function choose(client, create = false) {
    close();
    fields.company_id.value = create ? '__new__' : client?.id ?? '';
    fields.company_name.required = create;
    box.querySelector('[data-new-company]').hidden = !create;
    box.querySelector('.picker-row').hidden = search.disabled = create;
    if (create) {
      fields.company_name.value = fields.company_name.value || (search.validity.customError ? search.value.trim() : '');
      fields.company_name.focus();
    } else {
      search.value = client?.name || '';
      search.setCustomValidity('');
    }
    onChange();
  }
  search.addEventListener('focus', () => { search.select(); show(); });
  search.addEventListener('click', () => { if (choices.hidden) show(); });
  search.addEventListener('input', () => {
    if (fields.company_id.value) {
      fields.company_id.value = '';
      onChange();
    }
    search.setCustomValidity('Selecciona un cliente de la lista o pulsa Crear cliente.');
    show();
  });
  search.addEventListener('blur', event => { if (!choices.contains(event.relatedTarget)) close(); });
  choices.addEventListener('mousedown', event => event.preventDefault());
  choices.addEventListener('click', event => {
    const option = event.target.closest('[data-index]');
    if (option) choose(matches[option.dataset.index]);
  });
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !choices.hidden) {
      event.preventDefault();
      close();
    } else if (['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      if (choices.hidden) show();
      if (!matches.length) return;
      active = Math.max(0,Math.min(matches.length-1,active+(event.key==='ArrowDown'?1:-1)));
      [...choices.children].forEach((el,i) => el.setAttribute('aria-selected', String(i===active)));
      choices.children[active].scrollIntoView({block:'nearest'});
      search.setAttribute('aria-activedescendant', choices.children[active].id);
    } else if (event.key === 'Enter' && !choices.hidden) {
      event.preventDefault();
      if (active >= 0 || matches.length === 1) choose(matches[Math.max(0,active)]);
    }
  });
  box.querySelector('[data-create-client]').addEventListener('click', () => choose(null,true));
  box.querySelector('[data-search-again]').addEventListener('click', () => { choose(null); search.focus(); });
  if (!available.length) choose(null,true);
}

export function additionalSellers(members, record) {
  if (members.length < 2) return '';
  return `<details class="workflow-fields sellers" ${record?.participant_ids?.length ? 'open' : ''}>
    <summary><span>${icon('users',17)}Otros comerciales <span data-extra-count></span></span>${icon('down',15)}</summary>
    <div>${members.toSorted(byName).map(row =>
      `<label class="delivery-choice"><input type="checkbox" name="extra_seller" value="${escape(row.id)}" ${record?.participant_ids?.includes(row.id) ? 'checked' : ''}>${escape(sellerName(row))}</label>`).join('')}</div>
  </details>`;
}

export function salesFields(record) {
  return `<div class="form-grid">${sourceField()}${field('Fecha de decisión','decision_date',record?.decision_date,'date')}</div>
    <section class="proposal-box">
      <div class="form-grid">
        ${select('Propuesta','proposal_model',[['B2B','B2B · Empresas'],['B2C','B2C · Particulares']],record?.proposal_model,'Sin propuesta',false)}
        ${select('Forma de pago','payment_type',Object.entries(pricing),record?.payment_type || 'upfront','')}
      </div>
      <div class="form-grid" data-amounts>
        <label><span data-price-label></span><input type="number" step="0.01" min="0.01" max="9999999999.99" inputmode="decimal" name="amount" value="${escape(record?.amount)}"></label>
        <label><span data-goal-label></span><input type="number" min="1" max="2147483647" step="1" name="meeting_goal" value="${escape(record?.meeting_goal)}"></label>
      </div>
    </section>
    ${field('Toma de requisitos · Contrato firmado','requirements_date','','date')}`;
}

export function setupSalesForm(form, data, record) {
  const f = form.elements;
  let signed;
  function dates() {
    const visible = signed || (f.status.value === 'held' && f.result.value === 'won');
    f.requirements_date.closest('label').hidden = f.requirements_date.disabled = !visible;
  }
  function syncClient() {
    const client = data.companies.find(row => row.id === f.company_id.value);
    f.lead_source.value = client?.lead_source || '';
    f.requirements_date.value = client?.requirements_date || '';
    signed = Boolean(client?.requirements_date) || data.meetings.some(row =>
      row.company_id === client?.id && row.id !== record?.id && row.result === 'won');
    dates();
  }
  function pricingFields() {
    const model = f.proposal_model.value;
    const b2c = model === 'B2C';
    if (b2c) f.payment_type.value = 'variable';
    const upfront = f.payment_type.value === 'upfront';
    f.payment_type.closest('label').hidden = !model;
    f.payment_type.disabled = !model || b2c;
    form.querySelector('[data-amounts]').hidden = f.amount.disabled = !model;
    f.amount.required = Boolean(model);
    f.meeting_goal.closest('label').hidden = f.meeting_goal.disabled = !model || b2c;
    f.meeting_goal.required = Boolean(model) && upfront;
    form.querySelector('[data-price-label]').textContent = upfront ? 'Importe total (€)' : 'Importe por reunión (€)';
    form.querySelector('[data-goal-label]').textContent = upfront ? 'Nº de reuniones' : 'Nº de reuniones (opcional)';
  }
  function sellers() {
    let count = 0;
    for (const input of form.querySelectorAll('[name=extra_seller]')) {
      input.closest('label').hidden = input.disabled = input.value === f.member_id.value;
      if (input.disabled) input.checked = false;
      if (input.checked) count++;
    }
    const label = form.querySelector('[data-extra-count]');
    if (label) label.textContent = count ? '(' + count + ')' : '';
  }
  bindPicker(form,data.companies,syncClient);
  syncClient();
  pricingFields();
  sellers();
  form.addEventListener('change', ({target}) => {
    if (['status','result'].includes(target.name)) dates();
    if (['member_id','extra_seller'].includes(target.name)) sellers();
    if (['proposal_model','payment_type'].includes(target.name)) {
      const wasUpfront = f.meeting_goal.required;
      pricingFields();
      if (wasUpfront !== f.meeting_goal.required || !f.proposal_model.value) f.amount.value = '';
      if (f.meeting_goal.disabled) f.meeting_goal.value = '';
    }
  });
}

export function clientChanges(values, client) {
  const changes = {};
  for (const key of ['lead_source','requirements_date']) {
    if (key in values && values[key] !== (client?.[key] || '')) changes[key] = values[key] || null;
  }
  return changes;
}
