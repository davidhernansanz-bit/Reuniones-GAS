import './styles.css';
import { icon } from './icons.js';
import { dateFromToday } from './demo.js';
import { groupRecords, pipelineRecords, stages } from './pipeline.js';
import { mountMeetingVoice } from './meeting-voice.js';
import { activateTeamEmailMember, configurationError, demoMode, enableTeamPassword, hasEmailVerificationSession, loadData, onSignOut, saveMeetingWorkflow, saveRecord, sendTeamAccessEmail, session, setTeamPassword, signIn, signOut, takeEmailLinkResult, teamAuthMode, verifyTeamEmailCode } from './store.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const pages = {
  resumen: { label: 'Resumen', icon: 'grid', subtitle: 'Tus reuniones y próximos pasos, en un solo lugar.' },
  pipeline: { label: 'Pipeline', icon: 'layers', subtitle: 'Sigue cada oportunidad desde la primera reunión hasta el cierre.' },
  reuniones: { label: 'Reuniones', icon: 'calendar', subtitle: 'Consulta la agenda y registra el resultado de cada reunión.' },
  tareas: { label: 'Tareas', icon: 'tasks', subtitle: 'Organiza los próximos pasos de cada cliente.' },
  clientes: { label: 'Clientes', icon: 'building', subtitle: 'Consulta los acuerdos y el historial de cada empresa.' },
};
const meetingFilters = { all: 'Todas', scheduled: 'Pendientes', held: 'Realizadas' };
const taskFilters = { open: 'Pendientes', today: 'Hoy', overdue: 'Vencidas', completed: 'Completadas', all: 'Todas' };
const statuses = {
  scheduled: ['Pendiente', 'blue'],
  held: ['Realizada', 'slate'],
  canceled: ['Cancelada', 'slate'],
};
const results = {
  followup: ['Seguimiento', 'orange'],
  won: ['Venta cerrada', 'green'],
  lost: ['Descartada', 'rose'],
  no_agreement: ['Sin acuerdo', 'slate'],
};
const actionTypes = { email: 'Correo enviado', proposal: 'Propuesta enviada', contract: 'Contrato enviado', note: 'Nota' };
const colors = ['purple', 'blue', 'orange', 'green', 'rose', 'slate'];
const state = {
  page: 'resumen', meetingsFilter: 'all', tasksFilter: 'open', member: '', query: '', menuOpen: false,
  account: null, data: null, clientId: null, clientOrigin: 'clientes', pipelineFilter: 'all', reportDays: 30,
  summaryMeetingsFilter: 'scheduled',
};
let toastTimer;
let dialogReturnFocus;
let releaseVoice;
let authMode = 'legacy';
const corporateEmail = /^[^@\s]+@gascoolcalling\.com$/i;

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const byName = (a, b) => a.name.localeCompare(b.name, 'es');
const company = id => state.data.companies.find(row => row.id === id);
const member = id => state.data.members.find(row => row.id === id);
const localDate = date => new Date(date + 'T12:00:00');
const shortDate = date => date ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(localDate(date)).replace('.', '') : 'Sin fecha';
const fullDate = date => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(localDate(date));
const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
const tone = color => colors.includes(color) ? color : 'slate';
const person = record => record ? `<span class="person"><span class="avatar ${tone(record.color)}" aria-hidden="true">${escape(initials(record.name))}</span><span>${escape(record.name)}</span></span>` : 'Sin asignar';
const badge = ([label, color]) => `<span class="badge ${color}"><span></span>${label}</span>`;
const resultBadge = meeting => badge(results[meeting.result] ?? statuses[meeting.status] ?? statuses.held);
const getPage = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'resumen';

function button(label, action, glyph, cls = 'button secondary', id = '') {
  return `<button type="button" class="${cls}" data-action="${action}"${id ? ` data-id="${escape(id)}"` : ''}>${glyph ? icon(glyph, 17) : ''}${label}</button>`;
}

function brand() {
  return '<span class="brand-mark"><img src="/gas-mark.svg" width="32" height="22" alt=""></span><span class="brand-name">GAS <strong>Reuniones</strong><small>CRM COMERCIAL</small></span>';
}

function options(items, selected, placeholder = '') {
  return (placeholder ? `<option value="">${escape(placeholder)}</option>` : '') + items.map(([value, name]) =>
    `<option value="${escape(value)}"${String(value) === String(selected) ? ' selected' : ''}>${escape(name)}</option>`).join('');
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.innerHTML = icon('check', 18) + '<span>' + escape(message) + '</span>';
  toast.classList.add('visible');
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3600);
}

function showGate(kind, message = '', email = '') {
  const signInForm = kind === 'login' || kind === 'login-email' || kind === 'login-code';
  const error = `<p class="form-error" role="alert">${escape(message)}</p>`;
  let content = `<p>${escape(message)}</p>${kind === 'error' ? button('Reintentar', 'retry', null) : ''}${state.account ? button('Cerrar sesión', 'signout', 'logout') : ''}`;
  if (kind === 'login-email') {
    content = `<form data-form="login-email" class="form">
      <p class="gate-help">Entra o crea tu cuenta con tu correo <strong>@gascoolcalling.com</strong>.</p>
      <label>Correo corporativo<input name="email" type="email" autocomplete="email" value="${escape(email)}" required></label>
      ${authMode === 'link' ? '<label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>' : ''}
      ${error}<button class="button primary" type="submit">${authMode === 'link' ? 'Entrar' : 'Enviar enlace'} ${icon('arrow', 16)}</button>
      ${authMode === 'link' ? '<button class="button secondary" type="submit" value="link" formnovalidate>Solicitar enlace de acceso</button>' : ''}</form>`;
  } else if (kind === 'login-code') {
    content = `<form data-form="login-code" class="form" data-email="${escape(email)}">
      <p class="gate-help">Hemos enviado un correo a <strong>${escape(email)}</strong>. Abre el enlace más reciente para verificar tu dirección.</p>
      <details class="workflow-fields"><summary>Mi correo trae un código</summary><div>
        <label>Código de acceso<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10"></label>
        <button class="button primary" type="submit">Verificar código ${icon('arrow', 16)}</button>
      </div></details>
      ${error}<div class="gate-actions"><button class="text-button" type="submit" value="resend" formnovalidate>Reenviar correo</button>
      ${button('Cambiar correo', 'change-login-email', null, 'text-button')}</div></form>`;
  } else if (kind === 'password-setup') {
    content = `<form data-form="password-setup" class="form">
      <p class="gate-help">Correo verificado. Crea una contraseña para entrar la próxima vez con <strong>${escape(email)}</strong>.</p>
      <label>Nueva contraseña<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
      <label>Repite la contraseña<input name="confirm_password" type="password" autocomplete="new-password" minlength="8" required></label>
      ${error}<button class="button primary" type="submit">Guardar contraseña y entrar ${icon('arrow', 16)}</button>
      ${button('Entrar con el enlace', 'skip-password-setup', null, 'text-button')}</form>`;
  } else if (kind === 'access' || kind === 'password-link') {
    const switchAccount = button('Usar otro correo', 'switch-login-account', null, 'button secondary');
    const canSend = corporateEmail.test(email);
    const accountAction = kind === 'password-link' ? button('Volver al CRM', 'retry', null, 'text-button') : switchAccount;
    content = `<p class="gate-help">${escape(message)}</p>${canSend ?
      `<form data-form="recover-link" class="form" data-email="${escape(email)}">
        <p class="form-error" role="alert"></p>
        <button class="button primary" type="submit">Enviar enlace de acceso ${icon('mail', 16)}</button>
        ${accountAction}</form>` : switchAccount}`;
  } else if (kind === 'login') {
    content = `<form data-form="login" class="form"><label>Correo electrónico<input name="email" type="email" autocomplete="username" required></label>
      <label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
      ${error}<button class="button primary" type="submit">Entrar ${icon('arrow', 16)}</button></form>`;
  }
  app.innerHTML = `<main class="gate"><section class="gate-card"><div class="brand gate-brand">${brand()}</div>
    <h1>${kind === 'password-setup' ? 'Crea tu contraseña' : kind === 'password-link' ? 'Cambia tu contraseña' :
      kind === 'access' ? 'Verifica el acceso' : signInForm ? 'Accede a tu equipo' : kind === 'loading' ? 'Cargando reuniones…' : 'Espacio de trabajo'}</h1>
    ${content}</section></main>`;
}

function render() {
  if (!state.data) return;
  const { page, account, menuOpen } = state;
  const currentUser = state.data.members.find(row => row.user_id && row.user_id === account?.user?.id) ?? (demoMode ? state.data.members[0] : null);
  const title = page === 'clientes' && company(state.clientId) ? company(state.clientId).name : pages[page].label;
  const currentDate = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  app.innerHTML = `<div class="layout">
    <aside class="sidebar ${menuOpen ? 'menu-open' : ''}" aria-label="Menú principal">
      <a class="brand" href="#resumen" aria-label="GAS Reuniones, inicio">${brand()}</a>
      <span class="nav-label">ESPACIO COMERCIAL</span>
      <nav>${Object.entries(pages).map(([id, entry]) => `<a href="#${id}" ${id === page ? 'aria-current="page"' : ''}>
        ${icon(entry.icon, 19)} <span>${entry.label}</span>${id === page ? '<span class="nav-indicator"></span>' : ''}</a>`).join('')}</nav>
      <div class="sidebar-footer">${demoMode ? '<div class="demo-label"><span></span> Modo demo</div>' : ''}
        <button class="profile" type="button" data-action="account"><span class="avatar rose" aria-hidden="true">${escape(initials(currentUser?.name ?? account?.user?.email))}</span><span><strong>${escape(currentUser?.name ?? account?.user?.email)}</strong><small>${demoMode ? 'Equipo GAS' : 'Cuenta comercial'}</small></span>${icon('chevron', 16)}</button>
      </div>
    </aside>
    ${menuOpen ? '<button class="menu-overlay" type="button" data-action="menu" aria-label="Cerrar menú"></button>' : ''}
    <div class="workspace">
      <header class="topbar"><div class="breadcrumb"><button type="button" class="icon-button mobile-menu" data-action="menu" aria-label="Menú principal" aria-expanded="${menuOpen}">${icon('menu', 17)}</button><span>Comercial</span>${icon('chevron', 13)}<strong>${pages[page].label}</strong></div>
        <span class="today-label">${icon('calendar', 16)} <span>${escape(currentDate[0].toLocaleUpperCase('es-ES') + currentDate.slice(1))}</span></span>
      </header>
      <main class="content" id="main">
        ${page === 'clientes' && state.clientId ? button(state.clientOrigin === 'pipeline' ? 'Volver al pipeline' : 'Volver a clientes', 'back-clients', null, 'text-button back') : ''}
        <div class="page-heading"><div><h1>${escape(title)}</h1><p>${escape(page === 'clientes' && state.clientId ? company(state.clientId)?.contact || 'Ficha de cliente' : pages[page].subtitle)}</p></div>
          ${page === 'tareas' ? button('Nueva tarea', 'new-task', 'plus', 'button primary') :
            page === 'clientes' ? (state.clientId ? button('Nueva reunión', 'new-meeting', 'plus', 'button primary', state.clientId) : button('Nuevo cliente', 'new-company', 'plus', 'button primary')) :
            button('Nueva reunión', 'new-meeting', 'plus', 'button primary')}
        </div>
        ${page === 'resumen' ? dashboard() : page === 'pipeline' ? pipelinePage() : page === 'reuniones' ? meetingsPanel(false) : page === 'tareas' ? tasksPage() : clientsPage()}
      </main>
    </div></div>`;
}

function dashboard() {
  const { meetings, tasks } = state.data;
  const today = dateFromToday();
  const due = tasks.filter(task => !task.completed_at && task.due_date <= today).length;
  const stats = [
    ['Reuniones pendientes', meetings.filter(row => row.status === 'scheduled').length, 'calendar', 'rose', 'En la agenda', 'scheduled'],
    ['Reuniones realizadas', meetings.filter(row => row.status === 'held').length, 'video', 'blue', 'Con resultado registrado', 'held'],
    ['Ventas cerradas', meetings.filter(row => row.result === 'won').length, 'trophy', 'green', 'Acuerdos conseguidos', 'won'],
    ['Tareas pendientes', tasks.filter(row => !row.completed_at).length, 'tasks', 'orange', due ? `${due} para hoy o vencidas` : 'Próximos pasos', 'open'],
  ];
  return `<section class="stats" aria-label="Indicadores comerciales">${stats.map(([label, total, glyph, color, detail, filter]) =>
    `<button type="button" class="stat" data-action="metric" data-id="${filter}"><span class="stat-top"><span class="stat-icon ${color}">${icon(glyph, 20)}</span>${icon('diagonal', 15)}</span><strong>${total}</strong><span class="stat-label">${label}</span><small>${detail}</small></button>`).join('')}</section>
    <div class="dashboard-grid">${meetingsPanel(true)}<div class="dashboard-side">${taskPanel()}${followupPanel()}</div></div>
    ${teamReport()}`;
}

function teamReport() {
  const firstDay = dateFromToday(1 - state.reportDays);
  const today = dateFromToday();
  const completed = groupRecords(state.data.meetings.filter(row =>
    row.status === 'held' && row.date >= firstDay && row.date <= today), 'member_id');
  const rows = state.data.members.map(seller => {
    const meetings = completed.get(seller.id) ?? [];
    return { seller, total: meetings.length, won: meetings.filter(row => row.result === 'won').length };
  }).sort((a, b) => b.total - a.total || byName(a.seller, b.seller));
  return `<section class="panel team-report"><div class="panel-heading"><div><h2>Resultados por comercial</h2><p>Ventas cerradas sobre reuniones realizadas</p></div>
    <select id="report-period" aria-label="Periodo de resultados">${options([[7, 'Últimos 7 días'], [30, 'Últimos 30 días'], [90, 'Últimos 90 días']], state.reportDays)}</select></div>
    ${rows.length ? `<div class="table-wrap"><table class="report-table"><thead><tr><th>COMERCIAL</th><th>REALIZADAS</th><th>VENTAS</th><th>CONVERSIÓN</th></tr></thead><tbody>${rows.map(({ seller, total, won }) => {
      const percent = total ? Math.round(won / total * 100) : 0;
      return `<tr><td>${person(seller)}</td><td>${total}</td><td>${won}</td><td>${total ? `<span class="conversion"><span class="conversion-track" aria-hidden="true"><span style="width:${percent}%"></span></span>${percent}%</span>` : '—'}</td></tr>`;
    }).join('')}</tbody></table></div>` : empty('users', 'Aún no hay comerciales', 'Los resultados aparecen cuando el equipo registra reuniones.')}</section>`;
}

function followupPanel() {
  const missing = pipelineRecords(state.data, dateFromToday()).filter(row => row.needsNextStep);
  return `<section class="panel followup-panel">
    <div class="panel-heading"><div class="panel-heading-inline"><span class="stat-icon orange">${icon('target', 18)}</span><div><h2>Seguimiento sin plan</h2><p>${missing.length ? `${missing.length} ${missing.length === 1 ? 'cliente necesita' : 'clientes necesitan'} un próximo paso` : 'Todos los seguimientos tienen próximo paso'}</p></div></div></div>
    ${missing.length ? `<div class="panel-footer">${button('Revisar en el pipeline', 'focus-pipeline', 'arrow', 'text-button forward')}</div>` : ''}
  </section>`;
}

function pipelinePage() {
  const records = pipelineRecords(state.data, dateFromToday());
  const followup = records.filter(record => record.stage === 'followup').length;
  const needsPlan = records.filter(record => record.needsNextStep).length;
  return `<div class="pipeline">
    <section class="pipeline-overview" aria-label="Indicadores del pipeline"><div class="pipeline-title"><span>${icon('layers', 21)}</span><div><h2>Oportunidades comerciales</h2><p>Estado según la última reunión realizada</p></div></div>
      <div class="pipeline-kpis"><div><strong>${followup}</strong><span>En seguimiento</span></div><div><strong>${needsPlan}</strong><span>Sin próximo paso</span></div><div><strong>${records.filter(record => record.stage === 'won').length}</strong><span>Ganadas</span></div></div></section>
    <div class="pipeline-toolbar">
      ${tabs({ all: 'Todos', attention: 'Requieren atención', unplanned: 'Sin próximo paso' }, state.pipelineFilter, 'pipeline-filter')}
      <div class="pipeline-tools">${searchBox('Buscar empresa o contacto…')}${memberFilter()}</div>
    </div>
    <div id="pipeline-results">${pipelineBoard(records)}</div>
  </div>`;
}

function pipelineBoard(records = pipelineRecords(state.data, dateFromToday())) {
  const today = dateFromToday();
  const matches = records.filter(record => {
    const { company: client, memberId, needsNextStep, task, staleMeeting } = record;
    const attention = needsNextStep || Boolean(staleMeeting && !record.lastMeeting) || Boolean(task && task.due_date <= today);
    const matchesFocus = ({ all: true, attention, unplanned: needsNextStep })[state.pipelineFilter];
    return matchesFocus && (!state.member || memberId === state.member) &&
      normalize(client.name + ' ' + client.contact).includes(normalize(state.query));
  }).sort((a, b) => Number(b.needsNextStep) - Number(a.needsNextStep) ||
    (a.task?.due_date || a.nextMeeting?.date || '9999').localeCompare(b.task?.due_date || b.nextMeeting?.date || '9999') || byName(a.company, b.company));
  return `<div class="pipeline-board">${stages.map(stage => {
    const rows = matches.filter(record => record.stage === stage.id);
    return `<section class="pipeline-column" aria-labelledby="stage-${stage.id}"><header><span class="stage-dot ${stage.color}"></span><h2 id="stage-${stage.id}">${stage.label}</h2><span class="stage-count">${rows.length}</span></header>
      <div class="pipeline-cards">${rows.length ? rows.map(pipelineCard).join('') : '<p class="pipeline-empty">Sin clientes en esta etapa</p>'}</div></section>`;
  }).join('')}</div>`;
}

function pipelineCard(record) {
  const { company: client, memberId, needsNextStep, lastMeeting, nextMeeting, staleMeeting, task, service } = record;
  const next = task ? { label: task.title, date: task.due_date, icon: 'tasks', color: dueLabel(task.due_date)[1] } :
    nextMeeting ? { label: 'Próxima reunión', date: nextMeeting.date, icon: 'calendar', color: 'blue' } :
      staleMeeting && !lastMeeting ? { label: 'Reunión sin registrar', date: staleMeeting.date, icon: 'clock', color: 'rose' } : null;
  return `<article class="pipeline-card">
    <button class="client-cell pipeline-client" type="button" data-action="view-client" data-id="${escape(client.id)}">
      <span class="company-icon ${tone(client.color)}" aria-hidden="true">${escape(initials(client.name))}</span>
      <span><strong>${escape(client.name)}</strong><small>${escape(client.contact || 'Contacto sin indicar')}</small></span>${icon('chevron', 14)}</button>
    ${service ? `<p class="pipeline-service">${escape(service)}</p>` : ''}
    ${record.stage === 'closed' && lastMeeting ? resultBadge(lastMeeting) : ''}
    ${next ? `<div class="pipeline-next"><span class="next-icon ${next.color}">${icon(next.icon, 13)}</span><span>${escape(next.label)}</span><strong>${shortDate(next.date)}</strong></div>` :
      needsNextStep ? `<div class="pipeline-next missing"><span class="next-icon orange">${icon('target', 13)}</span><span>Sin próximo paso</span></div>` : ''}
    <div class="pipeline-card-footer">${person(member(memberId))}${needsNextStep ?
      button('<span class="sr-only">Crear tarea para ' + escape(client.name) + '</span>', 'new-task', 'plus', 'icon-button', client.id) : ''}</div>
  </article>`;
}

function meetingRows() {
  const filter = state.page === 'resumen' ? state.summaryMeetingsFilter : state.meetingsFilter;
  let records = state.data.meetings.filter(row => {
    const client = company(row.company_id);
    const matchesTab = filter === 'all' || row.status === filter || (filter === 'won' && row.result === 'won');
    return matchesTab && (!state.member || row.member_id === state.member) &&
      normalize([client?.name, client?.contact, member(row.member_id)?.name, row.service].join(' ')).includes(normalize(state.query));
  });
  if (state.page === 'resumen') {
    const today = dateFromToday();
    records.sort((a, b) => Math.abs(localDate(a.date) - localDate(today)) - Math.abs(localDate(b.date) - localDate(today)) || b.date.localeCompare(a.date));
  } else if (filter === 'scheduled') {
    records.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  } else {
    records.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  }
  return records;
}

function table(records) {
  if (!records.length) return empty('calendar', 'No hay reuniones', 'Prueba otros filtros o registra una reunión.');
  return `<div class="table-wrap"><table><thead><tr><th>CLIENTE</th><th>FECHA</th><th>COMERCIAL</th><th>RESULTADO</th><th><span class="sr-only">Detalle</span></th></tr></thead>
  <tbody>${records.map(row => {
    const client = company(row.company_id);
    return `<tr><td><button class="client-cell" type="button" data-action="view-meeting" data-id="${escape(row.id)}"><span class="company-icon ${tone(client?.color)}" aria-hidden="true">${escape(initials(client?.name))}</span>
      <span><strong>${escape(client?.name)}</strong><small>${escape(client?.contact || row.service || 'Contacto sin indicar')}</small></span></button></td>
      <td><span class="meeting-date">${shortDate(row.date)}</span><small class="meeting-time">${escape(row.time?.slice(0, 5) || '—')}</small></td>
      <td>${person(member(row.member_id))}</td><td><div class="meeting-tools">${resultBadge(row)}${row.status === 'scheduled' ?
        button('Audio<span class="sr-only"> de ' + escape(client?.name) + '</span>', 'voice-meeting', 'mic', 'voice-shortcut', row.id) : ''}</div></td>
      <td>${button('<span class="sr-only">Ver reunión de ' + escape(client?.name) + '</span>', 'view-meeting', 'chevron', 'icon-button row-detail', row.id)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function tabs(filters, active, action) {
  return `<div class="tabs">${Object.entries(filters).map(([key, label]) => `<button type="button" data-action="${action}" data-id="${key}" aria-pressed="${key === active}">${label}</button>`).join('')}</div>`;
}

function meetingsPanel(compact) {
  const rows = meetingRows();
  const active = compact ? state.summaryMeetingsFilter : state.meetingsFilter;
  const filters = active === 'won' ? { ...meetingFilters, won: 'Ventas cerradas' } : meetingFilters;
  return `<section class="panel meeting-panel"><div class="panel-heading"><div><h2>${compact && active === 'scheduled' ? 'Reuniones pendientes' : compact ? 'Reuniones' : 'Registro de reuniones'}</h2><p>${compact && active === 'scheduled' ? 'Dicta el resultado al terminar la reunión' : `${rows.length} ${rows.length === 1 ? 'reunión' : 'reuniones'}`}</p></div>
    ${compact ? button('Ver todas', 'all-meetings', 'arrow', 'text-button forward') : ''}</div>
    <div class="table-tools">${tabs(filters, active, 'meeting-filter')}
      ${memberFilter()}</div>
    ${compact ? '' : searchBox('Buscar cliente, comercial o servicio…')}
    <div id="meeting-results">${table(compact ? rows.slice(0, 6) : rows)}</div></section>`;
}

function searchBox(placeholder) {
  return `<label class="search-box">${icon('search', 17)}<span class="sr-only">Buscar</span><input id="search" type="search" placeholder="${placeholder}" value="${escape(state.query)}"></label>`;
}

function memberFilter() {
  const choices = state.data.members.toSorted(byName).map(row => [row.id, row.name]);
  return `<div class="select-filter">${icon('filter', 16)}<select id="member-filter" aria-label="Filtrar por comercial">${options(choices, state.member, 'Comerciales')}</select>${icon('down', 13)}</div>`;
}

function sortedTasks(tasks) {
  return tasks.toSorted((a, b) => a.due_date.localeCompare(b.due_date) || a.title.localeCompare(b.title, 'es'));
}

function dueLabel(date) {
  if (date === dateFromToday()) return ['Hoy', 'rose'];
  if (date < dateFromToday()) return ['Vencida · ' + shortDate(date), 'rose'];
  if (date === dateFromToday(1)) return ['Mañana', 'orange'];
  return [shortDate(date), 'slate'];
}

function taskList(records, expanded = false) {
  if (!records.length) return empty('tasks', 'No hay tareas en esta vista', 'Los próximos pasos aparecerán aquí.');
  return `<ul class="task-list ${expanded ? 'expanded' : ''}">${records.map(row => {
    const [label, color] = row.completed_at ? ['Completada', 'green'] : dueLabel(row.due_date);
    return `<li><button type="button" class="task-check ${row.completed_at ? 'checked' : ''}" aria-label="${row.completed_at ? 'Reabrir' : 'Completar'} ${escape(row.title)}" data-action="toggle-task" data-id="${escape(row.id)}">${row.completed_at ? icon('check', 13) : ''}</button>
      <button type="button" class="task-title" data-action="edit-task" data-id="${escape(row.id)}"><strong>${escape(row.title)}</strong><small>${escape(company(row.company_id)?.name)}${expanded ? ' · ' + escape(member(row.member_id)?.name ?? 'Sin asignar') : ''}</small></button>
      <span class="due ${color}">${escape(label)}</span></li>`;
  }).join('')}</ul>`;
}

function taskPanel() {
  const records = sortedTasks(state.data.tasks.filter(row => !row.completed_at));
  return `<section class="panel task-panel"><div class="panel-heading"><div><h2>Próximas tareas</h2><p>${records.length} ${records.length === 1 ? 'pendiente' : 'pendientes'}</p></div>${button('<span class="sr-only">Nueva tarea</span>', 'new-task', 'plus', 'icon-button bordered')}</div>
    ${taskList(records.slice(0, 5))}
    <div class="panel-footer">${button('Ver todas las tareas', 'all-tasks', 'arrow', 'text-button forward')}</div></section>`;
}

function tasksPage() {
  const today = dateFromToday();
  const records = sortedTasks(state.data.tasks.filter(row => {
    const filter = ({
      all: true, completed: Boolean(row.completed_at), open: !row.completed_at,
      today: !row.completed_at && row.due_date === today,
      overdue: !row.completed_at && row.due_date < today,
    })[state.tasksFilter];
    return filter && (!state.member || row.member_id === state.member);
  }));
  return `<section class="panel"><div class="panel-heading"><div><h2>Lista de tareas</h2><p>${records.length} ${records.length === 1 ? 'tarea' : 'tareas'}</p></div></div>
    <div class="table-tools">${tabs(taskFilters, state.tasksFilter, 'task-filter')}${memberFilter()}</div>
    ${taskList(records, true)}</section>`;
}

function empty(glyph, title, copy) {
  return `<div class="empty"><span class="stat-icon slate">${icon(glyph)}</span><strong>${title}</strong><p>${copy}</p></div>`;
}

function clientCards() {
  const rows = state.data.companies.toSorted(byName).filter(row => normalize(row.name + ' ' + row.contact).includes(normalize(state.query)));
  if (!rows.length) return empty('building', 'No hay clientes en esta vista', 'Crea un cliente o prueba otra búsqueda.');
  return `<div class="client-grid">${rows.map(row => {
    const count = state.data.meetings.filter(meeting => meeting.company_id === row.id).length;
    return `<button class="client-card" type="button" data-action="view-client" data-id="${escape(row.id)}">
      <span class="company-icon ${tone(row.color)}" aria-hidden="true">${escape(initials(row.name))}</span><span><strong>${escape(row.name)}</strong><small>${escape(row.contact || 'Contacto sin indicar')}</small><small>${count} ${count === 1 ? 'reunión' : 'reuniones'}</small></span>${icon('chevron', 18)}</button>`;
  }).join('')}</div>`;
}

function clientsPage() {
  const client = company(state.clientId);
  if (!client) return `<section class="panel"><div class="panel-heading"><div><h2>Empresas</h2><p>${state.data.companies.length} clientes registrados</p></div></div>${searchBox('Buscar empresa o contacto…')}<div id="client-results">${clientCards()}</div></section>`;
  const meetings = state.data.meetings.filter(row => row.company_id === client.id).toSorted((a, b) => b.date.localeCompare(a.date));
  const actions = state.data.actions.filter(row => row.company_id === client.id).toSorted((a, b) => b.date.localeCompare(a.date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  const tasks = sortedTasks(state.data.tasks.filter(row => row.company_id === client.id));
  return `<div class="client-detail">
    <section class="panel"><div class="panel-heading"><div><h2>Reuniones</h2><p>Resultados y acuerdos con el cliente</p></div>${button('Editar cliente', 'edit-company', 'pencil', 'text-button', client.id)}</div>${table(meetings)}</section>
    <div class="client-columns"><section class="panel"><div class="panel-heading"><div><h2>Historial de acciones</h2></div>${button('Registrar acción', 'new-action', 'plus', 'button secondary', client.id)}</div>
      ${actions.length ? `<ul class="timeline">${actions.map(row => `<li><span class="stat-icon ${row.type === 'email' ? 'blue' : 'slate'}">${icon(row.type === 'email' ? 'mail' : 'file', 17)}</span><div><button class="task-title" type="button" data-action="edit-action" data-id="${escape(row.id)}"><strong>${actionTypes[row.type]}</strong></button><small>${shortDate(row.date)} · ${escape(member(row.member_id)?.name)}</small><p>${escape(row.notes)}</p></div></li>`).join('')}</ul>` : empty('file', 'Todavía no hay acciones', 'Registra correos, propuestas, contratos o notas.')}</section>
    <section class="panel"><div class="panel-heading"><div><h2>Tareas del cliente</h2></div>${button('Nueva tarea', 'new-task', 'plus', 'button secondary', client.id)}</div>${taskList(tasks, true)}</section></div></div>`;
}

function openDialog(title, body) {
  releaseVoice?.();
  releaseVoice = null;
  if (!dialog.open) dialogReturnFocus = document.activeElement;
  delete dialog.dataset.meetingId;
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(title)}</h2>${button('<span class="sr-only">Cerrar</span>', 'close-dialog', 'close', 'icon-button')}</div>${body}`;
  if (!dialog.open) dialog.showModal();
  else (dialog.querySelector('input, select, textarea') ?? dialog.querySelector('button'))?.focus();
}

function form(kind, id, fields, submit = 'Guardar') {
  return `<form class="form dialog-form" data-form="${kind}" data-id="${escape(id)}">${fields}
    <p class="form-error" role="alert"></p><div class="form-actions">${button('Cancelar', 'close-dialog', null)}<button type="submit" class="button primary">${submit}</button></div></form>`;
}

function field(label, name, value = '', type = 'text', required = false, max = 120) {
  return `<label>${label}<input type="${type}" name="${name}" value="${escape(value)}"${required ? ' required' : ''}${type === 'text' ? ` maxlength="${max}"` : ''}></label>`;
}

function select(label, name, entries, value, placeholder = 'Seleccionar', required = true) {
  return `<label><span id="label-${name}">${label}</span><select name="${name}" aria-labelledby="label-${name}"${required ? ' required' : ''}>${options(entries, value, placeholder)}</select></label>`;
}

function notesField(label, value, placeholder, required = false) {
  return `<label>${label}<textarea name="notes" rows="4" maxlength="4000" placeholder="${escape(placeholder)}"${required ? ' required' : ''}>${escape(value)}</textarea></label>`;
}

function memberField(value) {
  const preferred = demoMode ? state.data.members[0]?.id : state.data.members.find(row => row.user_id === state.account?.user?.id)?.id;
  return select('Comercial', 'member_id', state.data.members.toSorted(byName).map(row => [row.id, row.name]), value ?? preferred);
}

function fixedCompanyField(id) {
  return `<label>Cliente<input value="${escape(company(id)?.name)}" readonly></label><input type="hidden" name="company_id" value="${escape(id)}">`;
}

function companyField(value, allowNew = false) {
  const entries = state.data.companies.toSorted(byName).map(row => [row.id, row.name]);
  if (allowNew) entries.push(['__new__', '+ Crear cliente']);
  return select('Cliente', 'company_id', entries, value ?? (!state.data.companies.length && allowNew ? '__new__' : ''), 'Seleccionar cliente');
}

function meetingForm(record, companyId, showVoice = false) {
  const isNewCompany = !state.data.companies.length && !companyId && !record;
  const status = record?.status ?? 'scheduled';
  const hasLinkedRecords = record && [...state.data.tasks, ...state.data.actions].some(row => row.meeting_id === record.id);
  const clientFields = `<div class="form-grid" id="new-client-fields" ${isNewCompany ? '' : 'hidden'}>${field('Nombre de la empresa', 'company_name', '', 'text', isNewCompany)}${field('Persona de contacto', 'contact')}</div>`;
  const result = select('Resultado', 'result', Object.entries(results).map(([id, [label]]) => [id, label]), record?.result, 'Seleccionar resultado', status === 'held');
  const taskFields = `<details class="workflow-fields"><summary><span>${icon('tasks', 18)} Próximo paso</span>${icon('down', 15)}</summary>
    <div>${field('Título del próximo paso', 'next_title', '', 'text', false, 180)}
      <div class="form-grid">${field('Fecha límite del próximo paso', 'next_due_date', dateFromToday(1), 'date')}
      ${select('Responsable del próximo paso', 'next_member_id', state.data.members.toSorted(byName).map(row => [row.id, row.name]), '', 'Comercial de la reunión', false)}</div></div></details>`;
  const actionFields = `<details class="workflow-fields"><summary><span>${icon('mail', 18)} Gestión ya realizada</span>${icon('down', 15)}</summary>
    <div><div class="form-grid">${select('Tipo de gestión', 'logged_action_type', Object.entries(actionTypes), 'email', '')}
      ${field('Fecha de la gestión', 'logged_action_date', dateFromToday(), 'date')}</div>
      <label>Detalle de la gestión<textarea name="logged_action_notes" rows="2" maxlength="4000" placeholder="Ej. Propuesta y contrato enviados por correo."></textarea></label></div></details>`;
  const voice = `<details class="workflow-fields voice-panel" data-voice ${showVoice ? 'open' : ''}>
    <summary><span>${icon('mic', 18)} Nota de voz</span>${icon('down', 15)}</summary><div>${demoMode ?
      '<p class="voice-help">La transcripción está disponible al entrar con una cuenta del equipo en un espacio conectado a Supabase y OpenRouter.</p>' :
      `<p class="voice-help">Cuenta qué pasó, qué enviaste y cuándo toca el próximo paso. Puedes grabar o adjuntar hasta 90 segundos.</p>
        <div class="voice-controls"><button type="button" class="button secondary" data-record>${icon('mic', 16)}<span>Grabar audio</span></button>
        <label class="button secondary voice-upload">${icon('file', 16)} Adjuntar audio<input type="file" accept="audio/*,.wav,.mp3,.m4a,.webm,.ogg,.mp4" aria-label="Adjuntar audio"></label></div>
        <audio controls hidden aria-label="Escuchar la nota de voz"></audio>
        <button type="button" class="button primary voice-process" data-process-voice disabled>${icon('check', 16)} Procesar y guardar</button>
        <p class="voice-help">El audio se procesa con OpenRouter. Se guarda la transcripción en el CRM.</p>
        <p class="voice-status" role="status" aria-live="polite"></p>`}
    </div></details>`;
  openDialog(record ? 'Editar reunión' : 'Nueva reunión', form('meeting', record?.id,
    `${hasLinkedRecords ? fixedCompanyField(record.company_id) : companyField(record?.company_id ?? companyId, true) + clientFields}
    <div class="form-grid">${field('Fecha', 'date', record?.date ?? dateFromToday(), 'date', true)}${field('Hora (opcional)', 'time', record?.time?.slice(0, 5), 'time')}</div>
    <div class="form-grid">${memberField(record?.member_id)}${field('Servicio (opcional)', 'service', record?.service)}</div>
    ${voice}
    <div class="form-grid">${select('Estado', 'status', [['scheduled', 'Pendiente'], ['held', 'Realizada'], ['canceled', 'Cancelada']], status, '')}
    <div id="result-field" ${status === 'held' ? '' : 'hidden'}>${result}</div></div>
    ${notesField('Acuerdos y notas', record?.notes, '¿Qué se acordó en la reunión?')}
    ${taskFields}${actionFields}`, 'Guardar reunión'));
  const meetingFields = dialog.querySelector('form');
  meetingFields.dataset.requestId = crypto.randomUUID();
  releaseVoice = mountMeetingVoice(meetingFields, (result, context) => applyVoiceDraft(meetingFields, record, result, context));
  if (showVoice) dialog.querySelector('[data-record], [data-voice] summary')?.focus();
}

function applyVoiceDraft(form, record, { transcript, draft, warning }, { meetingDate, companyId, companyName }) {
  const fields = form.elements;
  form.dataset.voiceTranscript = transcript;
  fields.status.value = 'held';
  fields.status.dispatchEvent(new Event('change', { bubbles: true }));
  const notes = draft?.notes || transcript;
  const previous = fields.notes.value.trim();
  if (!previous.includes(notes)) fields.notes.value = [previous, notes].filter(Boolean).join('\n\n');

  const review = [];
  if (warning || draft?.review) review.push(warning || draft.review);
  if (fields.date.value !== meetingDate) review.push('La fecha de la reunión cambió mientras se procesaba el audio.');
  if (fields.company_id.value !== companyId || fields.company_name?.value !== companyName) {
    review.push('Comprueba el cliente antes de guardar.');
  }
  if (fields.date.value > dateFromToday()) review.push('Comprueba la fecha de la reunión: está en el futuro.');
  if (fields.notes.value.length > 4000) review.push('Acorta los acuerdos a 4000 caracteres para guardarlos.');
  if (draft?.result) {
    if (fields.result.value && fields.result.value !== draft.result) review.push('Comprueba el cambio de resultado.');
    fields.result.value = draft.result;
  }
  const task = draft?.task;
  const action = draft?.action;
  const sameTask = record && task && state.data.tasks.some(row => row.meeting_id === record.id &&
    row.due_date === task.due_date && normalize(row.title) === normalize(task.title));
  const sameAction = record && action && state.data.actions.some(row => row.meeting_id === record.id &&
    row.date === action.date && row.type === action.type && normalize(row.notes) === normalize(action.notes));
  if (task && !sameTask) {
    if (fields.next_title.value.trim()) review.push('Ya habías escrito un próximo paso. Compruébalo antes de guardar.');
    else {
      fields.next_title.value = task.title;
      fields.next_due_date.value = task.due_date || '';
    }
    fields.next_title.closest('details').open = true;
  }
  if (action && !sameAction) {
    if (fields.logged_action_notes.value.trim()) review.push('Ya habías escrito una gestión. Compruébala antes de guardar.');
    else {
      fields.logged_action_type.value = action.type || '';
      fields.logged_action_date.value = action.date;
      fields.logged_action_notes.value = action.notes;
    }
    fields.logged_action_notes.closest('details').open = true;
  }
  return review.join(' ');
}

function meetingDetail(record) {
  if (!record) return;
  const client = company(record.company_id);
  const linkedTasks = sortedTasks(state.data.tasks.filter(row => row.meeting_id === record.id));
  const linkedActions = state.data.actions.filter(row => row.meeting_id === record.id);
  openDialog(client?.name || 'Detalle de reunión', `<div class="detail-body"><div class="detail-meta">${resultBadge(record)}
    <span>${icon('calendar', 17)} ${fullDate(record.date)}${record.time ? ' · ' + escape(record.time.slice(0, 5)) : ''}</span>${person(member(record.member_id))}</div>
    ${client?.contact ? `<p><strong>Contacto</strong> ${escape(client.contact)}</p>` : ''}
    ${record.service ? `<p><strong>Servicio</strong> ${escape(record.service)}</p>` : ''}
    <div class="detail-notes"><h3>Acuerdos y notas</h3><p>${escape(record.notes || 'Aún no se han registrado acuerdos.')}</p></div>
    ${record.voice_transcript ? `<details class="workflow-fields voice-transcript"><summary><span>${icon('mic', 18)} Última transcripción</span>${icon('down', 15)}</summary><div><p>${escape(record.voice_transcript)}</p></div></details>` : ''}
    ${linkedTasks.length ? `<div class="meeting-links"><h3>Próximos pasos</h3>${taskList(linkedTasks, true)}</div>` : ''}
    ${linkedActions.length ? `<div class="meeting-links"><h3>Gestiones registradas</h3>${linkedActions.map(row =>
      `<div class="meeting-action"><span class="next-icon blue">${icon('file', 14)}</span><div><strong>${actionTypes[row.type]}</strong><p>${escape(row.notes)}</p></div><small>${shortDate(row.date)}</small></div>`).join('')}</div>` : ''}
    <div class="detail-buttons">${button('Ver cliente', 'view-client', 'building', 'button secondary', record.company_id)}
    ${button('Crear tarea', 'task-from-meeting', 'plus', 'button secondary', record.id)}
    ${button('Dictar resultado', 'voice-meeting', 'mic', 'button secondary', record.id)}
    ${button('Editar reunión', 'edit-meeting', 'pencil', 'button primary', record.id)}</div></div>`);
  dialog.dataset.meetingId = record.id;
}

function taskForm(record, companyId, memberId, meetingId) {
  if (!state.data.companies.length) {
    openDialog('Nueva tarea', `<div class="detail-body"><p>Crea un cliente para asociarle el próximo paso.</p>${button('Crear cliente', 'new-company', 'plus', 'button primary')}</div>`);
    return;
  }
  const linkedMeeting = record?.meeting_id || meetingId;
  const clientId = record?.company_id ?? companyId;
  openDialog(record ? 'Editar tarea' : 'Nueva tarea', form('task', record?.id,
    `${field('Tarea', 'title', record?.title, 'text', true, 180)}
    ${linkedMeeting ? fixedCompanyField(clientId) + `<input type="hidden" name="meeting_id" value="${escape(linkedMeeting)}">` : companyField(clientId)}
    <div class="form-grid">${field('Fecha límite', 'due_date', record?.due_date ?? dateFromToday(), 'date', true)}${memberField(record?.member_id ?? memberId)}</div>
    ${notesField('Notas', record?.notes, 'Añade detalles sobre el siguiente paso.')}`, 'Guardar tarea'));
}

function companyForm(record) {
  openDialog(record ? 'Editar cliente' : 'Nuevo cliente', form('company', record?.id,
    field('Nombre de la empresa', 'name', record?.name, 'text', true) + field('Persona de contacto', 'contact', record?.contact), 'Guardar cliente'));
}

function actionForm(record, companyId) {
  openDialog(record ? 'Editar acción' : 'Registrar acción', form('action', record?.id,
    `<input type="hidden" name="company_id" value="${escape(record?.company_id ?? companyId)}">
    ${select('Tipo de acción', 'type', Object.entries(actionTypes), record?.type ?? 'email', '')}
    <div class="form-grid">${field('Fecha', 'date', record?.date ?? dateFromToday(), 'date', true)}${memberField(record?.member_id)}</div>
    ${notesField('Qué se hizo', record?.notes, 'Describe la acción realizada.', true)}`, 'Guardar acción'));
}

function navigate(page, preserveFilter = false) {
  if (!preserveFilter) {
    state.meetingsFilter = 'all';
    state.tasksFilter = 'open';
    state.pipelineFilter = 'all';
  }
  state.page = page;
  state.query = '';
  state.member = '';
  state.menuOpen = false;
  updateHash(page === 'clientes' && state.clientId ? 'clientes/' + encodeURIComponent(state.clientId) : page);
  render();
}

function updateHash(path) {
  if (location.hash.slice(1) !== path) history.pushState(null, '', '#' + path);
}

function readRoute() {
  const [route, encodedId] = location.hash.slice(1).split('/');
  if (route !== 'clientes') {
    state.clientId = null;
    return getPage();
  }
  try {
    const id = encodedId ? decodeURIComponent(encodedId) : null;
    state.clientId = company(id) ? id : null;
    state.clientOrigin = 'clientes';
  } catch {
    state.clientId = null;
  }
  return 'clientes';
}

async function start(verifiedCode = false) {
  state.data = null;
  if (configurationError) {
    showGate('configuration', 'Falta configurar la conexión con Supabase. Revisa las variables de Vercel.');
    return;
  }
  showGate('loading');
  try {
    state.account = await session();
    authMode = demoMode ? 'legacy' : await teamAuthMode();
    const emailLink = takeEmailLinkResult(state.account);
    if (!demoMode && !state.account) {
      showGate(authMode === 'legacy' ? 'login' : 'login-email',
        emailLink === 'invalid' ? 'El enlace ha caducado o ya se usó. Solicita uno nuevo.' : '');
      return;
    }
    if (authMode !== 'legacy' && !await activateTeamEmailMember()) {
      const email = state.account.user.email || '';
      let reason = 'Entra con un correo @gascoolcalling.com.';
      if (email && !corporateEmail.test(email)) reason = `La sesión está abierta con ${email}. El CRM solo admite correos @gascoolcalling.com.`;
      if (corporateEmail.test(email)) {
        reason = emailLink === 'invalid' ?
          `El enlace no abrió una sesión válida. Solicita uno nuevo para ${email}.` :
          `Esta sesión aún no tiene acceso al CRM. Abre el enlace nuevo que enviaremos a ${email}.`;
      }
      showGate('access', reason, email);
      return;
    }
    if (authMode === 'link' && (emailLink === 'verified' || verifiedCode)) {
      showGate('password-setup', '', state.account.user.email);
      app.querySelector('input[name="password"]')?.focus();
      return;
    }
    const data = await loadData();
    if (!demoMode && !data.members.some(row => row.user_id === state.account.user.id)) {
      showGate('error', 'Tu cuenta todavía no está vinculada al equipo comercial.');
      return;
    }
    state.data = data;
    state.page = readRoute();
    render();
  } catch {
    showGate('error', 'No se pudo cargar el espacio. Comprueba la conexión e inténtalo de nuevo.');
  }
}

async function persist(table, record) {
  const saved = await saveRecord(table, record);
  mergeRecord(table, saved);
  return saved;
}

function mergeRecord(table, saved) {
  if (!saved) return;
  const rows = state.data[table];
  const index = rows.findIndex(row => row.id === saved.id);
  if (index < 0) rows.push(saved);
  else rows[index] = saved;
}

function formMessage(error) {
  if (error.code === '23505') return 'Ya existe un cliente con ese nombre.';
  if (error.code === '42501') return 'Tu cuenta no tiene acceso para guardar este cambio.';
  if (error.code === '23514' || error.code === '22008') return 'Revisa la fecha y los campos obligatorios.';
  if (error.code === '23503') return 'La reunión tiene gestiones vinculadas o alguno de los datos seleccionados ya no está disponible.';
  if (error.code === 'P0002') return 'La reunión ya no está disponible. Actualiza la página.';
  if (error.code === 'PGRST202') return 'El espacio necesita la migración del flujo de reuniones en Supabase.';
  return error.userMessage || 'No se pudo guardar. Inténtalo de nuevo.';
}

dialog.addEventListener('close', () => {
  if (!dialog.open) {
    releaseVoice?.();
    releaseVoice = null;
  }
  if (dialogReturnFocus?.isConnected) dialogReturnFocus.focus();
});

dialog.addEventListener('cancel', event => {
  if (dialog.querySelector('form[data-saving="true"]')) event.preventDefault();
});

document.addEventListener('click', async event => {
  const nav = event.target.closest('a[href^="#"]');
  if (nav && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    state.clientId = null;
    navigate(nav.hash.slice(1));
    document.querySelector('.page-heading h1')?.setAttribute('tabindex', '-1');
    document.querySelector('.page-heading h1')?.focus();
    return;
  }
  const control = event.target.closest('[data-action]');
  if (!control) return;
  const { action, id } = control.dataset;
  switch (action) {
    case 'menu': state.menuOpen = !state.menuOpen; render(); break;
    case 'retry': await start(); break;
    case 'change-login-email':
      if (control.form.dataset.saving !== 'true') {
        showGate('login-email', '', control.form.dataset.email);
        app.querySelector('input[name="email"]')?.focus();
      }
      break;
    case 'skip-password-setup':
      if (control.form.dataset.saving !== 'true') await start();
      break;
    case 'account':
      openDialog(demoMode ? 'Modo demo' : 'Tu cuenta', `<div class="detail-body"><p>${demoMode ? 'Estás trabajando con datos de ejemplo. Los cambios se guardan en este navegador.' : escape(state.account.user.email)}</p>
        ${authMode === 'link' ? button('Crear o cambiar contraseña', 'account-password-setup', null) : ''}
        ${demoMode ? '' : button('Cerrar sesión', 'signout', 'logout')}</div>`);
      break;
    case 'account-password-setup': {
      control.disabled = true;
      try {
        const verified = await hasEmailVerificationSession();
        if (!dialog.open || !control.isConnected) break;
        dialog.close();
        state.data = null;
        const email = state.account.user.email;
        if (verified) showGate('password-setup', '', email);
        else showGate('password-link', `Solicita un enlace para ${email} y ábrelo para cambiar tu contraseña.`, email);
      } catch {
        control.disabled = false;
        notify('No se pudo comprobar la sesión.');
      }
      break;
    }
    case 'switch-login-account':
    case 'signout':
      control.disabled = true;
      try {
        await signOut(action === 'switch-login-account' ? 'local' : 'global');
      } catch {
        control.disabled = false;
        notify('No se pudo cerrar la sesión.');
      }
      break;
    case 'close-dialog':
      if (!dialog.querySelector('form[data-saving="true"]')) dialog.close();
      break;
    case 'meeting-filter':
      if (state.page === 'resumen') state.summaryMeetingsFilter = id;
      else state.meetingsFilter = id;
      render();
      document.querySelector(`[data-action="meeting-filter"][data-id="${id}"]`)?.focus();
      break;
    case 'task-filter': state.tasksFilter = id; render(); document.querySelector(`[data-action="task-filter"][data-id="${id}"]`)?.focus(); break;
    case 'metric':
      if (id === 'open') { state.tasksFilter = id; navigate('tareas', true); }
      else { state.meetingsFilter = id; navigate('reuniones', true); }
      break;
    case 'all-meetings': navigate('reuniones'); break;
    case 'all-tasks': navigate('tareas'); break;
    case 'focus-pipeline':
      state.pipelineFilter = 'unplanned';
      navigate('pipeline', true);
      break;
    case 'pipeline-filter':
      state.pipelineFilter = id;
      render();
      document.querySelector(`[data-action="pipeline-filter"][data-id="${id}"]`)?.focus();
      break;
    case 'back-clients':
      state.clientId = null;
      navigate(state.clientOrigin, state.clientOrigin === 'pipeline');
      break;
    case 'view-client':
      if (dialog.open) dialog.close();
      state.clientOrigin = state.page === 'pipeline' ? 'pipeline' : 'clientes';
      state.clientId = id;
      navigate('clientes', state.clientOrigin === 'pipeline');
      break;
    case 'view-meeting': meetingDetail(state.data.meetings.find(row => row.id === id)); break;
    case 'new-meeting': meetingForm(null, id); break;
    case 'edit-meeting': meetingForm(state.data.meetings.find(row => row.id === id)); break;
    case 'voice-meeting': {
      const row = state.data.meetings.find(item => item.id === id);
      if (row) meetingForm(row, null, true);
      break;
    }
    case 'new-task': {
      const owner = state.page === 'pipeline' ? pipelineRecords(state.data, dateFromToday()).find(row => row.company.id === id)?.memberId : null;
      taskForm(null, id, owner);
      break;
    }
    case 'task-from-meeting': {
      const row = state.data.meetings.find(item => item.id === id);
      if (row) taskForm(null, row.company_id, row.member_id, row.id);
      break;
    }
    case 'edit-task': taskForm(state.data.tasks.find(row => row.id === id)); break;
    case 'new-company': companyForm(); break;
    case 'edit-company': companyForm(company(id)); break;
    case 'new-action': actionForm(null, id); break;
    case 'edit-action': actionForm(state.data.actions.find(row => row.id === id)); break;
    case 'toggle-task': {
      const row = state.data.tasks.find(item => item.id === id);
      if (!row) break;
      control.disabled = true;
      try {
        const completed_at = row.completed_at ? null : new Date().toISOString();
        await persist('tasks', { id, completed_at });
        render();
        if (dialog.open && dialog.dataset.meetingId) {
          meetingDetail(state.data.meetings.find(item => item.id === dialog.dataset.meetingId));
        }
        const scope = dialog.open ? dialog : app;
        [...scope.querySelectorAll('[data-action="toggle-task"]')].find(item => item.dataset.id === id)?.focus();
        notify(completed_at ? 'Tarea completada' : 'Tarea reabierta');
      } catch (error) {
        control.disabled = false;
        notify(formMessage(error));
      }
      break;
    }
  }
});

document.addEventListener('change', event => {
  const input = event.target;
  const activeForm = input.form;
  if (input.id === 'report-period') {
    state.reportDays = Number(input.value);
    input.closest('.team-report').outerHTML = teamReport();
    document.querySelector('#report-period')?.focus();
  } else if (input.id === 'member-filter') {
    state.member = input.value;
    render();
    document.querySelector('#member-filter')?.focus();
  } else if (activeForm?.dataset.form === 'meeting' && input.name === 'status') {
    const held = input.value === 'held';
    document.querySelector('#result-field').hidden = !held;
    activeForm.elements.result.required = held;
  } else if (activeForm?.dataset.form === 'meeting' && input.name === 'company_id') {
    const isNew = input.value === '__new__';
    document.querySelector('#new-client-fields').hidden = !isNew;
    activeForm.elements.company_name.required = isNew;
  }
});

document.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  state.query = event.target.value;
  const list = document.querySelector('#meeting-results, #client-results, #pipeline-results');
  if (!list) return;
  if (state.page === 'pipeline') list.innerHTML = pipelineBoard();
  else list.innerHTML = state.page === 'reuniones' ? table(meetingRows()) : clientCards();
});

document.addEventListener('submit', async event => {
  const currentForm = event.target;
  const kind = currentForm.dataset.form;
  if (!kind) return;
  event.preventDefault();
  const submit = currentForm.querySelector('button[type="submit"]');
  const alert = currentForm.querySelector('.form-error');
  if (submit.disabled) return;
  const values = Object.fromEntries(new FormData(currentForm));
  const id = currentForm.dataset.id || undefined;
  submit.disabled = true;
  currentForm.dataset.saving = 'true';
  alert.textContent = '';
  try {
    if ((kind === 'login-email' && (authMode !== 'link' || event.submitter?.value === 'link')) ||
      kind === 'recover-link' ||
      (kind === 'login-code' && event.submitter?.value === 'resend')) {
      const email = (values.email ?? currentForm.dataset.email).trim().toLowerCase();
      if (!corporateEmail.test(email)) {
        alert.textContent = 'Usa una dirección @gascoolcalling.com.';
        return;
      }
      try {
        await sendTeamAccessEmail(email);
      } catch (error) {
        alert.textContent = error.status === 429 ? 'Espera un momento antes de pedir otro correo.' :
          'No se pudo enviar el correo. Comprueba la dirección o inténtalo en unos minutos.';
        return;
      }
      showGate('login-code', '', email);
      app.querySelector('.gate h1')?.setAttribute('tabindex', '-1');
      app.querySelector('.gate h1')?.focus();
      if (kind === 'login-code') notify('Correo reenviado');
      return;
    }
    if (kind === 'login-code') {
      if (!/^[0-9]{6,10}$/.test(values.code.trim())) {
        alert.textContent = 'Introduce el código que aparece en tu correo.';
        return;
      }
      try {
        await verifyTeamEmailCode(currentForm.dataset.email, values.code.trim());
      } catch (error) {
        alert.textContent = error.status === 429 ? 'Has hecho varios intentos. Espera un momento y vuelve a probar.' :
          'El código no es válido o ha caducado. Usa el más reciente o pide otro.';
        return;
      }
      await start(true);
      return;
    }
    if (kind === 'password-setup') {
      if (currentForm.dataset.passwordSaved !== 'true') {
        if (values.password !== values.confirm_password) {
          alert.textContent = 'Las contraseñas no coinciden.';
          return;
        }
        try {
          await setTeamPassword(values.password);
          currentForm.dataset.passwordSaved = 'true';
          for (const input of currentForm.querySelectorAll('input[type="password"]')) {
            input.value = '';
            input.disabled = true;
            input.closest('label').hidden = true;
          }
        } catch (error) {
          alert.textContent = error.code === 'same_password' ? 'Elige una contraseña distinta de la anterior.' :
            'No se pudo guardar la contraseña. Prueba otra o solicita un enlace nuevo.';
          return;
        }
      }
      try {
        await enableTeamPassword();
      } catch {
        submit.textContent = 'Reintentar activación';
        alert.textContent = 'La contraseña se guardó, pero falta habilitar el acceso. Vuelve a intentarlo.';
        return;
      }
      await start();
      return;
    }
    if (kind === 'login' || kind === 'login-email') {
      const email = values.email.trim().toLowerCase();
      if (kind === 'login-email' && !corporateEmail.test(email)) {
        alert.textContent = 'Usa una dirección @gascoolcalling.com.';
        return;
      }
      try {
        await signIn(email, values.password);
      } catch {
        alert.textContent = kind === 'login-email' ? 'Revisa tu contraseña o solicita un enlace de acceso.' :
          'No se pudo iniciar sesión. Revisa tu correo y contraseña.';
        return;
      }
      await start();
      return;
    }
    for (const [name, value] of Object.entries(values)) values[name] = value.trim();
    const requiredText = ({ company: ['name'], meeting: values.company_id === '__new__' ? ['company_name'] : [], task: ['title'], action: ['notes'] })[kind];
    if (requiredText.some(name => !values[name])) {
      alert.textContent = 'Completa los campos obligatorios.';
      return;
    }
    let message;
    if (kind === 'meeting') {
      if (values.notes.length > 4000) {
        alert.textContent = 'Los acuerdos admiten hasta 4000 caracteres.';
        return;
      }
      if ((values.next_title && !values.next_due_date) || (values.logged_action_notes && !values.logged_action_date)) {
        alert.textContent = 'Indica la fecha del próximo paso o de la gestión que vas a registrar.';
        return;
      }
      const newCompany = values.company_id === '__new__' ?
        { name: values.company_name, contact: values.contact, color: colors[state.data.companies.length % colors.length] } : null;
      const saved = await saveMeetingWorkflow({
        requestId: currentForm.dataset.requestId,
        meeting: {
          id, company_id: newCompany ? null : values.company_id, member_id: values.member_id, date: values.date,
          time: values.time || null, status: values.status, result: values.status === 'held' ? values.result : null,
          service: values.service, notes: values.notes,
        },
        newCompany,
        task: values.next_title ? { title: values.next_title, due_date: values.next_due_date, member_id: values.next_member_id || null } : null,
        action: values.logged_action_notes ? { type: values.logged_action_type, date: values.logged_action_date, notes: values.logged_action_notes } : null,
        transcript: currentForm.dataset.voiceTranscript,
      });
      mergeRecord('companies', saved.company);
      mergeRecord('meetings', saved.meeting);
      mergeRecord('tasks', saved.task);
      mergeRecord('actions', saved.action);
      message = currentForm.dataset.voiceTranscript ? 'Nota de voz guardada en la reunión' : saved.task || saved.action ? 'Reunión y gestiones guardadas' : 'Reunión guardada';
    } else if (kind === 'company') {
      const saved = await persist('companies', { id, ...values, color: company(id)?.color ?? colors[state.data.companies.length % colors.length] });
      if (state.page === 'clientes') {
        state.clientId = saved.id;
        updateHash('clientes/' + encodeURIComponent(saved.id));
      }
      message = 'Cliente guardado';
    } else {
      await persist(kind === 'task' ? 'tasks' : 'actions', { id, ...values });
      message = kind === 'task' ? 'Tarea guardada' : 'Acción registrada';
    }
    dialog.close();
    render();
    notify(message);
  } catch (error) {
    alert.textContent = formMessage(error);
  } finally {
    submit.disabled = false;
    delete currentForm.dataset.saving;
  }
});

window.addEventListener('hashchange', () => {
  if (!state.data) return;
  state.page = readRoute();
  state.meetingsFilter = 'all';
  state.tasksFilter = 'open';
  state.pipelineFilter = 'all';
  state.member = '';
  state.query = '';
  state.menuOpen = false;
  render();
});
onSignOut(() => {
  if (dialog.open) dialog.close();
  if (state.account) start();
});

await start();
