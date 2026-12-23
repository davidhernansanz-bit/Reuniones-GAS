import { escape, normalize, byName, button, options, field, select } from './ui.js';
import { roles, sources, stageNames, sellerName, sellerIds, attended, clientRecords, dateMatches, proposalText, proposalValues } from './sales.js';
import { additionalSellers, clientPicker, salesFields, setupSalesForm, sourceField, clientChanges } from './sales-form.js';
import { progressBar, recordingProgress } from './progress.js';
import './styles.css';
import { corporateDomains, isCorporateEmail } from './corporate-email.js';
import { actionTypes, documents, results, sentDocuments, suggestedDocuments, taskGroup } from './commercial.js';
import { icon } from './icons.js';
import { dateFromToday } from './demo.js';
import { pipelineRecords, stages, otherStages } from './pipeline.js';
import { mountMeetingVoice } from './meeting-voice.js';
import { selectedRecording } from './meeting-media.js';
import { recordingLabel, uploads, uploadRecording, verifyRecordingServer } from './recordings.js';
import { updateMyProfile, activateTeamEmailMember, completeDelivery, deleteCompany, listRecordings, queueRecording, recordingText, configurationError, demoMode, loadData, onSignOut, saveMeetingWorkflow, saveRecord, session, setTeamPassword, signIn, signOut, signUp, takeEmailLinkResult } from './store.js';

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
const taskFilters = { open: 'Pendientes', upcoming: 'Próximas', completed: 'Completadas' };
const statuses = {
  scheduled: ['Pendiente', 'blue'],
  held: ['Realizada', 'slate'],
  canceled: ['Cancelada', 'slate'],
};
const historical = { no_agreement: ['Sin acuerdo (anterior)', 'slate'] };
const resultOptions = Object.entries(results).map(([id, [label]]) => [id, label]);
const actionLabel = type => actionTypes[type] ?? (documents[type.replace('_reset', '')]?.[0] + ' · Envío desmarcado');
const colors = ['purple', 'blue', 'orange', 'green', 'rose', 'slate'];
const state = {
  page: 'resumen', meetingsFilter: 'all', tasksFilter: 'open', member: '', query: '', menuOpen: false,
  account: null, data: null, clientId: null, clientOrigin: 'clientes', pipelineFilter: 'active', clientFilter: 'active', reportDays: 30,
  summaryMeetingsFilter: 'scheduled', filters: {},
};
let toastTimer;
let dialogReturnFocus;
let releaseVoice;

const company = id => state.data.companies.find(row => row.id === id);
const activeCompanies = () => state.data.companies.filter(row => !row.archived_at);
const visibleMeeting = row => row.status !== 'scheduled' || !company(row.company_id)?.archived_at;
const visibleTask = row => row.completed_at || !company(row.company_id)?.archived_at;
const member = id => state.data.members.find(row => row.id === id);
const localDate = date => new Date(date + 'T12:00:00');
const shortDate = date => date ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(localDate(date)).replace('.', '') : 'Sin fecha';
const fullDate = date => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(localDate(date));
const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
const tone = color => colors.includes(color) ? color : 'slate';
const person = record => record ? `<span class="person"><span class="avatar ${tone(record.color)}" aria-hidden="true">${escape(initials(record.name))}</span><span>${escape(sellerName(record))}</span></span>` : 'Sin asignar';
const people = row => `<span class="sales-team">${sellerIds(row).map(id => person(member(id))).join('')}</span>`;
const badge = ([label, color]) => `<span class="badge ${color}"><span></span>${label}</span>`;
const resultBadge = meeting => badge(results[meeting.result] ?? historical[meeting.result] ?? statuses[meeting.status] ?? statuses.held);
const currentMember = () => demoMode ? state.data.members[0] : state.data.members.find(row => row.user_id === state.account?.user?.id);
const getPage = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'resumen';

function brand() {
  return '<span class="brand-mark"><img src="/gas-mark.svg" width="32" height="22" alt=""></span><span class="brand-name">GAS <strong>Reuniones</strong><small>CRM COMERCIAL</small></span>';
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.innerHTML = icon('check', 18) + '<span>' + escape(message) + '</span>';
  toast.classList.add('visible');
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3600);
}

function showGate(kind, message = '', email = '') {
  const signup = kind === 'signup';
  const error = `<p class="form-error" role="alert">${escape(message)}</p>`;
  let title = 'Espacio de trabajo';
  let content = `<p>${escape(message)}</p>${kind === 'error' ? button('Reintentar', 'retry', null) : ''}${state.account ? button('Cerrar sesión', 'signout', 'logout') : ''}`;
  if (kind === 'login' || signup) {
    title = signup ? 'Crea tu cuenta' : 'Accede a tu equipo';
    content = `<form data-form="${kind}" class="form">
      <p class="gate-help">Usa tu correo <strong>${corporateDomains}</strong>.</p>
      <label>Correo corporativo<input name="email" type="email" autocomplete="email" value="${escape(email)}" required></label>
      <label>Contraseña<input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="8"' : ''} required></label>
      ${signup ? '<label>Repite la contraseña<input name="confirm_password" type="password" autocomplete="new-password" minlength="8" required></label>' : ''}
      ${error}<button class="button primary" type="submit">${signup ? 'Crear cuenta' : 'Entrar'} ${icon('arrow', 16)}</button>
      ${button(signup ? 'Ya tengo cuenta' : 'Crear una cuenta', signup ? 'show-login' : 'show-signup', null, 'text-button')}</form>`;
  } else if (kind === 'signup-sent') {
    title = 'Confirma tu correo';
    content = `<p class="gate-help">Abre el correo de confirmación de Supabase que se ha enviado a <strong>${escape(email)}</strong>. Tras confirmarlo, podrás entrar con tu contraseña.</p>
      ${button('Volver a iniciar sesión', 'show-login', null, 'button secondary', email)}`;
  } else if (kind === 'password-setup') {
    title = 'Configura tu contraseña';
    content = `<form data-form="password-setup" class="form">
      <p class="gate-help">Elige la contraseña que usarás con <strong>${escape(email)}</strong>.</p>
      <label>Nueva contraseña<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
      <label>Repite la contraseña<input name="confirm_password" type="password" autocomplete="new-password" minlength="8" required></label>
      ${error}<button class="button primary" type="submit">Guardar contraseña ${icon('arrow', 16)}</button>
      ${button('Volver al CRM', 'skip-password-setup', null, 'text-button')}</form>`;
  } else if (kind === 'access') {
    title = 'Acceso de equipo';
    content = `<p class="gate-help">${escape(message)}</p>${button('Usar otro correo', 'switch-login-account', null, 'button secondary')}`;
  } else if (kind === 'loading') {
    title = 'Cargando reuniones…';
  }
  app.innerHTML = `<main class="gate"><section class="gate-card"><div class="brand gate-brand">${brand()}</div>
    <h1>${title}</h1>${content}</section></main>`;
}

let jobs = [];
let pollTimer;
let refreshSince;
let generation = 0;
const activeJob = job => ['uploading', 'transcribing', 'analyzing'].includes(job.status);
const meetingById = id => state.data?.meetings.find(row => row.id === id);

function recordingMeter(job) {
  return progressBar(recordingProgress(job));
}

function showLocalUpload() {
  const panel = dialog.querySelector('[data-upload]');
  if (!panel) return;
  const entry = uploads.get(dialog.dataset.meetingId);
  panel.innerHTML = entry ? `<section class="meeting-recording"><strong>${escape(entry.label)}</strong>
    ${recordingMeter(entry)}<small>Mantén la pestaña abierta hasta que termine la subida.</small></section>` : '';
}

function showRecordingStatus() {
  showLocalUpload();
  const panel = document.querySelector('#recording-status');
  if (!panel || !state.account) return;
  const item = (id, label, help, job, key = '') => {
    const name = company(meetingById(id)?.company_id)?.name;
    if (!name) return '';
    return `<div class="recording-status">${icon('video', 19)}<div><strong>${escape(name)} · ${escape(label)}</strong>
      ${recordingMeter(job)}<small>${escape(help)}</small></div>${button('Ver reunión','view-meeting',null,'text-button',id)}
      ${key ? button('<span class="sr-only">Ocultar aviso</span>','hide-recording','close','icon-button',key) : ''}</div>`;
  };
  const local = [...uploads].map(([id, entry]) => item(id, entry.label, 'Paso 1 de 3 · Mantén esta pestaña abierta hasta terminar la subida.', entry));
  const remote = jobs.filter(job => !uploads.has(job.meeting_id) && job.owner_id === state.account.user.id &&
    (activeJob(job) || (Date.now() - Date.parse(job.created_at) < 86400000 && !localStorage.getItem('seen-' + job.id))));
  panel.innerHTML = local.join('') + remote.map(job => item(job.meeting_id, recordingLabel(job),
    job.message || (job.status === 'uploading' ? 'Si se interrumpió, abre la reunión para cancelar la subida.' :
      job.status === 'transcribing' ? 'Paso 2 de 3 · Después se analizarán los acuerdos. Ya puedes cerrar la pestaña.' :
      job.status === 'analyzing' ? 'Paso 3 de 3 · Preparando el resumen y las tareas. Ya puedes cerrar la pestaña.' :
        'Consulta la transcripción y los próximos pasos.'), job,
    activeJob(job) ? '' : job.id)).join('');
}

async function refreshRecordings() {
  if (!state.account || !state.data) return;
  clearTimeout(pollTimer);
  const cycle = ++generation;
  try {
    const next = await listRecordings();
    if (cycle !== generation || !state.account) return;
    const changed = next.filter(job => !jobs.some(old => old.id === job.id &&
      old.status === job.status && old.processed === job.processed && old.analysis_percent === job.analysis_percent));
    if (changed.some(job => job.status === 'completed' && (Date.parse(job.created_at) >= refreshSince || jobs.some(old => old.id === job.id)))) {
      const updated = await loadData();
      if (cycle !== generation || !state.account) return;
      state.data = updated;
      render();
    }
    jobs = next;
    showRecordingStatus();
    const openId = dialog.dataset.meetingId;
    if (dialog.open && openId && changed.some(job => job.meeting_id === openId)) {
      if (changed.some(job => job.meeting_id === openId && job.status === 'completed')) meetingDetail(meetingById(openId));
      else showMeetingRecordings(openId);
    }
  } catch {
    // Older databases can still use the quick voice note until 008 is applied.
  } finally {
    if (cycle === generation && state.account) pollTimer = setTimeout(refreshRecordings, jobs.some(activeJob) ? 6000 : 60000);
  }
}

async function showMeetingRecordings(id) {
  const panel = dialog.querySelector('[data-recordings]');
  if (!panel || demoMode) return;
  try {
    showLocalUpload();
    const rows = await listRecordings(id);
    panel.innerHTML = rows.filter(job => job.status !== 'uploading' || !uploads.has(id)).map(job => `<section class="meeting-recording">
      <strong>${icon('video', 16)} ${escape(recordingLabel(job))}</strong>
      <small>${escape(new Date(job.created_at).toLocaleString('es-ES'))}</small>
      ${activeJob(job) ? recordingMeter(job) : ''}
      ${job.message ? `<p>${escape(job.message)}</p>` : ''}
      ${!activeJob(job) ? button('Ver transcripción','read-recording','file','text-button',job.id) : ''}
      ${job.status === 'review' ? button('Revisar cambios','review-recording','pencil','text-button',job.id) : ''}
      ${job.status === 'uploading' && !uploads.has(id) && job.owner_id === state.account.user.id ?
        button('Cancelar subida interrumpida','abort-recording','close','text-button',job.id) : ''}
      <p class="recording-text" hidden></p></section>`).join('');
  } catch {
    panel.textContent = '';
  }
}

function render() {
  if (!state.data) return;
  const { page, account, menuOpen } = state;
  const currentUser = currentMember();
  const title = page === 'clientes' && company(state.clientId) ? company(state.clientId).name : pages[page].label;
  const currentDate = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  app.innerHTML = `<div class="layout">
    <aside class="sidebar ${menuOpen ? 'menu-open' : ''}" aria-label="Menú principal">
      <a class="brand" href="#resumen" aria-label="GAS Reuniones, inicio">${brand()}</a>
      <span class="nav-label">ESPACIO COMERCIAL</span>
      <nav>${Object.entries(pages).map(([id, entry]) => `<a href="#${id}" ${id === page ? 'aria-current="page"' : ''}>
        ${icon(entry.icon, 19)} <span>${entry.label}</span>${id === page ? '<span class="nav-indicator"></span>' : ''}</a>`).join('')}</nav>
      <div class="sidebar-footer">${demoMode ? '<div class="demo-label"><span></span> Modo demo</div>' : ''}
        <button class="profile" type="button" data-action="account"><span class="avatar rose" aria-hidden="true">${escape(initials(currentUser?.name ?? account?.user?.email))}</span><span><strong>${escape(currentUser?.name ?? account?.user?.email)}</strong><small>${roles[currentUser?.account_type] || (demoMode ? 'Equipo GAS' : 'Cuenta comercial')}</small></span>${icon('chevron', 16)}</button>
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
            page === 'clientes' ? (company(state.clientId)?.archived_at ? '' : state.clientId ? button('Nueva reunión', 'new-meeting', 'plus', 'button primary', state.clientId) : button('Nuevo cliente', 'new-company', 'plus', 'button primary')) :
            button('Nueva reunión', 'new-meeting', 'plus', 'button primary')}
        </div>
        <div id="recording-status" role="status"></div>
        ${page === 'resumen' ? dashboard() : page === 'pipeline' ? pipelinePage() : page === 'reuniones' ? meetingsPanel(false) : page === 'tareas' ? tasksPage() : clientsPage()}
      </main>
    </div></div>`;
  showRecordingStatus();
}

function dashboard() {
  const meetings = state.data.meetings.filter(visibleMeeting);
  const tasks = state.data.tasks.filter(visibleTask);
  const today = dateFromToday();
  const due = tasks.filter(task => !task.completed_at && task.due_date <= today).length;
  const stats = [
    ['Reuniones pendientes', meetings.filter(row => row.status === 'scheduled').length, 'calendar', 'rose', 'En la agenda', 'scheduled'],
    ['Reuniones realizadas', meetings.filter(attended).length, 'video', 'blue', 'Con resultado registrado', 'held'],
    ['Ventas cerradas', meetings.filter(row => row.result === 'won').length, 'trophy', 'green', 'Contratos firmados', 'won'],
    ['Tareas pendientes', due, 'tasks', 'orange', 'Hoy y días anteriores', 'open'],
  ];
  return `<section class="stats" aria-label="Indicadores comerciales">${stats.map(([label, total, glyph, color, detail, filter]) =>
    `<button type="button" class="stat" data-action="metric" data-id="${filter}"><span class="stat-top"><span class="stat-icon ${color}">${icon(glyph, 20)}</span>${icon('diagonal', 15)}</span><strong>${total}</strong><span class="stat-label">${label}</span><small>${detail}</small></button>`).join('')}</section>
    <div class="dashboard-grid">${meetingsPanel(true)}<div class="dashboard-side">${taskPanel()}${followupPanel()}</div></div>
    ${teamReport()}`;
}

function teamReport() {
  const firstDay = dateFromToday(1 - state.reportDays);
  const today = dateFromToday();
  const completed = state.data.meetings.filter(row =>
    attended(row) && row.date >= firstDay && row.date <= today);
  const rows = state.data.members.map(seller => {
    const meetings = completed.filter(row => sellerIds(row).includes(seller.id));
    return { seller, total: meetings.length, won: meetings.filter(row => row.result === 'won').length };
  }).sort((a, b) => b.total - a.total || byName(a.seller, b.seller));
  return `<section class="panel team-report"><div class="panel-heading"><div><h2>Resultados por comercial</h2><p>Cada comercial cuenta las reuniones en las que participó</p></div>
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
  const records = pipelineRecords(state.data, dateFromToday(), state.pipelineFilter);
  const archived = state.pipelineFilter === 'archived';
  const followup = records.filter(record => record.stage === 'followup').length;
  const provisional = records.filter(record => record.stage === 'provisional').length;
  return `<div class="pipeline">
    <section class="pipeline-overview" aria-label="Indicadores del pipeline"><div class="pipeline-title"><span>${icon('layers', 21)}</span><div><h2>${archived ? 'Clientes archivados' : 'Oportunidades comerciales'}</h2><p>${archived ? 'Abre una ficha para restaurarla' : 'Una tarjeta por cliente según su última reunión'}</p></div></div>
      <div class="pipeline-kpis">${archived ? `<div><strong>${records.length}</strong><span>Archivados</span></div>` : `<div><strong>${followup}</strong><span>En seguimiento</span></div><div><strong>${provisional}</strong><span>Provisionales</span></div><div><strong>${records.filter(record => record.stage === 'won').length}</strong><span>Firmadas</span></div>`}</div></section>
    <div class="pipeline-toolbar">
      ${tabs({ active: 'Activo', complete: 'Completo', archived: 'Archivados' }, state.pipelineFilter, 'pipeline-filter')}
      <div class="pipeline-tools">${searchBox('Buscar empresa o contacto…')}${memberFilter()}</div>
    </div>
    <div id="pipeline-results">${pipelineBoard(records)}</div>
  </div>`;
}

function pipelineBoard(records = pipelineRecords(state.data, dateFromToday(), state.pipelineFilter)) {
  const matches = records.filter(({ company: client, memberId, reference }) => {
    return (!state.member || memberId === state.member || sellerIds(reference).includes(state.member)) &&
      normalize(client.name + ' ' + client.contact).includes(normalize(state.query));
  }).sort((a, b) => Number(b.needsNextStep) - Number(a.needsNextStep) ||
    (a.task?.due_date || a.nextMeeting?.date || '9999').localeCompare(b.task?.due_date || b.nextMeeting?.date || '9999') || byName(a.company, b.company));
  if (state.pipelineFilter === 'archived') {
    return matches.length ? `<div class="archived-grid">${matches.map(pipelineCard).join('')}</div>` :
      empty('archive', 'Sin clientes archivados en esta vista', 'Los clientes que archives conservarán aquí su historial.');
  }
  const board = columns => `<div class="pipeline-board cols-${columns.length}">${columns.map(stage => {
    const rows = matches.filter(record => record.stage === stage.id);
    return `<section class="pipeline-column" aria-labelledby="stage-${stage.id}"><header><span class="stage-dot ${stage.color}"></span><h2 id="stage-${stage.id}">${stage.label}</h2><span class="stage-count">${rows.length}</span></header>
      <div class="pipeline-cards">${rows.length ? rows.map(pipelineCard).join('') : '<p class="pipeline-empty">Sin clientes en esta etapa</p>'}</div></section>`;
  }).join('')}</div>`;
  if (state.pipelineFilter === 'active') return board(stages);
  const extra = otherStages.filter(stage => !['no_agreement', 'canceled'].includes(stage.id) || records.some(row => row.stage === stage.id));
  return `<h2 class="board-heading">Otros resultados</h2>${board(extra)}
    <h2 class="board-heading">Agenda, seguimiento y ventas</h2>${board(stages)}`;
}

function pipelineCard(record) {
  const { company: client, memberId, needsNextStep, lastMeeting, nextMeeting, staleMeeting, task, service } = record;
  const next = task && (!nextMeeting || task.due_date <= nextMeeting.date) ? { label: task.title, date: task.due_date, icon: 'tasks', color: dueLabel(task.due_date)[1] } :
    nextMeeting ? { label: 'Próxima reunión', date: nextMeeting.date, icon: 'calendar', color: 'blue' } :
      staleMeeting && record.stage === 'scheduled' ? { label: 'Reunión sin registrar', date: staleMeeting.date, icon: 'clock', color: 'rose' } : null;
  return `<article class="pipeline-card">
    <button class="client-cell pipeline-client" type="button" data-action="view-client" data-id="${escape(client.id)}">
      <span class="company-icon ${tone(client.color)}" aria-hidden="true">${escape(initials(client.name))}</span>
      <span><strong>${escape(client.name)}</strong><small>${escape(client.contact || 'Contacto sin indicar')}</small></span>${icon('chevron', 14)}</button>
    ${client.archived_at ? `<small>Archivado el ${shortDate(client.archived_at.slice(0,10))}</small>` : ''}
    ${lastMeeting && (state.pipelineFilter !== 'active' || record.stage === 'scheduled') ?
      `<div class="last-result">${resultBadge(lastMeeting)}<small>${shortDate(lastMeeting.date)}</small></div>` : ''}
    ${service ? `<p class="pipeline-service">${escape(service)}</p>` : ''}
    <div class="document-strip">${Object.entries(documents).map(([key,[name]]) =>
      `<span class="${record.sent[key] ? 'green' : 'slate'}" title="${name} · ${record.sent[key] ? 'Enviado' : 'Pendiente'}">${icon(record.sent[key] ? 'check' : 'clock', 11)} ${({proposal:'Propuesta', draft:'Borrador', final:'Final'})[key]}</span>`).join('')}</div>
    ${client.archived_at ? '' : next ? `<div class="pipeline-next"><span class="next-icon ${next.color}">${icon(next.icon, 13)}</span><span>${escape(next.label)}</span><strong>${shortDate(next.date)}</strong></div>` : ''}
    <div class="pipeline-card-footer">${record.reference ? people(record.reference) : person(member(memberId))}${needsNextStep ?
      button('<span class="sr-only">Crear tarea para ' + escape(client.name) + '</span>', 'new-task', 'plus', 'icon-button', client.id) : ''}</div>
  </article>`;
}

function meetingRows() {
  const filter = state.page === 'resumen' ? state.summaryMeetingsFilter : state.meetingsFilter;
  let records = state.data.meetings.filter(row => {
    const client = company(row.company_id);
    if (!visibleMeeting(row)) return false;
    const matchesTab = filter === 'all' || (filter === 'held' ? attended(row) : row.status === filter || row.result === filter);
    const { source, key = 'date' } = state.filters;
    const date = key === 'requirements_date' ? client?.requirements_date : row[key];
    const sellers = sellerIds(row);
    return matchesTab && (!state.member || sellers.includes(state.member)) &&
      (state.page !== 'reuniones' || ((!source || source === client?.lead_source) && dateMatches(date,state.filters,key !== 'date'))) &&
      normalize([client?.name, client?.contact, ...sellers.map(id => member(id)?.name), row.service].join(' ')).includes(normalize(state.query));
  });
  if (state.page === 'resumen') {
    const today = dateFromToday();
    records.sort((a, b) => Math.abs(localDate(a.date) - localDate(today)) - Math.abs(localDate(b.date) - localDate(today)) || b.date.localeCompare(a.date));
  } else if (state.filters.key && state.filters.key !== 'date') {
    const key = state.filters.key;
    const when = row => key === 'requirements_date' ? company(row.company_id).requirements_date : row.decision_date;
    records.sort((a,b) => when(a).localeCompare(when(b)) || b.date.localeCompare(a.date));
  } else if (filter === 'scheduled') {
    records.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  } else {
    records.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  }
  return records;
}

function table(records) {
  if (!records.length) return empty('calendar', 'No hay reuniones', 'Prueba otros filtros o registra una reunión.');
  const report = state.page === 'reuniones';
  return `<div class="table-wrap"><table class="${report ? 'sales-table' : ''}"><thead><tr><th>CLIENTE</th><th>FECHA</th><th>COMERCIALES</th><th>RESULTADO</th>${report ? '<th>DECISIÓN</th><th>TOMA DE REQUISITOS</th><th>PROPUESTA</th>' : ''}<th><span class="sr-only">Detalle</span></th></tr></thead>
  <tbody>${records.map(row => {
    const client = company(row.company_id);
    return `<tr><td><button class="client-cell" type="button" data-action="view-meeting" data-id="${escape(row.id)}"><span class="company-icon ${tone(client?.color)}" aria-hidden="true">${escape(initials(client?.name))}</span>
      <span><strong>${escape(client?.name)}</strong><small>${escape(client?.contact || row.service || 'Contacto sin indicar')}</small></span></button></td>
      <td><span class="meeting-date">${report ? reportDate(row.date) : shortDate(row.date)}</span><small class="meeting-time">${escape(row.time?.slice(0, 5) || '—')}</small></td>
      <td class="report-field" data-label="Comerciales">${people(row)}</td><td><div class="meeting-tools">${resultBadge(row)}${client?.archived_at ? '' : row.result === 'no_show' ? button('Reagendar', 'new-meeting', 'calendar', 'voice-shortcut', row.company_id) : row.status === 'scheduled' ?
        button('Audio<span class="sr-only"> de ' + escape(client?.name) + '</span>', 'voice-meeting', 'mic', 'voice-shortcut', row.id) : ''}</div></td>
      ${report ? dateCells(row.decision_date,client?.requirements_date) + reportCell('Propuesta',proposalText(row)) : ''}
      <td>${button('<span class="sr-only">Ver reunión de ' + escape(client?.name) + '</span>', 'view-meeting', 'chevron', 'icon-button row-detail', row.id)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function tabs(filters, active, action) {
  return `<div class="tabs">${Object.entries(filters).map(([key, label]) => `<button type="button" data-action="${action}" data-id="${key}" aria-pressed="${key === active}">${label}</button>`).join('')}</div>`;
}

function meetingsPanel(compact) {
  const rows = compact ? meetingRows() : [];
  const active = compact ? state.summaryMeetingsFilter : state.meetingsFilter;
  const filters = meetingFilters;
  return `<section class="panel meeting-panel"><div class="panel-heading"><div><h2>${compact && active === 'scheduled' ? 'Reuniones pendientes' : compact ? 'Reuniones' : 'Registro de reuniones'}</h2>${compact ? `<p>${active === 'scheduled' ? 'Dicta el resultado al terminar la reunión' : rows.length + ' reuniones'}</p>` : ''}</div>
    ${compact ? button('Ver todas', 'all-meetings', 'arrow', 'text-button forward') : exportButton()}</div>
    <div class="table-tools">${tabs(filters, active, 'meeting-filter')}
      <div class="meeting-filters">${compact ? '' : `<select id="result-filter" aria-label="Filtrar por resultado">${options([...resultOptions,['canceled','Cancelada'],['no_agreement',historical.no_agreement[0]]], active, 'Resultados')}</select>`}${memberFilter()}</div></div>
    ${compact ? '' : reportFilters(false)}
    <div id="meeting-results">${compact ? table(rows.slice(0, 6)) : reportResults(false)}</div></section>`;
}

function searchBox(placeholder) {
  return `<label class="search-box">${icon('search', 17)}<span class="sr-only">Buscar</span><input id="search" type="search" placeholder="${placeholder}" value="${escape(state.query)}"></label>`;
}

function memberFilter(label = 'Comerciales') {
  const choices = state.data.members.toSorted(byName).map(row => [row.id, sellerName(row)]);
  return `<div class="select-filter">${icon('filter', 16)}<select id="member-filter" aria-label="${label}">${options(choices, state.member, label)}</select>${icon('down', 13)}</div>`;
}

function sortedTasks(tasks) {
  return tasks.toSorted((a, b) => a.due_date.localeCompare(b.due_date) || a.title.localeCompare(b.title, 'es'));
}

function dueLabel(date) {
  if (date === dateFromToday()) return ['Hoy', 'rose'];
  if (date < dateFromToday()) return [shortDate(date), 'rose'];
  if (date === dateFromToday(1)) return ['Mañana', 'orange'];
  return [shortDate(date), 'slate'];
}

function taskList(records, expanded = false) {
  if (!records.length) return empty('tasks', 'No hay tareas en esta vista', 'Los próximos pasos aparecerán aquí.');
  return `<ul class="task-list ${expanded ? 'expanded' : ''}">${records.map(row => {
    const [label, color] = row.completed_at ? ['Completada', 'green'] : dueLabel(row.due_date);
    return `<li><button type="button" class="task-check ${row.completed_at ? 'checked' : ''}" aria-label="${row.completed_at ? 'Reabrir' : 'Completar'} ${escape(row.title)}" data-action="toggle-task" data-id="${escape(row.id)}">${row.completed_at ? icon('check', 13) : ''}</button>
      <button type="button" class="task-title" data-action="edit-task" data-id="${escape(row.id)}"><strong>${escape(row.title)}</strong><small>${escape(company(row.company_id)?.name)}${expanded ? ' · ' + escape(member(row.member_id)?.name ?? 'Sin asignar') : ''}</small>${expanded && row.notes ? `<small class="task-notes">${escape(row.notes)}</small>` : ''}</button>
      <span class="due ${color}">${escape(label)}</span></li>`;
  }).join('')}</ul>`;
}

function taskPanel() {
  const records = sortedTasks(state.data.tasks.filter(row => visibleTask(row) && taskGroup(row, dateFromToday()) === 'open'));
  return `<section class="panel task-panel"><div class="panel-heading"><div><h2>Tareas pendientes</h2><p>${records.length} ${records.length === 1 ? 'pendiente' : 'pendientes'}</p></div>${button('<span class="sr-only">Nueva tarea</span>', 'new-task', 'plus', 'icon-button bordered')}</div>
    ${taskList(records.slice(0, 5))}
    <div class="panel-footer">${button('Ver todas las tareas', 'all-tasks', 'arrow', 'text-button forward')}</div></section>`;
}

function tasksPage() {
  const today = dateFromToday();
  const records = sortedTasks(state.data.tasks.filter(row => {
    const filter = visibleTask(row) && taskGroup(row, today) === state.tasksFilter;
    return filter && (!state.member || row.member_id === state.member);
  }));
  return `<section class="panel"><div class="panel-heading"><div><h2>Lista de tareas</h2><p>${records.length} ${records.length === 1 ? 'tarea' : 'tareas'}</p></div></div>
    <div class="table-tools">${tabs(taskFilters, state.tasksFilter, 'task-filter')}${memberFilter()}</div>
    ${taskList(records, true)}</section>`;
}

function empty(glyph, title, copy) {
  return `<div class="empty"><span class="stat-icon slate">${icon(glyph)}</span><strong>${title}</strong><p>${copy}</p></div>`;
}

const reportDate = value => value ? escape(value.split('-').reverse().join('/')) : '—';
const reportCell = (label, value) => `<td class="report-field${value ? '' : ' absent'}" data-label="${label}">${escape(value || '—')}</td>`;
const dateCells = (decision, requirements) => reportCell('Decisión', decision && reportDate(decision)) +
  reportCell('Toma de requisitos', requirements && reportDate(requirements));
const exportButton = () => button('Exportar Excel', 'export-report', 'download');
const invalidPeriod = () => state.filters.from && state.filters.to && state.filters.from > state.filters.to;

function reportFilters(clients) {
  const { key, from, to, source } = state.filters;
  const dates = [['date', clients ? 'Última reunión' : 'Fecha de reunión'], ['decision_date','Fecha de decisión'], ['requirements_date','Toma de requisitos']];
  return `<div class="report-filters">
    ${searchBox(clients ? 'Buscar empresa, contacto o propietario…' : 'Buscar cliente, comercial o servicio…')}
    <select aria-label="Fuente del lead" data-report-filter="source">${options(sources.map(s => [s,s]),source,'Todas las fuentes')}</select>
    ${button('Limpiar filtros','clear-report',null,'text-button')}
    <div class="report-dates">
      <label>Filtrar por<select data-report-filter="key">${options(dates,key)}</select></label>
      <label>Desde<input type="date" data-report-filter="from" value="${escape(from)}"></label>
      <label>Hasta<input type="date" data-report-filter="to" value="${escape(to)}"></label>
    </div>
  </div>`;
}

function filteredClients() {
  const { key = 'date', stage, source } = state.filters;
  return clientRecords(state.data,dateFromToday()).filter(row =>
    Boolean(row.client.archived_at) === (state.clientFilter === 'archived') &&
    (!state.member || row.ownerId === state.member) && (!source || row.client.lead_source === source) &&
    (!stage || row.stage === stage) && dateMatches(row[key],state.filters,key !== 'date') &&
    normalize([row.client.name,row.client.contact,member(row.ownerId)?.name].join(' ')).includes(normalize(state.query))
  ).sort((a,b) => (key === 'date' ? (b.date || '').localeCompare(a.date || '') : a[key].localeCompare(b[key])) || byName(a.client,b.client));
}

function clientTable(rows) {
  if (!rows.length) return empty('building', 'No hay clientes en esta vista', 'Crea un cliente o prueba otros filtros.');
  return `<div class="table-wrap"><table class="sales-table company-table"><thead><tr>
    <th>EMPRESA</th><th>ÚLTIMA REUNIÓN</th><th>ESTADO</th><th>PROPIETARIO</th><th>FUENTE</th><th>DECISIÓN</th><th>TOMA DE REQUISITOS</th>
    </tr></thead><tbody>${rows.map(({ client, date, count, current, ownerId, decision_date, requirements_date, next }) =>
    `<tr><td><button class="client-cell" type="button" data-action="view-client" data-id="${escape(client.id)}">
      <span class="company-icon ${tone(client.color)}" aria-hidden="true">${escape(initials(client.name))}</span>
      <span><strong>${escape(client.name)}</strong><small>${escape(client.contact || 'Contacto sin indicar')}</small></span></button></td>
      <td data-label="Última reunión">${reportDate(date)}<small class="meeting-time">${count} ${count === 1 ? 'cita' : 'citas'}</small></td>
      <td>${current ? resultBadge(current) : badge(['Sin reuniones','slate'])}${next ? `<small class="meeting-time">Cita · ${reportDate(next.date)}</small>` : ''}</td>
      <td class="report-field" data-label="Propietario">${person(member(ownerId))}</td>
      ${reportCell('Fuente',client.lead_source)}${dateCells(decision_date,requirements_date)}</tr>`).join('')}
  </tbody></table></div>`;
}

function reportResults(clients) {
  if (invalidPeriod()) return '<p class="form-error report-error" role="alert">La fecha inicial debe ser anterior o igual a la final.</p>';
  const rows = clients ? filteredClients() : meetingRows();
  const unit = clients ? (rows.length === 1 ? 'cliente' : 'clientes') : (rows.length === 1 ? 'reunión' : 'reuniones');
  return `<p class="report-count" aria-live="polite">${rows.length} ${unit}</p>` + (clients ? clientTable(rows) : table(rows));
}

function clientList() {
  return `<section class="panel"><div class="panel-heading"><h2>Empresas</h2>${exportButton()}</div>
    <div class="table-tools">${tabs({ active: 'Activos · ' + activeCompanies().length, archived: 'Archivados · ' + (state.data.companies.length - activeCompanies().length) }, state.clientFilter, 'client-filter')}
    <div class="meeting-filters"><select data-report-filter="stage" aria-label="Estado del cliente">${options(Object.entries(stageNames),state.filters.stage,'Todos los estados')}</select>${memberFilter('Propietarios')}</div></div>
    ${reportFilters(true)}<div id="client-results">${reportResults(true)}</div></section>`;
}

function checklist(actions) {
  const sent = sentDocuments(actions);
  return `<section class="panel"><div class="panel-heading"><div><h2>Documentación</h2><p>${Object.keys(sent).length} de 3 documentos enviados</p></div></div>
    <div class="document-list">${Object.entries(documents).map(([key, [label]]) => {
      const row = sent[key];
      return `<button type="button" data-action="toggle-document" data-id="${key}" aria-pressed="${Boolean(row)}">
        <span class="task-check ${row ? 'checked' : ''}">${row ? icon('check', 13) : ''}</span>
        <span>${label}<small>${row ? shortDate(row.date) + ' · ' + escape(member(row.member_id)?.name) : 'Pendiente de envío'}</small></span></button>`;
    }).join('')}</div></section>`;
}

function clientsPage() {
  const client = company(state.clientId);
  if (!client) return clientList();
  const info = clientRecords(state.data,dateFromToday()).find(row => row.client.id === client.id);
  const meetings = state.data.meetings.filter(row => row.company_id === client.id).toSorted((a, b) => b.date.localeCompare(a.date));
  const actions = state.data.actions.filter(row => row.company_id === client.id).toSorted((a, b) => b.date.localeCompare(a.date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  const tasks = sortedTasks(state.data.tasks.filter(row => row.company_id === client.id));
  return `<div class="client-detail">
    <div class="client-management">
      ${client.archived_at ? badge(['Archivado', 'slate']) : ''}
      ${button('Editar cliente', 'edit-company', 'pencil', 'text-button', client.id)}
      ${client.archived_at ? button('Restaurar cliente','restore-company','restore','text-button',client.id) :
        button('Archivar cliente','archive-company','archive','text-button',client.id)}
      ${button('Eliminar cliente','delete-company','trash','text-button danger',client.id)}
    </div>${client.archived_at ? '<p class="archive-note">Las citas y tareas pendientes volverán a la agenda al restaurar este cliente.</p>' : ''}
    ${commercialSummary(client, info.proposal, info.decision_date, info.ownerId)}
    ${checklist(actions)}
    <section class="panel"><div class="panel-heading"><div><h2>Reuniones</h2><p>Resultados y acuerdos con el cliente</p></div></div>${table(meetings)}</section>
    <div class="client-columns"><section class="panel"><div class="panel-heading"><div><h2>Historial de acciones</h2></div>${button('Registrar acción', 'new-action', 'plus', 'button secondary', client.id)}</div>
      ${actions.length ? `<ul class="timeline">${actions.map(row => `<li><span class="stat-icon ${row.type === 'email' ? 'blue' : 'slate'}">${icon(row.type === 'email' ? 'mail' : 'file', 17)}</span><div><button class="task-title" type="button" data-action="edit-action" data-id="${escape(row.id)}"><strong>${actionLabel(row.type)}</strong></button><small>${shortDate(row.date)} · ${escape(member(row.member_id)?.name)}</small><p>${escape(row.notes)}</p></div></li>`).join('')}</ul>` : empty('file', 'Todavía no hay acciones', 'Registra correos, propuestas, contratos o notas.')}</section>
    <section class="panel"><div class="panel-heading"><div><h2>Tareas del cliente</h2></div>${client.archived_at ? '' : button('Nueva tarea', 'new-task', 'plus', 'button secondary', client.id)}</div>${taskList(tasks, true)}</section></div></div>`;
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

function notesField(label, value, placeholder, required = false, max = 4000) {
  return `<label>${label}<textarea name="notes" rows="4" maxlength="${max}" placeholder="${escape(placeholder)}"${required ? ' required' : ''}>${escape(value)}</textarea></label>`;
}

function memberField(value, label = 'Comercial', key = 'member_id') {
  const preferred = currentMember()?.id;
  return select(label, key, state.data.members.toSorted(byName).map(row => [row.id, sellerName(row)]), value ?? preferred);
}

function fixedCompanyField(id) {
  return `<label>Cliente<input value="${escape(company(id)?.name)}" readonly></label><input type="hidden" name="company_id" value="${escape(id)}">`;
}

function companyField(value) {
  const entries = state.data.companies.filter(row => !row.archived_at || row.id === value).toSorted(byName).map(row => [row.id, row.name]);
  return select('Cliente', 'company_id', entries, value ?? '', 'Seleccionar cliente');
}

function addWorkflowItem(form, kind, item = {}) {
  const task = kind === 'task';
  const fields = task ?
    field('Tarea', 'item_title', item.title, 'text', true, 180) +
    `<div class="form-grid">${field('Fecha límite', 'item_due_date', item.due_date ?? dateFromToday(), 'date', true)}
      <label>Responsable<select name="item_member_id">${options(state.data.members.toSorted(byName).map(row => [row.id, sellerName(row)]), '', 'Comercial de la reunión')}</select></label></div>` :
    `<div class="form-grid"><label>Tipo de gestión<select name="item_type">${options(Object.entries(actionTypes), item.type ?? 'email')}</select></label>
      ${field('Fecha de la gestión', 'item_date', item.date ?? dateFromToday(), 'date', true)}</div>`;
  const body = `${fields}<label>${task ? 'Detalles de la tarea' : 'Qué se hizo'}<textarea name="item_notes" rows="2" maxlength="4000" ${task ? '' : 'required'}>${escape(item.notes)}</textarea></label>`;
  form.querySelector('.workflow-tools').insertAdjacentHTML('beforebegin',
    `<section class="workflow-item" data-kind="${kind}"><header><strong>${task ? 'Próximo paso' : 'Gestión realizada'}</strong>
      ${button('Quitar', 'remove-item', 'close', 'text-button')}</header>${body}</section>`);
}

function workflowItems(form, kind) {
  return [...form.querySelectorAll(`[data-kind="${kind}"]`)].map(section =>
    Object.fromEntries([...section.querySelectorAll('[name]')].map(input =>
      [input.name.slice(5), input.value.trim() || (input.name === 'item_member_id' ? null : '')])));
}

function voiceContext(form) {
  const fields = form.elements;
  const id = fields.company_id.value;
  const client = company(id);
  const recent = state.data.meetings.filter(row => row.company_id === id && row.id !== form.dataset.id &&
    attended(row) && row.date <= fields.date.value).sort((a,b) => b.date.localeCompare(a.date)).slice(0, 3);
  return {
    company: client?.name || fields.company_name?.value, contact: client?.contact || fields.contact?.value,
    service: fields.service.value || recent.find(row => row.service)?.service, seller: member(fields.member_id.value)?.name, current_notes: fields.notes.value.slice(-1800),
    history: recent.map(row => ({ date: row.date, result: row.result, notes: row.notes.slice(0, 1500) })),
    open_tasks: sortedTasks(state.data.tasks.filter(row => row.company_id === id && !row.completed_at))
      .slice(0, 20).map(row => ({ title: row.title, due_date: row.due_date })),
    sent: Object.keys(sentDocuments(state.data.actions.filter(row => row.company_id === id))),
  };
}

function meetingForm(record, companyId, showVoice = false, showFull = false) {
  const status = record?.status ?? 'scheduled';
  const hasLinkedRecords = record && [...state.data.tasks, ...state.data.actions].some(row => row.meeting_id === record.id);
  const choices = record?.result === 'no_agreement' ? [...resultOptions, ['no_agreement', historical.no_agreement[0]]] : resultOptions;
  const result = select('Resultado', 'result', choices, record?.result, 'Seleccionar resultado', status === 'held');
  const voice = `<details class="workflow-fields voice-panel" data-voice ${showVoice ? 'open' : ''}>
    <summary><span>${icon('mic', 18)} Nota de voz rápida</span>${icon('down', 15)}</summary><div>${demoMode ?
      '<p class="voice-help">Las notas de voz están disponibles en el espacio del equipo conectado a Supabase.</p>' :
      `<p class="voice-help">Cuenta qué pasó, qué enviaste y cuándo toca el próximo paso. Puedes grabar o adjuntar hasta 10 minutos.</p>
        <div class="voice-controls"><button type="button" class="button secondary" data-record>${icon('mic', 16)}<span>Grabar audio</span></button>
        <label class="button secondary voice-upload">${icon('file', 16)} Adjuntar audio<input type="file" accept="audio/*,.wav,.mp3,.m4a,.webm,.ogg,.mp4" aria-label="Adjuntar audio"></label></div>
        <button type="button" class="text-button" data-clear-quick hidden>Quitar nota de voz</button>
        <audio controls hidden aria-label="Escuchar la nota de voz"></audio>
        <button type="button" class="button primary voice-process" data-process-voice disabled>${icon('check', 16)} Procesar y guardar</button>
        <p class="voice-help">Deepgram transcribe el audio. DeepSeek analiza el texto y el contexto del cliente. El resultado y las tareas se guardan automáticamente y puedes editarlos después.</p>
        <p class="voice-status" role="status" aria-live="polite"></p>`}
    </div></details>`;
  openDialog(record ? 'Editar reunión' : 'Nueva reunión', form('meeting', record?.id,
    `${hasLinkedRecords ? fixedCompanyField(record.company_id) : clientPicker(company(record?.company_id ?? companyId))}
    <div class="form-grid">${field('Fecha', 'date', record?.date ?? dateFromToday(), 'date', true)}${field('Hora (opcional)', 'time', record?.time?.slice(0, 5), 'time')}</div>
    <div class="form-grid">${memberField(record?.member_id, 'Comercial principal')}${field('Servicio (opcional)', 'service', record?.service)}</div>
    ${additionalSellers(state.data.members, record)}
    ${voice}
    <details class="workflow-fields full-panel" data-full ${showFull ? 'open' : ''}>
      <summary><span>${icon('video',18)} <span>Reunión completa<small>Audio o vídeo · Hasta 3 h</small></span></span>${icon('down',15)}</summary>
      <div>${demoMode ? '<p class="voice-help">Disponible con la cuenta del equipo en Supabase.</p>' : `
        <p class="voice-help">Se sube solo el audio. Deepgram lo transcribe y DeepSeek guarda el resumen, el resultado y las tareas. El audio temporal se elimina al finalizar.</p>
        <div class="voice-controls"><label class="button secondary voice-upload">${icon('file',16)} Elegir archivo
          <input type="file" data-recording accept=".mp4,.m4v,.mov,.webm,.weba,.mkv,.mp3,.m4a,.wav,.ogg,.oga,.opus,.aac" aria-label="Subir reunión completa"></label>
          <button type="button" class="button secondary" data-reuse-note hidden>Usar audio de la nota</button>
          <button type="button" class="text-button" data-remove-file hidden>Quitar</button></div>
        <p class="voice-status" data-upload-hint role="status"></p>
        <strong data-filename aria-live="polite"></strong><p class="voice-help">MP4, MOV, WebM, MKV, MP3, M4A, WAV, OGG o AAC. Mantén la pestaña abierta hasta que termine la subida.</p>`}
      </div>
    </details>
    <div class="form-grid">${select('Estado', 'status', [['scheduled', 'Pendiente'], ['held', 'Con resultado'], ['canceled', 'Cancelada']], status, '')}
    <div id="result-field" ${status === 'held' ? '' : 'hidden'}>${result}</div></div>
    <p class="result-help" aria-live="polite">${results[record?.result]?.[2] ?? ''}</p>
    ${salesFields(record)}
    ${notesField('Acuerdos y notas', record?.notes, '¿Qué se acordó en la reunión?', false, 12000)}
    <div class="workflow-tools">${button('Añadir tarea', 'add-task', 'plus', 'text-button')}${button('Registrar acción', 'add-action', 'plus', 'text-button')}</div>`, 'Guardar reunión'));
  const meetingFields = dialog.querySelector('form');
  meetingFields.dataset.requestId = crypto.randomUUID();
  setupSalesForm(meetingFields, state.data, record);
  releaseVoice = mountMeetingVoice(meetingFields, voiceContext, (result, context) => applyVoiceDraft(meetingFields, record, result, context));
  if (showVoice) dialog.querySelector('[data-record], [data-voice] summary')?.focus();
}

function applyVoiceDraft(form, record, { transcript, draft, warning }, { meetingDate, companyId, companyName }) {
  const fields = form.elements;
  form.dataset.voiceTranscript = transcript;
  fields.status.value = 'held';
  fields.status.dispatchEvent(new Event('change', { bubbles: true }));
  const notes = draft?.notes || transcript.slice(0, 12000);
  const previous = fields.notes.value.trim();
  if (!previous.includes(notes)) fields.notes.value = [previous, notes].filter(Boolean).join('\n\n');

  const review = [];
  if (warning || draft?.review) review.push(warning || draft.review);
  if (fields.date.value !== meetingDate) review.push('La fecha de la reunión cambió mientras se procesaba el audio.');
  if (fields.company_id.value !== companyId || fields.company_name?.value !== companyName) {
    review.push('Comprueba el cliente antes de guardar.');
  }
  if (fields.date.value > dateFromToday()) review.push('Comprueba la fecha de la reunión: está en el futuro.');
  if (fields.notes.value.length > 12000) review.push('Acorta los acuerdos a 12 000 caracteres.');
  if (!draft?.result) fields.result.value = '';
  if (draft?.result) {
    fields.result.value = draft.result;
    fields.result.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const tasks = [...state.data.tasks.filter(row => row.company_id === companyId && !row.completed_at), ...workflowItems(form, 'task')];
  for (const task of draft?.tasks ?? []) {
    if (tasks.some(row => row.due_date === task.due_date && normalize(row.title) === normalize(task.title))) continue;
    addWorkflowItem(form, 'task', task);
    tasks.push(task);
  }
  const actions = [...state.data.actions.filter(row => record && row.meeting_id === record.id), ...workflowItems(form, 'action')];
  for (const action of draft?.actions ?? []) {
    if (actions.some(row => row.date === action.date && row.type === action.type && normalize(row.notes) === normalize(action.notes))) continue;
    addWorkflowItem(form, 'action', action);
    actions.push(action);
  }
  return review.join(' ');
}

function meetingDetail(record) {
  if (!record) return;
  const client = company(record.company_id);
  const linkedTasks = sortedTasks(state.data.tasks.filter(row => row.meeting_id === record.id));
  const linkedActions = state.data.actions.filter(row => row.meeting_id === record.id);
  openDialog(client?.name || 'Detalle de reunión', `<div class="detail-body"><div class="detail-meta">${resultBadge(record)}
    <span>${icon('calendar', 17)} ${fullDate(record.date)}${record.time ? ' · ' + escape(record.time.slice(0, 5)) : ''}</span>${people(record)}</div>
    ${client?.contact ? `<p><strong>Contacto</strong> ${escape(client.contact)}</p>` : ''}
    ${record.service ? `<p><strong>Servicio</strong> ${escape(record.service)}</p>` : ''}
    ${commercialSummary(client, record, record.decision_date)}
    <div class="detail-notes"><h3>Acuerdos y notas</h3><p>${escape(record.notes || 'Aún no se han registrado acuerdos.')}</p></div>
    <div data-upload></div><div data-recordings></div>
    ${record.voice_transcript ? `<details class="workflow-fields voice-transcript"><summary><span>${icon('mic', 18)} Última transcripción</span>${icon('down', 15)}</summary><div><p>${escape(record.voice_transcript)}</p></div></details>` : ''}
    ${linkedTasks.length ? `<div class="meeting-links"><h3>Próximos pasos</h3>${taskList(linkedTasks, true)}</div>` : ''}
    ${linkedActions.length ? `<div class="meeting-links"><h3>Gestiones registradas</h3>${linkedActions.map(row =>
      `<div class="meeting-action"><span class="next-icon blue">${icon('file', 14)}</span><div><strong>${actionLabel(row.type)}</strong><p>${escape(row.notes)}</p></div><small>${shortDate(row.date)}</small></div>`).join('')}</div>` : ''}
    <div class="detail-buttons">${!client?.archived_at && record.result === 'no_show' ? button('Reagendar', 'new-meeting', 'calendar', 'button secondary', record.company_id) : ''}${button('Ver cliente', 'view-client', 'building', 'button secondary', record.company_id)}
    ${client?.archived_at ? '' : button('Crear tarea', 'task-from-meeting', 'plus', 'button secondary', record.id)}
    ${button('Subir reunión', 'full-meeting', 'video', 'button secondary', record.id)}
    ${button('Dictar resultado', 'voice-meeting', 'mic', 'button secondary', record.id)}
    ${button('Editar reunión', 'edit-meeting', 'pencil', 'button primary', record.id)}</div></div>`);
  dialog.dataset.meetingId = record.id;
  showMeetingRecordings(record.id);
}

function taskForm(record, companyId, memberId, meetingId) {
  if (!record && !activeCompanies().length) {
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

function commercialSummary(client, proposal, decision, ownerId = client?.owner_id) {
  const values = [['Propietario',sellerName(member(ownerId))],['Fuente del lead',client?.lead_source],
    ['Fecha de decisión', decision && fullDate(decision)],['Toma de requisitos', client?.requirements_date && fullDate(client.requirements_date)],
    ['Propuesta',proposalText(proposal)]];
  return `<dl class="sales-summary">${values.filter(([,v])=>v).map(([label,v]) =>
    `<div><dt>${label}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>`;
}

function companyForm(record) {
  const salesEnabled = demoMode || 'account_type' in currentMember();
  const signed = record && (record.requirements_date || state.data.meetings.some(row=>row.company_id===record.id && row.result==='won'));
  openDialog(record ? 'Editar cliente' : 'Nuevo cliente', form('company', record?.id,
    field('Nombre de la empresa', 'name', record?.name, 'text', true) + field('Persona de contacto', 'contact', record?.contact) +
    (salesEnabled ? memberField(record?.owner_id, 'Propietario', 'owner_id') + sourceField(record?.lead_source) : '') +
    (signed ? field('Toma de requisitos', 'requirements_date', record.requirements_date, 'date') : ''), 'Guardar cliente'));
}

function actionForm(record, companyId) {
  openDialog(record ? 'Editar acción' : 'Registrar acción', form('action', record?.id,
    `<input type="hidden" name="company_id" value="${escape(record?.company_id ?? companyId)}">
    ${record?.type.endsWith('_reset') ? `<input type="hidden" name="type" value="${escape(record.type)}">` : select('Tipo de acción', 'type', Object.entries(actionTypes), record?.type ?? 'email', '')}
    <div class="form-grid">${field('Fecha', 'date', record?.date ?? dateFromToday(), 'date', true)}${memberField(record?.member_id)}</div>
    ${notesField('Qué se hizo', record?.notes, 'Describe la acción realizada.', true)}`, 'Guardar acción'));
}

function navigate(page, preserveFilter = false) {
  if (!preserveFilter) {
    state.meetingsFilter = 'all';
    state.tasksFilter = 'open';
    state.pipelineFilter = 'active';
  }
  if (page !== 'clientes' || state.page !== 'clientes') {
    state.filters = {};
    state.query = '';
    state.member = '';
  }
  state.page = page;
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

async function start() {
  clearTimeout(pollTimer);
  generation++;
  jobs = [];
  refreshSince = Date.now();
  state.data = null;
  if (configurationError) {
    showGate('configuration', 'Falta configurar la conexión con Supabase. Revisa las variables de Vercel.');
    return;
  }
  showGate('loading');
  try {
    state.account = await session();
    const emailLink = takeEmailLinkResult(state.account);
    if (!demoMode && !state.account) {
      showGate('login', emailLink === 'invalid' ? 'El correo de confirmación ha caducado o ya se usó. Si ya confirmaste tu cuenta, entra con tu contraseña.' : '');
      return;
    }
    if (!demoMode) {
      const account = state.account.user;
      if (!isCorporateEmail(account.email)) {
        showGate('access', account.email ?
          `La sesión está abierta con ${account.email}. El CRM solo admite correos ${corporateDomains}.` :
          `Entra con un correo ${corporateDomains}.`);
        return;
      }
      if (await activateTeamEmailMember() === false) {
        showGate('access', account.email_confirmed_at ?
          'El correo está confirmado en Supabase. Para permitir el acceso directo, comprueba que la cuenta esté activa y que el proyecto tenga aplicadas las migraciones 006 y 010.' :
          'Confirma tu dirección con el correo que envía Supabase al crear la cuenta.');
        return;
      }
      if (emailLink === 'set-password') {
        showGate('password-setup', '', account.email);
        app.querySelector('input[name="password"]')?.focus();
        return;
      }
    }
    const data = await loadData();
    if (!demoMode && !data.members.some(row => row.user_id === state.account.user.id)) {
      showGate('error', 'Tu cuenta todavía no está vinculada al equipo comercial.');
      return;
    }
    state.data = data;
    state.page = readRoute();
    render();
    refreshRecordings();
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
  if (error.code === '23514' && error.message?.includes('actions_type_check')) return 'Aplica la migración 007 en Supabase para registrar la documentación.';
  if (error.code === '23514' || error.code === '22008') return 'Revisa la fecha y los campos obligatorios.';
  if (error.code === '23503') return 'La reunión tiene gestiones vinculadas o alguno de los datos seleccionados ya no está disponible.';
  if (error.code === 'P0002') return 'El registro ya no está disponible o ha cambiado. Actualiza la página.';
  if (['PGRST202','PGRST204'].includes(error.code)) return 'Aplica la migración 011 en Supabase para guardar los datos comerciales.';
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
    state.clientFilter = 'active';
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
    case 'show-login':
    case 'show-signup':
      if (control.form?.dataset.saving !== 'true') {
        const email = control.form?.elements.email?.value || id;
        showGate(action === 'show-login' ? 'login' : 'signup', '', email);
        app.querySelector('input[name="email"]')?.focus();
      }
      break;
    case 'skip-password-setup':
      if (control.form.dataset.saving !== 'true') await start();
      break;
    case 'account': {
      const me = currentMember();
      openDialog('Tu cuenta', form('profile', me.id,
        `<p class="gate-help">${demoMode ? 'Modo demo · Los cambios se guardan en este navegador.' : escape(state.account.user.email)}</p>
        ${field('Tu nombre', 'name', me.name, 'text', true)}
        ${select('Tipo de cuenta','account_type',Object.entries(roles),me.account_type)}
        <p class="voice-help">El tipo de cuenta se muestra en las reuniones y en los informes.</p>
        ${demoMode ? '' : button('Crear o cambiar contraseña', 'account-password-setup', null) + button('Cerrar sesión', 'signout', 'logout')}`, 'Guardar perfil'));
      break;
    }
    case 'account-password-setup':
      dialog.close();
      state.data = null;
      showGate('password-setup', '', state.account.user.email);
      app.querySelector('input[name="password"]')?.focus();
      break;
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
      state.pipelineFilter = 'active';
      navigate('pipeline', true);
      break;
    case 'clear-report':
      state.query = state.member = '';
      state.filters = {};
      state.meetingsFilter = 'all';
      render();
      break;
    case 'export-report': {
      if (invalidPeriod()) return notify('Revisa el intervalo de fechas.');
      const clients = state.page === 'clientes';
      const rows = clients ? filteredClients() : meetingRows();
      if (!rows.length) return notify('No hay datos para exportar con estos filtros.');
      control.disabled = true;
      try {
        const { exportReport } = await import('./export.js');
        await exportReport(state.data, rows, clients, dateFromToday());
      } catch {
        notify('No se pudo generar el Excel. Vuelve a intentarlo.');
      } finally {
        control.disabled = false;
      }
      break;
    }
    case 'client-filter':
      state.clientFilter = id;
      render();
      document.querySelector(`[data-action="client-filter"][data-id="${id}"]`)?.focus();
      break;
    case 'archive-company':
    case 'restore-company': {
      const archive = action === 'archive-company';
      control.disabled = true;
      try {
        await persist('companies', { id, archived_at: archive ? new Date().toISOString() : null });
        state.clientFilter = archive ? 'archived' : 'active';
        render();
        notify(archive ? 'Cliente archivado. Puedes restaurarlo desde Archivados.' : 'Cliente restaurado');
      } catch (error) {
        control.disabled = false;
        notify(error.code === 'PGRST204' ? 'Aplica la migración 009 en Supabase para archivar clientes.' : formMessage(error));
      }
      break;
    }
    case 'delete-company': {
      const name = company(id).name;
      openDialog('Eliminar cliente', form('delete-company', id, `
        <p>Se eliminarán definitivamente <strong>${escape(name)}</strong> y todas sus reuniones, transcripciones, tareas y acciones para todo el equipo.</p>
        <p>Esta operación no se puede deshacer. Si quieres conservar el historial, puedes archivar al cliente.</p>
        <label>Escribe ${escape(name)} para confirmar<input name="confirmation" autocomplete="off" required></label>`, 'Eliminar definitivamente'));
      break;
    }
    case 'pipeline-filter':
      state.pipelineFilter = id;
      render();
      document.querySelector(`[data-action="pipeline-filter"][data-id="${id}"]`)?.focus();
      break;
    case 'back-clients':
      state.clientFilter = company(state.clientId)?.archived_at ? 'archived' : 'active';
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
    case 'full-meeting': meetingForm(meetingById(id), null, false, true); break;
    case 'hide-recording':
      localStorage.setItem('seen-' + id, '1');
      showRecordingStatus();
      break;
    case 'abort-recording':
    case 'read-recording':
    case 'review-recording': {
      const row = meetingById(dialog.dataset.meetingId);
      const output = control.closest('.meeting-recording').querySelector('.recording-text');
      control.disabled = true;
      try {
        if (action === 'abort-recording') {
          await queueRecording(id,0);
          refreshRecordings();
          if (control.isConnected) meetingDetail(row);
          break;
        }
        if (action === 'read-recording' && !output.hidden) {
          output.hidden = true;
          control.textContent = 'Ver transcripción';
          break;
        }
        const { transcript, draft } = await recordingText(id);
        if (!control.isConnected || !dialog.open) break;
        if (action === 'review-recording' && draft) {
          meetingForm(row);
          const editor = dialog.querySelector('form');
          applyVoiceDraft(editor, row, { draft, transcript:'' }, { companyId:row.company_id, meetingDate:row.date });
          delete editor.dataset.voiceTranscript;
          editor.dataset.reviewId = id;
          editor.elements.notes.focus();
        } else {
          output.hidden = false;
          output.textContent = transcript || 'No hay transcripción disponible.';
          control.textContent = 'Ocultar transcripción';
        }
      } catch {
        output.hidden = false;
        output.textContent = 'No se pudo consultar la grabación. Inténtalo otra vez.';
      } finally { control.disabled = false; }
      break;
    }
    case 'voice-meeting': {
      const row = state.data.meetings.find(item => item.id === id);
      if (row) meetingForm(row, null, true);
      break;
    }
    case 'add-task':
    case 'add-action':
      addWorkflowItem(control.form, action.slice(4));
      control.form.querySelector('.workflow-item:last-of-type input')?.focus();
      break;
    case 'remove-item': control.closest('.workflow-item').remove(); break;
    case 'new-task': {
      const owner = state.page === 'pipeline' ? pipelineRecords(state.data, dateFromToday(), state.pipelineFilter).find(row => row.company.id === id)?.memberId : null;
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
    case 'toggle-document': {
      if (!currentMember() || !Object.hasOwn(documents, id)) break;
      const sent = control.getAttribute('aria-pressed') === 'true';
      control.disabled = true;
      try {
        await persist('actions', {
          company_id: state.clientId, member_id: currentMember().id, date: dateFromToday(),
          type: sent ? id + '_reset' : id,
          notes: sent ? 'Se ha desmarcado el envío en la ficha del cliente.' : documents[id][1] + ' a ' + company(state.clientId).name + '.',
        });
        render();
        notify(sent ? 'Envío desmarcado' : 'Envío registrado en el historial');
      } catch (error) {
        control.disabled = false;
        notify(formMessage(error));
      }
      break;
    }
    case 'toggle-task': {
      const row = state.data.tasks.find(item => item.id === id);
      if (!row) break;
      const suggested = suggestedDocuments(row.title);
      if (!row.completed_at && suggested.length) {
        const sent = sentDocuments(state.data.actions.filter(item => item.company_id === row.company_id));
        openDialog('Completar tarea', form('delivery', id, `<strong>${escape(row.title)}</strong>
          <p>Marca los envíos que quieres añadir al historial de ${escape(company(row.company_id)?.name)}.</p>
          ${Object.entries(documents).map(([key,[label]]) =>
            `<label class="delivery-choice"><input type="checkbox" name="document" value="${key}" ${suggested.includes(key) && !sent[key] ? 'checked' : ''}>${label}${sent[key] ? ' · Ya registrado' : ''}</label>`).join('')}`, 'Completar tarea'));
        break;
      }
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
  if (input.dataset.reportFilter) {
    state.filters[input.dataset.reportFilter] = input.value;
    document.querySelector('#meeting-results, #client-results').innerHTML = reportResults(state.page === 'clientes');
  } else if (input.id === 'report-period') {
    state.reportDays = Number(input.value);
    input.closest('.team-report').outerHTML = teamReport();
    document.querySelector('#report-period')?.focus();
  } else if (input.id === 'result-filter') {
    state.meetingsFilter = input.value || 'all';
    render();
    document.querySelector('#result-filter').focus();
  } else if (input.id === 'member-filter') {
    state.member = input.value;
    render();
    document.querySelector('#member-filter')?.focus();
  } else if (activeForm?.dataset.form === 'meeting' && input.name === 'status') {
    const held = input.value === 'held';
    document.querySelector('#result-field').hidden = !held;
    activeForm.elements.result.required = held;
    activeForm.querySelector('.result-help').textContent = held ? results[activeForm.elements.result.value]?.[2] ?? '' : '';
  } else if (activeForm?.dataset.form === 'meeting' && input.name === 'result') {
    activeForm.querySelector('.result-help').textContent = results[input.value]?.[2] ?? '';
  }
});

document.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  state.query = event.target.value;
  const list = document.querySelector('#meeting-results, #client-results, #pipeline-results');
  if (!list) return;
  if (state.page === 'pipeline') list.innerHTML = pipelineBoard();
  else list.innerHTML = reportResults(state.page === 'clientes');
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
    if (kind === 'login' || kind === 'signup') {
      const email = values.email.trim().toLowerCase();
      if (!isCorporateEmail(email)) {
        alert.textContent = `Usa una dirección ${corporateDomains}.`;
        return;
      }
      if (kind === 'signup' && values.password !== values.confirm_password) {
        alert.textContent = 'Las contraseñas no coinciden.';
        return;
      }
      try {
        if (kind === 'signup' && !await signUp(email, values.password)) {
          showGate('signup-sent', '', email);
          return;
        }
        if (kind === 'login') await signIn(email, values.password);
      } catch (error) {
        if (error.code === 'email_not_confirmed') {
          alert.textContent = 'Confirma la cuenta desde el correo que te envió Supabase.';
        } else if (error.status === 429) {
          alert.textContent = 'Se han hecho varios intentos. Espera un momento antes de volver a probar.';
        } else {
          alert.textContent = kind === 'login' ? 'Revisa tu correo y contraseña.' :
            'No se pudo crear la cuenta. Si ya tienes una, prueba a iniciar sesión.';
        }
        return;
      }
      await start();
      return;
    }
    if (kind === 'password-setup') {
      if (values.password !== values.confirm_password) {
        alert.textContent = 'Las contraseñas no coinciden.';
        return;
      }
      try {
        await setTeamPassword(values.password);
      } catch (error) {
        alert.textContent = error.code === 'same_password' ? 'Elige una contraseña distinta de la anterior.' :
          'No se pudo guardar la contraseña. Si tu sesión es antigua, vuelve a entrar o usa un correo de recuperación de Supabase.';
        return;
      }
      await start();
      return;
    }
    if (kind === 'delete-company') {
      if (values.confirmation.trim() !== company(id)?.name.trim()) {
        alert.textContent = 'El nombre no coincide con el cliente.';
        return;
      }
      const linked = new Set(state.data.meetings.filter(row => row.company_id === id).map(row => row.id));
      if ([...linked].some(meetingId => uploads.has(meetingId))) {
        alert.textContent = 'Espera a que termine la subida de la grabación.';
        return;
      }
      try {
        await deleteCompany(id, values.confirmation);
      } catch (error) {
        alert.textContent = ({
          '22023': 'El nombre ha cambiado. Recarga la ficha antes de continuar.',
          '55006': 'Espera a que termine el procesamiento y la limpieza del audio. Si hay una subida interrumpida, cancélala desde la reunión.',
          PGRST202: 'Aplica la migración 009 en Supabase para eliminar clientes.',
        })[error.code] || formMessage(error);
        return;
      }
      state.data.companies = state.data.companies.filter(row => row.id !== id);
      for (const table of ['meetings','tasks','actions']) {
        state.data[table] = state.data[table].filter(row => row.company_id !== id);
      }
      jobs = jobs.filter(job => !linked.has(job.meeting_id));
      state.clientId = null;
      dialog.close();
      navigate(state.clientOrigin, state.clientOrigin === 'pipeline');
      refreshRecordings();
      notify('Cliente e historial eliminados');
      return;
    }
    if (kind === 'delivery') {
      const saved = await completeDelivery(id, new FormData(currentForm).getAll('document'), dateFromToday());
      mergeRecord('tasks', saved.task);
      saved.actions.forEach(row => mergeRecord('actions', row));
      dialog.close();
      render();
      notify('Tarea completada');
      return;
    }
    for (const [name, value] of Object.entries(values)) values[name] = value.trim();
    if (kind === 'profile') {
      if (!values.name) { alert.textContent = 'Escribe tu nombre.'; return; }
      mergeRecord('members', await updateMyProfile(values.name, values.account_type));
      dialog.close();
      render();
      notify('Perfil actualizado');
      return;
    }
    const requiredText = ({ company: ['name'], meeting: values.company_id === '__new__' ? ['company_name'] : [], task: ['title'], action: ['notes'] })[kind];
    if (requiredText.some(name => !values[name])) {
      alert.textContent = 'Completa los campos obligatorios.';
      return;
    }
    let message;
    if (kind === 'meeting') {
      let proposal;
      try { proposal = proposalValues(values); }
      catch (error) { alert.textContent = error.message; return; }
      const participantIds = new FormData(currentForm).getAll('extra_seller').filter(id => id !== values.member_id);
      const changes = clientChanges(values, company(values.company_id));
      const recording = selectedRecording(currentForm);
      if (recording) {
        if (values.date > dateFromToday() || values.status === 'canceled') {
          alert.textContent = 'Comprueba la fecha y el estado. Elige una reunión ya celebrada.';
          return;
        }
        if (uploads.has(id) || jobs.some(job => job.meeting_id === id && activeJob(job))) {
          alert.textContent = 'Ya hay una grabación en curso para esta reunión.';
          return;
        }
        await verifyRecordingServer();
      }
      const tasks = workflowItems(currentForm, 'task');
      const actions = workflowItems(currentForm, 'action');
      if (values.notes.length > 12000 || tasks.some(row => !row.title) || actions.some(row => !row.notes)) {
        alert.textContent = 'Comprueba los títulos, los detalles de las acciones y el límite de 12 000 caracteres de los acuerdos.';
        return;
      }
      const newCompany = values.company_id === '__new__' ?
        { name: values.company_name, contact: values.contact, color: colors[state.data.companies.length % colors.length] } : null;
      const saved = await saveMeetingWorkflow({
        requestId: currentForm.dataset.requestId,
        meeting: {
          id, company_id: newCompany ? null : values.company_id, member_id: values.member_id, date: values.date,
          time: values.time || null, status: values.status, result: values.status === 'held' ? values.result : null,
          service: values.service, notes: values.notes, ...proposal, decision_date: values.decision_date || null, participant_ids: participantIds,
        },
        newCompany, tasks, actions, clientChanges: changes,
        transcript: currentForm.dataset.voiceTranscript,
      });
      mergeRecord('companies', saved.company);
      mergeRecord('meetings', saved.meeting);
      saved.tasks?.forEach(row => mergeRecord('tasks', row));
      saved.actions?.forEach(row => mergeRecord('actions', row));
      message = currentForm.dataset.voiceTranscript ? 'Nota de voz guardada en la reunión' : 'Reunión guardada';
      if (currentForm.dataset.reviewId) localStorage.setItem('seen-' + currentForm.dataset.reviewId, '1');
      if (recording) {
        const meetingId = saved.meeting.id;
        uploadRecording(meetingId, recording, showRecordingStatus).then(() => {
          notify('Subida completa. Ya puedes cerrar la pestaña.');
        }).catch(error => {
          notify('Reunión guardada. ' + error.message);
        }).finally(refreshRecordings);
      }
      if (tasks.length) message += ' · ' + tasks.length + (tasks.length === 1 ? ' tarea creada' : ' tareas creadas');
    } else if (kind === 'company') {
      if ('lead_source' in values) values.lead_source ||= null;
      if ('requirements_date' in values) values.requirements_date ||= null;
      const saved = await persist('companies', { id, ...values, color: company(id)?.color ?? colors[state.data.companies.length % colors.length] });
      if (state.page === 'clientes') {
        state.clientFilter = saved.archived_at ? 'archived' : 'active';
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
  state.pipelineFilter = 'active';
  state.filters = {};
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
