/* ===========================================================
   Reis Placar — interface
   =========================================================== */

const $ = (sel, el) => (el || document).querySelector(sel);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = (src, cls) => src ? `<img class="${cls || 'logo'}" src="${esc(src)}" loading="lazy" alt="" onerror="this.style.visibility='hidden'">` : `<span class="${cls || 'logo'} ph"></span>`;
const sportOf = (id) => SPORTS.find(s => s.id === id) || { icon: '•', name: id };
const groupLabel = (lg) => { const sp = sportOf(lg.sport).name; return lg.sport === 'futebol' ? sp + ' · ' + lg.group : sp; };
const NOTE_PT = [[/relegation play.?off/i, 'Playoff de rebaixamento'], [/relegation/i, 'Rebaixamento'], [/promotion play.?off/i, 'Playoff de acesso'],
  [/promotion/i, 'Acesso'], [/champions league qualif/i, 'Qualificação Liga dos Campeões'], [/champions league/i, 'Liga dos Campeões'],
  [/europa league/i, 'Liga Europa'], [/conference league/i, 'Liga Conferência'], [/libertadores qualif/i, 'Pré-Libertadores'],
  [/sudamericana|sul-americana/i, 'Sul-Americana'], [/knockout.*play.?off/i, 'Playoff mata-mata'], [/round of 16/i, 'Oitavas de final'],
  [/eliminated/i, 'Eliminado'], [/playoffs?/i, 'Playoffs'], [/play-in/i, 'Play-in']];
const notePT = (d) => { for (const [re, pt] of NOTE_PT) if (re.test(d)) return pt; return d; };
const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/* ---------- fontes de dados ---------- */
const SOURCES = [];
LEAGUES.forEach(lg => {
  if (lg.unavailable) return;
  if (lg.espn) {
    SOURCES.push({ id: 'espn:' + lg.espn, type: 'espn', lg, path: lg.espn });
    (lg.espnAlt || []).forEach(p => SOURCES.push({ id: 'espn:' + p, type: 'espn', lg, path: p }));
  }
});
SOURCES.push({ id: 'apif', type: 'apif' });
SOURCES.push({ id: 'apiv', type: 'apiv' });

LEAGUES.forEach(lg => { const l = Store.get('logo:' + lg.key, ''); if (l) lg.logo = l; });

const state = {
  tab: 'hoje',
  day: new Date(),
  sport: 'all',
  liveOnly: false,
  bySource: {},
  fetched: {},
  errors: {},
  loading: false,
  lastUpdate: null,
  stack: [],          // telas abertas por cima (jogo, liga, ajustes)
  detail: null,       // { id, tab, summary, events, at }
  league: null,       // { key, tab, data }
  standCache: {},
  paused: false,
  ligasQuery: '',
};

/* ---------- tema ---------- */
function applyTheme(id) {
  const t = THEMES.find(x => x.id === id) || THEMES[0];
  const r = document.documentElement.style;
  r.setProperty('--bg', t.bg); r.setProperty('--surface', t.surface); r.setProperty('--surface2', t.surface2);
  r.setProperty('--line', t.line); r.setProperty('--text', t.text); r.setProperty('--muted', t.muted);
  r.setProperty('--accent', t.accent); r.setProperty('--on-accent', t.onAccent);
  document.documentElement.classList.toggle('light', !!t.light);
  Store.set('theme', t.id);
  try { if (window.AndroidApp) window.AndroidApp.setBarColor(t.bg, !!t.light); } catch (e) { /* navegador */ }
}

/* ---------- carregamento dos jogos do dia ---------- */
function dayKey(d) { return ymd(d); }

function sourceActive(id, now) {
  return (state.bySource[id] || []).some(m => m.state === 'in' ||
    (m.state === 'pre' && m.start - now < 15 * 60e3 && now - m.start < 4 * 3600e3));
}

async function loadDay(force) {
  if (state.loading) return;
  const day = state.day;
  const dk = dayKey(day);
  const isToday = sameDay(day, new Date());
  const now = Date.now();
  const key = apiKey();
  const due = SOURCES.filter(s => {
    if (s.type !== 'espn' && !key) return false;
    const f = state.fetched[s.id];
    if (force || !f || f.day !== dk) return true;
    if (!isToday) return false;
    const active = sourceActive(s.id, now);
    const every = s.type === 'espn' ? (active ? 25e3 : 5 * 60e3) : (active ? 120e3 : 15 * 60e3);
    return now - f.at >= every;
  });
  if (!due.length) return;
  state.loading = true;
  renderStatusBar();
  await pool(due, 8, async (s) => {
    try {
      let ms;
      if (s.type === 'espn') ms = await fetchEspnScoreboard(s.lg, s.path, day);
      else if (s.type === 'apif') ms = await fetchApifDay(day);
      else ms = await fetchApivDay(day);
      if (dayKey(state.day) !== dk) return; // usuário trocou de dia
      state.bySource[s.id] = ms;
      state.fetched[s.id] = { at: Date.now(), day: dk };
      delete state.errors[s.id];
    } catch (e) {
      state.errors[s.id] = String(e.message || e);
      state.fetched[s.id] = { at: Date.now(), day: dk };
    }
    scheduleRender();
  });
  state.loading = false;
  state.lastUpdate = new Date();
  scheduleRender();
}

function allMatches() {
  const seen = new Set();
  const out = [];
  Object.values(state.bySource).forEach(arr => (arr || []).forEach(m => {
    if (seen.has(m.id)) return;
    seen.add(m.id); out.push(m);
  }));
  return out;
}
function findMatch(id) { return allMatches().find(m => m.id === id); }

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

/* ---------- renderização principal ---------- */
function render() {
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab));
  $('#view-hoje').hidden = state.tab !== 'hoje';
  $('#view-ligas').hidden = state.tab !== 'ligas';
  if (state.tab === 'hoje') renderHoje(); else renderLigas();
  renderOverlays();
}

function renderStatusBar() {
  const el = $('#updated');
  if (!el) return;
  if (state.loading) el.innerHTML = '<span class="spin"></span> atualizando…';
  else if (state.lastUpdate) el.textContent = 'Atualizado ' + hhmm(state.lastUpdate) + ':' + pad(state.lastUpdate.getSeconds());
  else el.textContent = '';
}

function dateLabel(d) {
  const today = new Date();
  const base = WEEK[d.getDay()] + ' ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1);
  if (sameDay(d, today)) return 'Hoje · ' + base;
  if (sameDay(d, addDays(today, -1))) return 'Ontem · ' + base;
  if (sameDay(d, addDays(today, 1))) return 'Amanhã · ' + base;
  return base;
}

function renderHoje() {
  $('#datelabel').textContent = dateLabel(state.day);
  const all = allMatches();
  const live = all.filter(m => m.state === 'in');

  // chips de esportes
  const counts = {};
  all.forEach(m => { counts[m.sport] = (counts[m.sport] || 0) + 1; });
  const chips = [`<button class="chip live ${state.liveOnly ? 'on' : ''}" data-live="1"><span class="dot"></span>AO VIVO <b>${live.length}</b></button>`,
    `<button class="chip ${state.sport === 'all' ? 'on' : ''}" data-sport="all">Todos <b>${all.length}</b></button>`]
    .concat(SPORTS.map(s => `<button class="chip ${state.sport === s.id ? 'on' : ''}" data-sport="${s.id}">${s.icon} ${s.name}${counts[s.id] ? ' <b>' + counts[s.id] + '</b>' : ''}</button>`));
  $('#chips').innerHTML = chips.join('');

  let ms = all;
  if (state.sport !== 'all') ms = ms.filter(m => m.sport === state.sport);
  if (state.liveOnly) ms = ms.filter(m => m.state === 'in');

  const groups = new Map();
  ms.forEach(m => {
    if (!groups.has(m.groupKey)) groups.set(m.groupKey, { key: m.groupKey, name: m.groupName, lg: LEAGUE_BY_KEY[m.leagueKey], items: [] });
    groups.get(m.groupKey).items.push(m);
  });
  const sorted = [...groups.values()].sort((a, b) =>
    (LEAGUE_ORDER[a.lg.key] - LEAGUE_ORDER[b.lg.key]) || a.name.localeCompare(b.name));

  let html = '';
  if (!apiKey() && (state.sport === 'all' || state.sport === 'futebol' || state.sport === 'volei') && !Store.get('hideKeyTip', false)) {
    html += `<div class="tip">Série C, Série D, Copa do Nordeste, Copinha, estaduais (exceto SP, RJ, MG e RS), Liga Portugal 2 e vôlei precisam de uma chave gratuita da API-Sports. <a data-open="settings">Configurar</a> · <a data-hidetip="1">Ocultar</a></div>`;
  }
  if (state.sport === 'futsal') {
    html += `<div class="empty">🥅<br>A Liga Nacional de Futsal não tem nenhuma fonte de dados aberta disponível. Assim que houver uma, ela pode ser ligada aqui.</div>`;
  }
  sorted.forEach(g => {
    g.items.sort((a, b) => (a.start - b.start) || String(a.home.name || a.session).localeCompare(String(b.home.name || b.session)));
    const liveN = g.items.filter(m => m.state === 'in').length;
    const logo = g.lg.logo ? img(g.lg.logo, 'lglogo') : `<span class="lgflag">${g.lg.flag || sportOf(g.lg.sport).icon}</span>`;
    html += `<section class="group">
      <header class="ghead" data-league="${esc(g.lg.key)}">
        ${logo}
        <div class="gname"><small>${esc(groupLabel(g.lg))}</small><span>${esc(g.name)}</span></div>
        ${liveN ? `<span class="badge">${liveN} ao vivo</span>` : ''}
        <span class="gmore">Tabela ›</span>
      </header>
      ${g.items.map(rowHtml).join('')}
    </section>`;
  });
  if (!sorted.length && state.sport !== 'futsal') {
    const loadingNow = state.loading && !Object.keys(state.fetched).length;
    html += loadingNow ? `<div class="empty"><span class="spin big"></span><br>Buscando jogos…</div>`
      : `<div class="empty">${state.liveOnly ? 'Nenhum jogo ao vivo agora.' : 'Nenhum evento nas competições acompanhadas neste dia.'}</div>`;
  }
  const errs = Object.keys(state.errors).filter(k => k === 'apif' || k === 'apiv');
  if (errs.length) html += `<div class="tip err">API-Sports: ${esc(state.errors[errs[0]])}</div>`;
  const espnErr = Object.keys(state.errors).filter(k => k.startsWith('espn:')).length;
  if (espnErr && espnErr === SOURCES.filter(s => s.type === 'espn').length) {
    html += `<div class="tip err">Sem conexão com a internet ou servidor indisponível. Puxe para baixo para tentar de novo.</div>`;
  }
  $('#list').innerHTML = html;
  renderStatusBar();
}

function statusCell(m) {
  if (m.state === 'pre') return `<span class="time">${hhmm(m.start)}</span>`;
  if (m.state === 'in') return `<span class="live-txt">${esc(m.text)}${/'$/.test(m.text) ? '' : ''}</span>`;
  if (m.state === 'off') return `<span class="off">${esc(m.text)}</span>`;
  return `<span class="fin">${esc(m.text || 'Fim')}</span>`;
}

function rowHtml(m) {
  if (m.kind === 'race') {
    const podium = (m.drivers || []).slice(0, 3).map(d => esc(d.name.split(' ').slice(-1)[0])).join(' · ');
    return `<div class="row race ${m.state === 'in' ? 'is-live' : ''}" data-match="${esc(m.id)}">
      <div class="st">${statusCell(m)}</div>
      <div class="teams"><div class="tm"><b>${esc(m.session)}</b></div>
      <div class="tm sub">${m.state === 'pre' ? esc(m.venue) : (podium ? '🏆 ' + podium : esc(m.venue))}</div></div>
      <div class="sc"></div></div>`;
  }
  const scoreH = m.home.score != null && m.state !== 'pre' ? esc(m.home.score) : '';
  const scoreA = m.away.score != null && m.state !== 'pre' ? esc(m.away.score) : '';
  const red = (n) => n ? `<span class="redcard">${n > 1 ? n : ''}</span>` : '';
  const sets = (t) => (m.kind === 'tennis' || m.sport === 'volei') && m.state !== 'pre'
    ? `<span class="sets">${(t.lines || []).map(v => `<i>${esc(v)}</i>`).join('')}</span>` : '';
  const w = (t) => (m.state === 'post' && t.winner) ? 'win' : '';
  const pens = m.state === 'post' && m.home.shootout != null && m.away.shootout != null ? `<div class="pens">pên. ${esc(m.home.shootout)}-${esc(m.away.shootout)}</div>` : '';
  return `<div class="row ${m.state === 'in' ? 'is-live' : ''}" data-match="${esc(m.id)}">
    <div class="st">${statusCell(m)}</div>
    <div class="teams">
      <div class="tm ${w(m.home)}">${img(m.home.logo)}<span class="nm">${esc(m.home.name)}</span>${red(m.home.red)}</div>
      <div class="tm ${w(m.away)}">${img(m.away.logo)}<span class="nm">${esc(m.away.name)}</span>${red(m.away.red)}</div>
      ${pens}
    </div>
    <div class="sc ${m.state === 'in' ? 'live-sc' : ''}">
      <div class="${w(m.home)}">${sets(m.home)}<b>${scoreH}</b></div>
      <div class="${w(m.away)}">${sets(m.away)}<b>${scoreA}</b></div>
    </div>
  </div>`;
}

/* ---------- aba Ligas ---------- */
function renderLigas() {
  const q = norm(state.ligasQuery);
  const key = apiKey();
  let html = '';
  SPORTS.forEach(sp => {
    const ls = LEAGUES.filter(l => l.sport === sp.id && (!q || norm(l.name + ' ' + l.group).includes(q)));
    if (!ls.length) return;
    html += `<h3 class="sec">${sp.icon} ${esc(sp.name)}</h3>`;
    let lastGroup = '';
    ls.forEach(l => {
      if (sp.id === 'futebol' && l.group !== lastGroup) { html += `<div class="subsec">${esc(l.group)}</div>`; lastGroup = l.group; }
      const needKey = (l.apif || l.apiv) && !key;
      const tag = l.unavailable ? '<span class="tag">indisponível</span>' : needKey ? '<span class="tag">precisa de chave</span>' : '';
      const logo = l.logo ? img(l.logo, 'lglogo') : `<span class="lgflag">${l.flag || sp.icon}</span>`;
      html += `<div class="lrow" data-league="${esc(l.key)}">${logo}<span class="lname">${esc(l.name)}</span>${tag}<span class="chev">›</span></div>`;
    });
  });
  if (!html) html = '<div class="empty">Nenhuma competição encontrada.</div>';
  $('#ligas-list').innerHTML = html;
}

/* ---------- telas sobrepostas ---------- */
function push(kind) { state.stack.push(kind); if (kind === 'settings') renderSettings(); renderOverlays(); }
function pop() {
  const k = state.stack.pop();
  if (k === 'match') state.detail = null;
  if (k === 'league') state.league = state.stack.includes('league') ? state.league : null;
  renderOverlays();
  return !!k;
}
window.appBack = function () { return pop(); };

function renderOverlays() {
  const top = state.stack[state.stack.length - 1];
  ['match', 'league', 'settings'].forEach(k => {
    const el = $('#ov-' + k);
    const open = state.stack.includes(k);
    el.classList.toggle('open', open);
    el.style.zIndex = open ? 10 + state.stack.lastIndexOf(k) : '';
  });
  if (state.stack.includes('match')) renderMatch();
  if (state.stack.includes('league')) renderLeague();
}

/* troca o conteúdo de uma tela mantendo a posição de rolagem */
function setOverlay(el, html) {
  const sc = el.querySelector('.scroll');
  const top = sc ? sc.scrollTop : 0;
  el.innerHTML = html;
  const sc2 = el.querySelector('.scroll');
  if (sc2 && top) sc2.scrollTop = top;
}

/* ---------- detalhe do jogo ---------- */
function openMatch(id) {
  state.detail = { id, tab: 'resumo', summary: null, events: null, at: 0, loading: false };
  const m = findMatch(id);
  state.detail.snapshot = m;
  push('match');
  loadMatchExtra(true);
}

async function loadMatchExtra(first) {
  const d = state.detail;
  if (!d) return;
  const m = findMatch(d.id) || d.snapshot;
  if (!m) return;
  d.loading = true;
  if (first) renderMatch();
  try {
    if (m.src === 'espn' && m.kind === 'team') d.summary = await fetchEspnSummary(m);
    if (m.src === 'apif' && m.state !== 'pre') d.events = await fetchApifEvents(m);
    d.error = null;
  } catch (e) { d.error = String(e.message || e); }
  d.loading = false;
  d.at = Date.now();
  if (state.detail === d) renderMatch();
}

function matchTabs(m, lg) {
  const tabs = [['resumo', 'Resumo']];
  if (m.kind === 'team' && m.src === 'espn') tabs.push(['stats', 'Estatísticas']);
  if (m.kind === 'team' && !lg.cup && !lg.unavailable) tabs.push(['tabela', 'Classificação']);
  else if (m.kind === 'team' && lg.cup) tabs.push(['tabela', 'Classificação']);
  return tabs;
}

function renderMatch() {
  const d = state.detail;
  const el = $('#ov-match');
  if (!d) { el.innerHTML = ''; return; }
  const m = findMatch(d.id) || d.snapshot;
  if (!m) { el.innerHTML = topbar('Jogo') + '<div class="empty">Jogo não encontrado.</div>'; return; }
  if (findMatch(d.id)) d.snapshot = m;
  const lg = LEAGUE_BY_KEY[m.leagueKey];
  const tabs = matchTabs(m, lg);
  let head;
  if (m.kind === 'race') {
    head = `<div class="mhead race"><div class="mtitle">${esc(m.session)}</div><div class="msub">${esc(m.groupName.replace('F1 · ', ''))}</div>
      <div class="mstatus ${m.state === 'in' ? 'live-txt' : ''}">${m.state === 'pre' ? 'Início ' + hhmm(m.start) : esc(m.text || m.detail)}</div></div>`;
  } else {
    const score = m.state === 'pre' ? `<span class="vs">${hhmm(m.start)}</span>`
      : `<span class="${m.state === 'in' ? 'acc' : ''}">${esc(m.home.score != null ? m.home.score : '-')}</span><i>-</i><span class="${m.state === 'in' ? 'acc' : ''}">${esc(m.away.score != null ? m.away.score : '-')}</span>`;
    const pens = m.home.shootout != null && m.away.shootout != null ? `<div class="msub">Pênaltis: ${esc(m.home.shootout)} - ${esc(m.away.shootout)}</div>`
      : (m.penalties ? `<div class="msub">Pênaltis: ${esc(m.penalties.home)} - ${esc(m.penalties.away)}</div>` : '');
    const statusTxt = m.state === 'pre' ? dateLabel(m.start) : m.state === 'in' ? esc(m.text) : esc(m.text === 'Fim' ? 'Encerrado' : m.text);
    head = `<div class="mhead">
      <div class="mteam">${img(m.home.logo, 'biglogo')}<span>${esc(m.home.full || m.home.name)}</span></div>
      <div class="mscore"><div class="big">${score}</div><div class="mstatus ${m.state === 'in' ? 'live-txt' : ''}">${statusTxt}</div>${pens}</div>
      <div class="mteam">${img(m.away.logo, 'biglogo')}<span>${esc(m.away.full || m.away.name)}</span></div>
    </div>`;
  }
  const meta = [m.round, m.venue, m.note].filter(Boolean).map(esc).join(' · ');
  let body = '';
  if (d.tab === 'resumo') body = matchSummaryHtml(m, d);
  else if (d.tab === 'stats') body = matchStatsHtml(m, d);
  else if (d.tab === 'tabela') body = standingsBlock(lg, [m.home.id, m.away.id]);
  setOverlay(el, topbar(lg.name, 'league:' + lg.key) + `<div class="scroll">${head}
    ${meta ? `<div class="meta">${meta}</div>` : ''}
    <div class="tabs">${tabs.map(([k, n]) => `<button data-mtab="${k}" class="${d.tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="tabbody">${body}</div></div>`);
  if (d.tab === 'tabela') ensureStandings(lg);
}

function topbar(title, link) {
  return `<div class="topbar"><button class="back" data-back="1" aria-label="Voltar">‹</button><div class="ttl" ${link ? `data-goto="${esc(link)}"` : ''}>${esc(title)}</div></div>`;
}

function minuteNum(s) {
  const mm = /(\d+)(?:\+(\d+))?/.exec(String(s || ''));
  return mm ? (+mm[1]) + (mm[2] ? +mm[2] / 100 : 0) : 0;
}

function matchSummaryHtml(m, d) {
  if (m.kind === 'race') {
    if (!m.drivers || !m.drivers.length) return `<div class="empty">Sessão começa às ${hhmm(m.start)}.<br>${esc(m.venue)}</div>`;
    return `<table class="tbl"><thead><tr><th>#</th><th class="l">Piloto</th><th class="l">Equipe</th><th>Tempo</th></tr></thead><tbody>${m.drivers.map(x =>
      `<tr><td>${esc(x.pos)}</td><td class="l">${img(x.flag, 'flag')} ${esc(x.name)}</td><td class="l muted">${esc(x.team)}</td><td>${esc(x.info)}</td></tr>`).join('')}</tbody></table>`;
  }
  if (m.kind === 'tennis' || m.sport === 'volei' || m.sport === 'basquete' || m.sport === 'nfl') {
    let html = periodTable(m);
    if (d.summary) html += espnExtras(m, d.summary);
    if (m.state === 'pre') html += `<div class="empty small">Início às ${hhmm(m.start)}</div>`;
    return html;
  }
  // futebol
  if (m.state === 'pre') {
    return `<div class="empty">⏱️ O jogo ainda não começou.<br>Início às <b>${hhmm(m.start)}</b>${m.venue ? '<br>' + esc(m.venue) : ''}</div>`;
  }
  let inc = m.src === 'apif' ? (d.events || []) : (m.incidents || []);
  if (m.src === 'apif' && !d.events && d.loading) return '<div class="empty"><span class="spin big"></span></div>';
  inc = inc.slice().sort((a, b) => minuteNum(a.min) - minuteNum(b.min));
  if (!inc.length) return `<div class="empty small">Nenhum gol ou cartão até agora.</div>`;
  const icon = (i) => i.kind === 'goal' ? '⚽' : i.kind === 'red' ? '<span class="card red"></span>' : '<span class="card yellow"></span>';
  const extra = (i) => i.kind === 'goal' ? (i.own ? ' <small>(contra)</small>' : i.pen ? ' <small>(pên.)</small>' : '') : '';
  let html = '<div class="timeline">';
  let shownHT = false;
  inc.forEach(i => {
    if (!shownHT && minuteNum(i.min) > 45.99 && !/^45\+/.test(i.min)) { html += '<div class="tl-sep">2º tempo</div>'; shownHT = true; }
    const home = i.teamId === m.home.id;
    const cell = `<span class="ev ${i.kind}">${icon(i)} <span>${esc(i.player || i.text)}${extra(i)}</span></span>`;
    html += `<div class="tl ${i.kind === 'goal' ? 'goal' : ''}"><div class="tl-h">${home ? cell : ''}</div><div class="tl-m">${esc(i.min)}</div><div class="tl-a">${home ? '' : cell}</div></div>`;
  });
  html += '</div>';
  return html;
}

function periodTable(m) {
  const n = Math.max((m.home.lines || []).length, (m.away.lines || []).length);
  if (!n) return '';
  const label = m.kind === 'tennis' || m.sport === 'volei' ? 'Set' : 'Q';
  const hdr = Array.from({ length: n }, (_, i) => `<th>${m.sport === 'basquete' || m.sport === 'nfl' ? (i < 4 ? (i + 1) + 'º' : 'OT') : (i + 1) + 'º'}</th>`).join('');
  const row = (t) => `<tr><td class="l">${img(t.logo, 'logo')} ${esc(t.name)}</td>${Array.from({ length: n }, (_, i) => {
    const v = (t.lines || [])[i]; const tb = t.tiebreaks && t.tiebreaks[i] != null ? `<sup>${esc(t.tiebreaks[i])}</sup>` : '';
    return `<td>${v == null ? '' : esc(v)}${tb}</td>`;
  }).join('')}<td class="tot">${esc(t.score != null ? t.score : '')}</td></tr>`;
  return `<table class="tbl periods"><thead><tr><th class="l">${label === 'Set' ? 'Sets' : 'Períodos'}</th>${hdr}<th>T</th></tr></thead><tbody>${row(m.home)}${row(m.away)}</tbody></table>`;
}

function espnExtras(m, s) {
  let html = '';
  // NFL: pontuações
  if (m.sport === 'nfl' && s.scoringPlays && s.scoringPlays.length) {
    html += '<h4 class="sec2">Pontuações</h4><div class="plays">' + s.scoringPlays.map(p =>
      `<div class="play">${img(p.team && p.team.logo, 'logo')}<div><small>${esc((p.period && p.period.number) ? p.period.number + 'º Q' : '')} ${esc((p.clock && p.clock.displayValue) || '')}</small><div>${esc(p.text || '')}</div></div><b>${esc(p.awayScore)}-${esc(p.homeScore)}</b></div>`).join('') + '</div>';
  }
  // NBA/NFL: líderes
  if (s.leaders && s.leaders.length && (m.sport === 'basquete' || m.sport === 'nfl')) {
    html += '<h4 class="sec2">Destaques</h4>';
    s.leaders.forEach(tl => {
      const team = tl.team || {};
      const cats = (tl.leaders || []).slice(0, 3);
      if (!cats.length) return;
      html += `<div class="leaders"><div class="lteam">${img(team.logo || (team.logos && team.logos[0] && team.logos[0].href), 'logo')} ${esc(team.displayName || '')}</div>` +
        cats.map(c => {
          const top = (c.leaders || [])[0] || {};
          return `<div class="lcat"><small>${esc(translateStat(c.displayName || c.name))}</small><span>${esc((top.athlete && top.athlete.displayName) || '')}</span><b>${esc(top.displayValue || '')}</b></div>`;
        }).join('') + '</div>';
    });
  }
  return html;
}

const STAT_PT = {
  'Possession': 'Posse de bola', 'Shots': 'Finalizações', 'Shots on Goal': 'Chutes no gol', 'On Target': 'Chutes no gol', 'On Goal': 'Chutes no gol',
  'Corner Kicks': 'Escanteios', 'Fouls': 'Faltas', 'Offsides': 'Impedimentos', 'Yellow Cards': 'Cartões amarelos', 'Red Cards': 'Cartões vermelhos',
  'Saves': 'Defesas', 'Passes': 'Passes', 'Accurate Passes': 'Passes certos', 'Pass Completion %': 'Precisão de passes', 'Tackles': 'Desarmes',
  'Points': 'Pontos', 'Rebounds': 'Rebotes', 'Assists': 'Assistências', 'Passing Yards': 'Jardas passe', 'Rushing Yards': 'Jardas corrida',
  'Receiving Yards': 'Jardas recepção', 'Field Goal %': 'Arremessos %', 'Three Point %': '3 pontos %', 'Free Throw %': 'Lances livres %',
  'Turnovers': 'Erros (TO)', 'Steals': 'Roubos', 'Blocks': 'Tocos', 'Total Yards': 'Jardas totais', '1st Downs': 'First downs',
  'Possession Time': 'Tempo de posse', 'FG': 'Arremessos', '3PT': '3 pontos', 'FT': 'Lances livres', 'Effective Tackles': 'Desarmes certos',
  'Crosses': 'Cruzamentos', 'Accurate Crosses': 'Cruzamentos certos', 'Long Balls': 'Lançamentos', 'Blocked Shots': 'Chutes bloqueados',
  'Interceptions': 'Interceptações', 'Clearances': 'Cortes', 'Passing Leader': 'Passe', 'Rushing Leader': 'Corrida', 'Receiving Leader': 'Recepção',
};
function translateStat(s) { return STAT_PT[s] || s; }

function matchStatsHtml(m, d) {
  if (d.loading && !d.summary) return '<div class="empty"><span class="spin big"></span></div>';
  const teams = (d.summary && d.summary.boxscore && d.summary.boxscore.teams) || [];
  if (teams.length < 2) return '<div class="empty small">Estatísticas indisponíveis para este jogo.</div>';
  const byId = (id) => teams.find(t => String((t.team && t.team.id) || '') === id);
  const th = byId(m.home.id) || teams[0], ta = byId(m.away.id) || teams[1];
  const rows = (th.statistics || []).map(s => {
    const o = (ta.statistics || []).find(x => x.name === s.name) || {};
    return { label: translateStat(s.label || s.name), h: s.displayValue, a: o.displayValue };
  }).filter(r => r.h != null && r.h !== '');
  if (!rows.length) return '<div class="empty small">Estatísticas indisponíveis para este jogo.</div>';
  return '<div class="stats">' + rows.map(r => {
    const hv = parseFloat(r.h) || 0, av = parseFloat(r.a) || 0, tot = hv + av || 1;
    return `<div class="stat"><div class="sv"><b>${esc(r.h)}</b><span>${esc(r.label)}</span><b>${esc(r.a == null ? '' : r.a)}</b></div>
      <div class="bars"><i style="width:${(hv / tot * 100).toFixed(0)}%" class="${hv >= av ? 'hi' : ''}"></i><i style="width:${(av / tot * 100).toFixed(0)}%" class="${av > hv ? 'hi' : ''}"></i></div></div>`;
  }).join('') + '</div>';
}

/* ---------- classificação (compartilhada) ---------- */
function ensureStandings(lg) {
  const c = state.standCache[lg.key];
  if (c && (c.loading || Date.now() - c.at < 3 * 60e3)) return;
  state.standCache[lg.key] = Object.assign({}, c || {}, { loading: true });
  fetchStandings(lg).then(groups => {
    state.standCache[lg.key] = { groups, at: Date.now(), loading: false };
  }).catch(e => {
    state.standCache[lg.key] = { error: String(e.message || e), at: Date.now(), loading: false };
  }).then(() => renderOverlays());
}

const NOTE_COLORS = ['#22c55e', '#3b82f6', '#a855f7', '#eab308', '#06b6d4', '#f97316'];
function standingsBlock(lg, highlight) {
  if (lg.unavailable) return '<div class="empty">Sem fonte de dados disponível.</div>';
  if ((lg.apif || lg.apiv) && !apiKey()) return `<div class="empty">Esta competição precisa da chave gratuita da API-Sports.<br><a data-open="settings">Configurar chave</a></div>`;
  const c = state.standCache[lg.key];
  if (!c || (c.loading && !c.groups)) return '<div class="empty"><span class="spin big"></span></div>';
  if (c.error) return `<div class="empty small">Não foi possível carregar a classificação.<br><small>${esc(c.error)}</small></div>`;
  const groups = (c.groups || []).filter(g => g.rows.length);
  if (!groups.length) return `<div class="empty small">${lg.cup ? 'Competição em mata-mata — sem tabela de classificação.' : 'Classificação ainda não disponível.'}</div>`;
  const hdr = STANDING_HEADERS[lg.sport] || STANDING_HEADERS.futebol;
  const hl = new Set((highlight || []).filter(Boolean));
  // legenda de zonas
  const notes = new Map();
  groups.forEach(g => g.rows.forEach(r => {
    if (r.note && r.note.desc && !notes.has(r.note.desc)) {
      let col = r.note.color;
      if (col && !col.startsWith('#')) col = '#' + col;
      if (!col) col = /releg|rebaix|descenso/i.test(r.note.desc) ? '#ef4444' : NOTE_COLORS[notes.size % NOTE_COLORS.length];
      notes.set(r.note.desc, col);
    }
  }));
  let html = '';
  groups.forEach(g => {
    if (g.name) html += `<h4 class="sec2">${esc(g.name)}</h4>`;
    html += `<table class="tbl stand"><thead><tr><th>#</th><th class="l">Time</th>${hdr.map((h, i) => `<th class="${i === 0 && lg.sport !== 'basquete' && lg.sport !== 'nfl' ? 'pts' : ''}">${h}</th>`).join('')}</tr></thead><tbody>` +
      g.rows.map((r, i) => {
        const col = r.note && r.note.desc ? notes.get(r.note.desc) : '';
        return `<tr class="${hl.has(r.id) ? 'hl' : ''}"><td><span class="pos" style="${col ? `border-color:${col}` : ''}">${i + 1}</span></td>
        <td class="l team">${img(r.logo, 'logo')}<span>${esc(r.team)}</span></td>
        ${r.cols.map((v, j) => `<td class="${j === 0 && lg.sport !== 'basquete' && lg.sport !== 'nfl' ? 'pts' : ''}">${esc(v == null ? '' : v)}</td>`).join('')}</tr>`;
      }).join('') + '</tbody></table>';
  });
  if (notes.size) html += '<div class="legend">' + [...notes].map(([d, c]) => `<span><i style="background:${c}"></i>${esc(notePT(d))}</span>`).join('') + '</div>';
  return html;
}

/* ---------- página da liga ---------- */
function leagueTabs(lg) {
  if (lg.unavailable) return [['info', 'Informações']];
  if (lg.sport === 'futebol') return [['tabela', 'Classificação'], ['gols', 'Artilharia'], ['assist', 'Assistências']];
  if (lg.sport === 'tenis') return [['ranking', 'Ranking']];
  if (lg.sport === 'f1') return [['pilotos', 'Pilotos'], ['equipes', 'Construtores'], ['agenda', 'Próximo GP']];
  return [['tabela', 'Classificação']];
}

function openLeague(key) {
  const lg = LEAGUE_BY_KEY[key];
  if (!lg) return;
  state.league = { key, tab: leagueTabs(lg)[0][0], data: {} };
  if (state.stack.includes('league')) state.stack = state.stack.filter(k => k !== 'league');
  push('league');
}

function loadLeagueTab(lg, tab) {
  const L = state.league;
  if (!L || L.data[tab]) return;
  L.data[tab] = { loading: true };
  let p;
  if (tab === 'gols' || tab === 'assist') p = fetchScorers(lg, tab === 'gols' ? 'goals' : 'assists');
  else if (tab === 'ranking') p = fetchTennisRanking(lg);
  else if (tab === 'pilotos') p = fetchF1Standings('drivers');
  else if (tab === 'equipes') p = fetchF1Standings('teams');
  else if (tab === 'agenda') p = Promise.all([fetchF1Next().catch(() => null), fetchF1Last().catch(() => null)]);
  else return;
  p.then(v => { L.data[tab] = { value: v }; }).catch(e => { L.data[tab] = { error: String(e.message || e) }; })
    .then(() => { if (state.league === L) renderLeague(); });
}

function renderLeague() {
  const L = state.league;
  const el = $('#ov-league');
  if (!L) { el.innerHTML = ''; return; }
  const lg = LEAGUE_BY_KEY[L.key];
  const tabs = leagueTabs(lg);
  let body = '';
  const t = L.tab;
  if (t === 'info') body = '<div class="empty">🥅<br>A Liga Nacional de Futsal não possui uma fonte de dados aberta (gratuita) para placares e classificação. A competição fica listada aqui para ser ligada quando houver uma fonte disponível.</div>';
  else if (t === 'tabela') { body = standingsBlock(lg, []); ensureStandings(lg); }
  else {
    if ((lg.apif) && !apiKey()) body = `<div class="empty">Esta competição precisa da chave gratuita da API-Sports.<br><a data-open="settings">Configurar chave</a></div>`;
    else {
      loadLeagueTab(lg, t);
      const d = L.data[t] || { loading: true };
      if (d.loading) body = '<div class="empty"><span class="spin big"></span></div>';
      else if (d.error) body = `<div class="empty small">Não foi possível carregar.<br><small>${esc(d.error)}</small></div>`;
      else body = leagueTabHtml(lg, t, d.value);
    }
  }
  const head = `<div class="lhead">${lg.logo ? img(lg.logo, 'biglogo') : `<span class="bigflag">${lg.flag || sportOf(lg.sport).icon}</span>`}
    <div><small>${esc(groupLabel(lg))}</small><h2>${esc(lg.name)}</h2></div></div>`;
  setOverlay(el, topbar(lg.name) + `<div class="scroll">${head}
    <div class="tabs">${tabs.map(([k, n]) => `<button data-ltab="${k}" class="${t === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="tabbody">${body}</div></div>`);
}

function leagueTabHtml(lg, tab, v) {
  if (tab === 'gols' || tab === 'assist') {
    if (!v || !v.length) return '<div class="empty small">Dados ainda não disponíveis.</div>';
    return `<table class="tbl stand"><thead><tr><th>#</th><th class="l">Jogador</th><th>J</th><th class="pts">${tab === 'gols' ? 'Gols' : 'Assist.'}</th></tr></thead><tbody>` +
      v.map((x, i) => `<tr><td><span class="pos">${i + 1}</span></td><td class="l player"><div><b>${esc(x.name)}</b><small>${img(x.logo, 'mini')} ${esc(x.team)}</small></div></td><td>${esc(x.games)}</td><td class="pts">${esc(x.value)}</td></tr>`).join('') + '</tbody></table>';
  }
  if (tab === 'ranking') {
    return `<table class="tbl stand"><thead><tr><th>#</th><th class="l">Jogador</th><th class="pts">Pontos</th></tr></thead><tbody>` +
      v.map(x => `<tr><td><span class="pos">${esc(x.rank)}</span></td><td class="l team">${img(x.flag, 'flag')}<span>${esc(x.name)}</span></td><td class="pts">${esc(x.points)}</td></tr>`).join('') + '</tbody></table>';
  }
  if (tab === 'pilotos' || tab === 'equipes') {
    if (!v || !v.length) return '<div class="empty small">Dados ainda não disponíveis.</div>';
    return `<table class="tbl stand"><thead><tr><th>#</th><th class="l">${tab === 'pilotos' ? 'Piloto' : 'Equipe'}</th><th>Vit.</th><th class="pts">Pts</th></tr></thead><tbody>` +
      v.map(x => `<tr><td><span class="pos">${esc(x.rank)}</span></td><td class="l player"><div><b>${esc(x.name)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</div></td><td>${esc(x.wins)}</td><td class="pts">${esc(x.points)}</td></tr>`).join('') + '</tbody></table>';
  }
  if (tab === 'agenda') {
    const [next, last] = v || [];
    let html = '';
    if (next) {
      html += `<h4 class="sec2">Próximo: ${esc(next.name)} <small class="muted">(etapa ${esc(next.round)})</small></h4><div class="muted small pad">${esc(next.circuit || '')}</div>
        <table class="tbl"><tbody>${next.sessions.map(s => `<tr><td class="l">${esc(s.name)}</td><td class="r">${dateLabel(s.at)} · ${hhmm(s.at)}</td></tr>`).join('')}</tbody></table>`;
    }
    if (last) {
      html += `<h4 class="sec2">Último resultado: ${esc(last.name)}</h4><table class="tbl"><thead><tr><th>#</th><th class="l">Piloto</th><th class="l">Equipe</th><th>Tempo</th><th>Pts</th></tr></thead><tbody>` +
        last.results.map(r => `<tr><td>${esc(r.pos)}</td><td class="l">${esc(r.name)}</td><td class="l muted">${esc(r.team)}</td><td>${esc(r.info)}</td><td>${esc(r.pts)}</td></tr>`).join('') + '</tbody></table>';
    }
    return html || '<div class="empty small">Calendário indisponível.</div>';
  }
  return '';
}

/* ---------- ajustes ---------- */
function renderSettings() {
  const cur = Store.get('theme', 'laranja');
  const rem = Store.get('apiSportsRemaining', null);
  const key = apiKey();
  $('#ov-settings').innerHTML = topbar('Ajustes') + `<div class="scroll pad">
    <h4 class="sec2">Cores do aplicativo</h4>
    <div class="themes">${THEMES.map(t => `<button class="theme ${t.id === cur ? 'on' : ''}" data-theme="${t.id}" style="background:${t.bg};color:${t.text};border-color:${t.id === cur ? t.accent : t.line}">
      <span class="sw"><i style="background:${t.bg};border:1px solid ${t.line}"></i><i style="background:${t.accent}"></i></span>${esc(t.name)}</button>`).join('')}</div>

    <h4 class="sec2">Chave da API-Sports (opcional, grátis)</h4>
    <p class="muted small">Necessária para: Brasileirão Série C e D, Copa do Nordeste, Copinha, estaduais (exceto Paulista, Carioca, Mineiro e Gaúcho), Piauiense 2ª divisão, Liga Portugal 2 e Superliga Feminina de vôlei.
    Crie uma conta gratuita em <b>dashboard.api-football.com</b>, copie a sua chave ("API Key") e cole abaixo. O plano grátis permite 100 consultas por dia em cada API — o app só consulta enquanto está aberto.</p>
    <input id="keyinput" type="text" autocomplete="off" spellcheck="false" placeholder="Cole sua chave aqui" value="${esc(key)}">
    <div class="btns"><button class="btn" data-savekey="1">Salvar</button>${key ? '<button class="btn ghost" data-clearkey="1">Remover</button>' : ''}</div>
    ${rem ? `<p class="muted small">Consultas restantes hoje (última leitura ${hhmm(new Date(rem.at))}): <b>${esc(rem.n)}</b></p>` : ''}
    <div id="keymsg" class="small"></div>

    <h4 class="sec2">Fontes dos dados</h4>
    <p class="muted small">ESPN (placares, classificações e artilharias da maioria das ligas, NBA, NFL, tênis e F1), Jolpica-F1 (classificação da Fórmula 1) e API-Sports (competições listadas acima). Os jogos ao vivo são atualizados a cada ~25 segundos enquanto o app está aberto.</p>
    <p class="muted small">Reis Placar · versão 1.0</p>
  </div>`;
}

async function saveKey() {
  const v = ($('#keyinput').value || '').trim();
  Store.set('apiSportsKey', v);
  const msg = $('#keymsg');
  if (!v) { msg.textContent = 'Chave removida.'; return; }
  msg.innerHTML = '<span class="spin"></span> testando chave…';
  try {
    const data = await getJSON(APIF + 'status', { key: v });
    const resp = data.response;
    if (data.errors && Object.keys(data.errors).length && !Array.isArray(data.errors)) throw new Error(Object.values(data.errors).join(' '));
    const req = resp && resp.requests;
    msg.innerHTML = '✅ Chave válida' + (req ? ` — usadas hoje: ${req.current} de ${req.limit_day}` : '');
    Object.keys(state.fetched).forEach(k => { if (k === 'apif' || k === 'apiv') delete state.fetched[k]; });
    loadDay(false);
  } catch (e) {
    msg.innerHTML = '⚠️ Não foi possível validar: ' + esc(e.message || e);
  }
}

/* ---------- eventos ---------- */
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-tab],[data-sport],[data-live],[data-match],[data-league],[data-back],[data-mtab],[data-ltab],[data-open],[data-theme],[data-savekey],[data-clearkey],[data-day],[data-goto],[data-hidetip],[data-refresh]');
  if (!t) return;
  const ds = t.dataset;
  if (ds.tab) { state.tab = ds.tab; state.stack = []; state.detail = null; state.league = null; render(); window.scrollTo(0, 0); if (ds.tab === 'hoje') loadDay(false); }
  else if (ds.sport) { state.sport = ds.sport; render(); }
  else if (ds.live) { state.liveOnly = !state.liveOnly; render(); }
  else if (ds.match) openMatch(ds.match);
  else if (ds.league) openLeague(ds.league);
  else if (ds.back) pop();
  else if (ds.mtab) { state.detail.tab = ds.mtab; renderMatch(); }
  else if (ds.ltab) { state.league.tab = ds.ltab; renderLeague(); }
  else if (ds.open === 'settings') push('settings');
  else if (ds.theme) { applyTheme(ds.theme); renderSettings(); }
  else if (ds.savekey) saveKey();
  else if (ds.clearkey) { Store.set('apiSportsKey', ''); renderSettings(); render(); }
  else if (ds.day) changeDay(+ds.day);
  else if (ds.goto) { const [k, v] = ds.goto.split(':'); if (k === 'league') openLeague(v); }
  else if (ds.hidetip) { Store.set('hideKeyTip', true); render(); }
  else if (ds.refresh) loadDay(true);
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'ligas-search') { state.ligasQuery = ev.target.value; renderLigas(); }
});

function changeDay(delta) {
  if (delta === 0) state.day = new Date();
  else state.day = addDays(state.day, delta);
  state.bySource = {}; state.fetched = {}; state.errors = {};
  render();
  loadDay(true);
}

/* puxar para atualizar */
(function pullToRefresh() {
  let y0 = null, dy = 0;
  const ind = () => $('#pull');
  document.addEventListener('touchstart', e => {
    if (state.tab !== 'hoje' || state.stack.length || window.scrollY > 0) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0) { ind().style.height = Math.min(dy / 2, 60) + 'px'; ind().classList.toggle('ready', dy > 120); }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (y0 == null) return;
    if (dy > 120) loadDay(true);
    ind().style.height = '0px'; ind().classList.remove('ready');
    y0 = null;
  });
})();

/* ---------- ciclo de atualização ---------- */
function tick() {
  if (state.paused || document.hidden) return;
  if (!sameDay(state.day, new Date()) && state._wasToday) { /* virou o dia: mantém data escolhida */ }
  loadDay(false);
  const d = state.detail;
  if (d && !d.loading) {
    const m = findMatch(d.id);
    if (m && m.state === 'in' && Date.now() - d.at > 30e3) loadMatchExtra(false);
  }
  if (state.stack.includes('match') || state.stack.includes('league')) {
    // a classificação do jogo aberto é renovada a cada 3 min
    const lgKey = d ? (d.snapshot && d.snapshot.leagueKey) : (state.league && state.league.key);
    const c = lgKey && state.standCache[lgKey];
    if (c && !c.loading && Date.now() - c.at > 3 * 60e3) { ensureStandings(LEAGUE_BY_KEY[lgKey]); }
  }
}
window.onAppResume = function () { state.paused = false; tick(); };
window.onAppPause = function () { state.paused = true; };
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

/* ---------- início ---------- */
applyTheme(Store.get('theme', 'laranja'));
render();
loadDay(true);
setInterval(tick, 10e3);
setInterval(() => { if (!state.loading) renderStatusBar(); }, 1000);
