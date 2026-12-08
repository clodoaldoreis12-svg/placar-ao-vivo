/* ===========================================================
   Dados: busca nas APIs e normalização para um formato único
   =========================================================== */

const Store = {
  get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } },
};

function apiKey() { return (Store.get('apiSportsKey', '') || '').trim(); }

async function getJSON(url, opts) {
  opts = opts || {};
  let p = '/proxy?u=' + encodeURIComponent(url);
  if (opts.key) p += '&k=' + encodeURIComponent(opts.key);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || 25000);
  try {
    const r = await fetch(p, { cache: 'no-store', signal: ctrl.signal });
    const rem = r.headers.get('X-Requests-Remaining');
    if (rem != null) Store.set('apiSportsRemaining', { n: rem, at: Date.now() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

/* Executa promessas com limite de concorrência */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx], idx); } catch (e) { out[idx] = { error: e }; }
    }
  });
  await Promise.all(workers);
  return out;
}

/* ---------- datas ---------- */
const pad = n => String(n).padStart(2, '0');
function ymd(d) { return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); }
function isoDay(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo'; } catch (e) { return 'America/Sao_Paulo'; } }

/* ---------- ESPN: normalização ---------- */
function scoreVal(s) {
  if (s == null) return null;
  if (typeof s === 'object') return s.displayValue != null ? s.displayValue : (s.value != null ? String(s.value) : null);
  return String(s);
}

function espnTeam(c) {
  c = c || {};
  const t = c.team || c.athlete || {};
  return {
    id: String(t.id != null ? t.id : (c.id != null ? c.id : '')),
    name: t.shortDisplayName || t.displayName || t.name || '—',
    full: t.displayName || t.name || '',
    abbr: t.abbreviation || '',
    logo: t.logo || (t.logos && t.logos[0] && t.logos[0].href) || (t.flag && t.flag.href) || '',
    score: scoreVal(c.score),
    winner: !!c.winner,
    lines: (c.linescores || []).map(l => (l.displayValue != null ? l.displayValue : l.value)),
    shootout: c.shootoutScore != null ? c.shootoutScore : null,
    record: (c.records && c.records[0] && c.records[0].summary) || '',
  };
}

function espnStatus(st, sport) {
  st = st || {};
  const t = st.type || {};
  const name = t.name || '';
  let state = t.state || 'pre';
  let text = '';
  if (/POSTPONED/.test(name)) { state = 'off'; text = 'Adiado'; }
  else if (/CANCELED|CANCELLED/.test(name)) { state = 'off'; text = 'Cancelado'; }
  else if (/SUSPENDED|DELAYED/.test(name)) { state = 'off'; text = 'Suspenso'; }
  else if (/ABANDONED/.test(name)) { state = 'off'; text = 'Abandonado'; }
  else if (state === 'in') {
    if (/HALFTIME/.test(name)) text = 'Intervalo';
    else if (/END_PERIOD/.test(name)) text = 'Fim ' + (st.period || '') + 'º';
    else if (/SHOOTOUT/.test(name)) text = 'Pênaltis';
    else if (sport === 'futebol') text = st.displayClock || 'Ao vivo';
    else if (sport === 'basquete' || sport === 'nfl') text = (st.period ? st.period + 'º Q ' : '') + (st.displayClock || '');
    else text = 'Ao vivo';
  } else if (state === 'post') {
    if (/PEN/.test(name)) text = 'Pên.';
    else if (/AET|EXTRA|OVERTIME/.test(name) || /OT/.test(t.shortDetail || '')) text = 'Prorr.';
    else text = 'Fim';
  }
  return { state, text, detail: t.shortDetail || t.detail || '', period: st.period || 0, clock: st.displayClock || '' };
}

function soccerIncidents(details) {
  return (details || []).map(d => {
    const a = (d.athletesInvolved && d.athletesInvolved[0]) || {};
    let kind = 'other';
    if (d.redCard) kind = 'red';
    else if (d.yellowCard) kind = 'yellow';
    else if (d.scoringPlay) kind = 'goal';
    return {
      min: (d.clock && d.clock.displayValue) || '',
      teamId: String((d.team && d.team.id) || ''),
      kind,
      own: !!d.ownGoal,
      pen: !!d.penaltyKick,
      shootout: !!d.shootout,
      player: a.displayName || a.shortName || '',
      text: (d.type && d.type.text) || '',
    };
  }).filter(i => i.kind !== 'other' && !i.shootout);
}

function normEspnTeamEvent(ev, lg) {
  const comp = (ev.competitions && ev.competitions[0]) || {};
  const cs = comp.competitors || [];
  const hc = cs.find(c => c.homeAway === 'home') || cs[0];
  const ac = cs.find(c => c.homeAway === 'away') || cs[1];
  const st = espnStatus(ev.status || comp.status, lg.sport);
  const m = {
    id: 'espn:' + lg.key + ':' + ev.id,
    rawId: String(ev.id),
    src: 'espn',
    kind: 'team',
    sport: lg.sport,
    leagueKey: lg.key,
    groupKey: lg.key,
    groupName: lg.name,
    start: new Date(ev.date),
    home: espnTeam(hc),
    away: espnTeam(ac),
    venue: (comp.venue && comp.venue.fullName) || '',
    note: (comp.notes && comp.notes[0] && comp.notes[0].headline) || (comp.altGameNote || ev.altGameNote || ''),
    round: (ev.week && ev.week.number) ? 'Semana ' + ev.week.number : '',
  };
  Object.assign(m, st);
  if (lg.sport === 'futebol') {
    m.incidents = soccerIncidents(comp.details);
    m.home.red = m.incidents.filter(i => i.kind === 'red' && i.teamId === m.home.id).length;
    m.away.red = m.incidents.filter(i => i.kind === 'red' && i.teamId === m.away.id).length;
  }
  return m;
}

const SLAM_RE = /(australian open|roland garros|french open|wimbledon|us open)/i;
function translateGrouping(s) {
  return String(s || '')
    .replace("Men's Singles", 'Simples Masculino').replace("Women's Singles", 'Simples Feminino')
    .replace("Men's Doubles", 'Duplas Masculinas').replace("Women's Doubles", 'Duplas Femininas')
    .replace('Mixed Doubles', 'Duplas Mistas');
}
function translateSlam(s) {
  return String(s || '').replace('French Open', 'Roland Garros').replace('Australian Open', 'Australian Open');
}

function normEspnTennis(ev, lg) {
  const out = [];
  if (!(ev.major || SLAM_RE.test(ev.name || ''))) return out;
  (ev.groupings || []).forEach(g => {
    const gname = (g.grouping && g.grouping.displayName) || '';
    if (!/singles/i.test(gname)) return; // apenas simples
    (g.competitions || []).forEach(c => {
      const cs = (c.competitors || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
      const st = espnStatus(c.status, 'tenis');
      const mk = (x) => {
        const t = espnTeam(x);
        const lines = (x && x.linescores) || [];
        t.sets = lines.filter(l => l.winner).length;
        t.lines = lines.map(l => l.value);
        t.tiebreaks = lines.map(l => (l.tiebreak != null ? l.tiebreak : null));
        return t;
      };
      const home = mk(cs[0]), away = mk(cs[1]);
      home.score = st.state === 'pre' ? null : String(home.sets);
      away.score = st.state === 'pre' ? null : String(away.sets);
      const m = {
        id: 'espn:' + lg.key + ':' + c.id, rawId: String(c.id), src: 'espn', kind: 'tennis', sport: 'tenis',
        leagueKey: lg.key, groupKey: lg.key + '|' + ev.id + '|' + ((g.grouping && g.grouping.id) || gname),
        groupName: translateSlam(ev.name) + ' · ' + translateGrouping(gname),
        start: new Date(c.date || c.startDate || ev.date),
        home, away,
        venue: (c.venue && (c.venue.court || c.venue.fullName)) || '',
        round: (c.round && c.round.displayName) || '',
        note: (c.notes && c.notes[0] && c.notes[0].text) || '',
      };
      Object.assign(m, st);
      if (st.state === 'in') m.text = 'Ao vivo';
      out.push(m);
    });
  });
  return out;
}

const SESSION_NAMES = { FP1: 'Treino Livre 1', FP2: 'Treino Livre 2', FP3: 'Treino Livre 3', Qual: 'Classificação', SS: 'Sprint Shootout', SQ: 'Classif. Sprint', Sprint: 'Sprint', Race: 'Corrida' };
function normEspnRace(ev, lg) {
  const out = [];
  (ev.competitions || []).forEach((c, idx) => {
    const ab = (c.type && (c.type.abbreviation || c.type.text)) || '';
    const st = espnStatus(c.status || ev.status, 'f1');
    const drivers = (c.competitors || []).slice().sort((a, b) => (a.order || 99) - (b.order || 99)).map(x => ({
      pos: x.order,
      name: (x.athlete && (x.athlete.displayName || x.athlete.shortName)) || '—',
      flag: (x.athlete && x.athlete.flag && x.athlete.flag.href) || '',
      team: (x.team && x.team.displayName) || (x.vehicle && x.vehicle.manufacturer) || '',
      info: (x.statistics && x.statistics.find && (x.statistics.find(s => s.name === 'totalTime' || s.name === 'behindTime') || {}).displayValue) || '',
    }));
    const m = {
      id: 'espn:' + lg.key + ':' + ev.id + ':' + (c.id || idx), rawId: String(c.id || idx), src: 'espn', kind: 'race', sport: 'f1',
      leagueKey: lg.key, groupKey: lg.key + '|' + ev.id, groupName: 'F1 · ' + (ev.name || ev.shortName || 'Grande Prêmio'),
      start: new Date(c.date || ev.date),
      session: SESSION_NAMES[ab] || ab || 'Sessão',
      drivers,
      venue: (ev.circuit && ev.circuit.fullName) || (c.venue && c.venue.fullName) || '',
    };
    Object.assign(m, st);
    if (st.state === 'in') m.text = 'Ao vivo';
    out.push(m);
  });
  return out;
}

async function fetchEspnScoreboard(lg, path, day) {
  const range = ymd(addDays(day, -1)) + '-' + ymd(addDays(day, 1));
  const url = ESPN_SITE + path + '/scoreboard?dates=' + range + (lg.sport === 'futebol' ? '&limit=300' : '');
  const data = await getJSON(url);
  let ms = [];
  (data.events || []).forEach(ev => {
    if (lg.tennis) ms = ms.concat(normEspnTennis(ev, lg));
    else if (lg.race) ms = ms.concat(normEspnRace(ev, lg));
    else ms.push(normEspnTeamEvent(ev, lg));
  });
  const leagueInfo = data.leagues && data.leagues[0];
  if (leagueInfo && leagueInfo.logos && leagueInfo.logos[0]) {
    lg.logo = leagueInfo.logos[0].href;
    Store.set('logo:' + lg.key, lg.logo);
  }
  return ms.filter(m => !isNaN(m.start) && sameDay(m.start, day));
}

/* ---------- API-Sports (futebol e vôlei) ---------- */
const APIF_LIVE = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE'];
const APIF_POST = ['FT', 'AET', 'PEN'];
const APIF_OFF = ['PST', 'CANC', 'ABD', 'AWD', 'WO'];

function matchApiLeague(field, country, name) {
  return LEAGUES.find(l => l[field] && l[field].country === country && l[field].test(name));
}

function normApifFixture(f) {
  const lg = matchApiLeague('apif', f.league && f.league.country, f.league && f.league.name);
  if (!lg) return null;
  const s = (f.fixture && f.fixture.status) || {};
  let state = 'pre', text = '';
  if (APIF_LIVE.includes(s.short)) {
    state = 'in';
    text = s.short === 'HT' ? 'Intervalo' : s.short === 'P' ? 'Pênaltis' : s.short === 'BT' ? 'Intervalo' : (s.elapsed != null ? s.elapsed + (s.extra ? '+' + s.extra : '') + "'" : 'Ao vivo');
  } else if (APIF_POST.includes(s.short)) { state = 'post'; text = s.short === 'PEN' ? 'Pên.' : s.short === 'AET' ? 'Prorr.' : 'Fim'; }
  else if (APIF_OFF.includes(s.short)) { state = 'off'; text = s.short === 'PST' ? 'Adiado' : s.short === 'CANC' ? 'Cancelado' : 'Abandonado'; }
  const t = (x, g) => ({ id: String(x.id), name: x.name, full: x.name, logo: x.logo, score: g == null ? null : String(g), winner: !!x.winner, lines: [] });
  if (f.league && f.league.logo && !lg.logo) lg.logo = f.league.logo;
  return {
    id: 'apif:' + f.fixture.id, rawId: String(f.fixture.id), src: 'apif', kind: 'team', sport: 'futebol',
    leagueKey: lg.key, groupKey: lg.key, groupName: lg.name,
    apiLeagueId: f.league.id, apiSeason: f.league.season,
    start: new Date(f.fixture.date),
    home: t(f.teams.home, f.goals && f.goals.home), away: t(f.teams.away, f.goals && f.goals.away),
    venue: (f.fixture.venue && f.fixture.venue.name) || '',
    round: (f.league && f.league.round) || '',
    state, text, detail: s.long || '',
    penalties: f.score && f.score.penalty && f.score.penalty.home != null ? f.score.penalty : null,
  };
}

async function fetchApifDay(day) {
  const key = apiKey();
  if (!key) return [];
  const data = await getJSON(APIF + 'fixtures?date=' + isoDay(day) + '&timezone=' + encodeURIComponent(tz()), { key });
  checkApiErrors(data);
  return (data.response || []).map(normApifFixture).filter(Boolean);
}

const APIV_LIVE = ['S1', 'S2', 'S3', 'S4', 'S5', 'LIVE', 'INT'];
const APIV_POST = ['FT', 'AW', 'AET'];
function normApivGame(g) {
  const lg = matchApiLeague('apiv', g.country && g.country.name, g.league && g.league.name);
  if (!lg) return null;
  const s = g.status || {};
  let state = 'pre', text = '';
  if (APIV_LIVE.includes(s.short)) { state = 'in'; text = /^S\d$/.test(s.short) ? s.short.slice(1) + 'º set' : 'Ao vivo'; }
  else if (APIV_POST.includes(s.short)) { state = 'post'; text = 'Fim'; }
  else if (['POST', 'CANC', 'ABD', 'PST'].includes(s.short)) { state = 'off'; text = s.short === 'CANC' ? 'Cancelado' : 'Adiado'; }
  const p = g.periods || {};
  const sets = ['first', 'second', 'third', 'fourth', 'fifth'].map(k => p[k]).filter(x => x && (x.home != null || x.away != null));
  const t = (x, sc, side) => ({ id: String(x.id), name: x.name, full: x.name, logo: x.logo, score: sc == null ? null : String(sc), winner: false, lines: sets.map(z => z[side]) });
  const m = {
    id: 'apiv:' + g.id, rawId: String(g.id), src: 'apiv', kind: 'team', sport: 'volei',
    leagueKey: lg.key, groupKey: lg.key, groupName: lg.name,
    apiLeagueId: g.league.id, apiSeason: g.league.season,
    start: new Date(g.date),
    home: t(g.teams.home, g.scores && g.scores.home, 'home'), away: t(g.teams.away, g.scores && g.scores.away, 'away'),
    venue: '', round: g.week || '', state, text, detail: s.long || '',
  };
  if (state === 'post' && m.home.score != null) {
    m.home.winner = Number(m.home.score) > Number(m.away.score);
    m.away.winner = Number(m.away.score) > Number(m.home.score);
  }
  if (g.league && g.league.logo && !lg.logo) lg.logo = g.league.logo;
  return m;
}

async function fetchApivDay(day) {
  const key = apiKey();
  if (!key) return [];
  const data = await getJSON(APIV + 'games?date=' + isoDay(day) + '&timezone=' + encodeURIComponent(tz()), { key });
  checkApiErrors(data);
  return (data.response || []).map(normApivGame).filter(Boolean);
}

function checkApiErrors(data) {
  const e = data && data.errors;
  if (e && !Array.isArray(e) && Object.keys(e).length) {
    throw new Error('API-Sports: ' + Object.values(e).join(' '));
  }
  if (Array.isArray(e) && e.length) throw new Error('API-Sports: ' + e.join(' '));
}

/* ---------- Detalhes do jogo ---------- */
async function fetchEspnSummary(m) {
  const lg = LEAGUE_BY_KEY[m.leagueKey];
  return getJSON(ESPN_SITE + lg.espn + '/summary?event=' + m.rawId);
}

async function fetchApifEvents(m) {
  const data = await getJSON(APIF + 'fixtures/events?fixture=' + m.rawId, { key: apiKey() });
  checkApiErrors(data);
  return (data.response || []).map(e => {
    let kind = 'other';
    if (e.type === 'Goal' && e.detail !== 'Missed Penalty') kind = 'goal';
    else if (e.type === 'Card') kind = /red|second yellow/i.test(e.detail || '') ? 'red' : 'yellow';
    const t = e.time || {};
    return {
      min: (t.elapsed != null ? t.elapsed : '') + (t.extra ? '+' + t.extra : '') + "'",
      teamId: String((e.team && e.team.id) || ''),
      kind, own: e.detail === 'Own Goal', pen: e.detail === 'Penalty',
      player: (e.player && e.player.name) || '', text: e.detail || '',
    };
  }).filter(i => i.kind !== 'other');
}

/* ---------- Classificação ---------- */
const statOf = (stats, names) => {
  for (const n of names) {
    const s = (stats || []).find(x => x.name === n || x.type === n || x.abbreviation === n);
    if (s) return s.displayValue != null ? s.displayValue : s.value;
  }
  return '';
};

function collectEspnGroups(node, out, parentName) {
  if (!node) return out;
  if (node.standings && node.standings.entries && node.standings.entries.length) {
    out.push({ name: node.name || node.abbreviation || parentName || '', entries: node.standings.entries });
  }
  (node.children || []).forEach(ch => collectEspnGroups(ch, out, node.name));
  return out;
}

async function fetchStandings(lg) {
  if (lg.espn && !lg.race && !lg.tennis) {
    const data = await getJSON(ESPN_STD + lg.espn + '/standings');
    const groups = collectEspnGroups(data, []);
    return groups.map(g => ({
      name: groups.length > 1 ? translateGroupName(g.name) : '',
      rows: g.entries.map(e => espnStandingRow(e, lg.sport)).sort((a, b) => a.rank - b.rank),
    }));
  }
  if (lg.apif) return apifStandings(lg);
  if (lg.apiv) return apivStandings(lg);
  return [];
}

function translateGroupName(n) {
  return String(n || '')
    .replace(/^Group /i, 'Grupo ').replace('Eastern Conference', 'Conferência Leste').replace('Western Conference', 'Conferência Oeste')
    .replace('American Football Conference', 'AFC').replace('National Football Conference', 'NFC')
    .replace(/League Phase/i, 'Fase de liga');
}

function espnStandingRow(e, sport) {
  const t = e.team || {};
  const st = e.stats || [];
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const row = {
    id: String(t.id || ''),
    team: t.shortDisplayName || t.displayName || t.name || '—',
    logo: (t.logos && t.logos[0] && t.logos[0].href) || t.logo || '',
    note: e.note ? { color: e.note.color, desc: e.note.description } : null,
  };
  if (sport === 'futebol') {
    Object.assign(row, {
      rank: num(statOf(st, ['rank'])) || 999,
      cols: [statOf(st, ['points']), statOf(st, ['gamesPlayed']), statOf(st, ['wins']), statOf(st, ['ties']), statOf(st, ['losses']),
        statOf(st, ['pointsFor']) + ':' + statOf(st, ['pointsAgainst']), statOf(st, ['pointDifferential'])],
    });
  } else if (sport === 'basquete') {
    Object.assign(row, {
      rank: num(statOf(st, ['playoffSeed'])) || (100 - num(statOf(st, ['winPercent'])) * 100),
      cols: [statOf(st, ['wins']), statOf(st, ['losses']), statOf(st, ['winPercent']), statOf(st, ['gamesBehind']), statOf(st, ['streak'])],
    });
  } else {
    Object.assign(row, {
      rank: num(statOf(st, ['playoffSeed'])) || (100 - num(statOf(st, ['winPercent'])) * 100),
      cols: [statOf(st, ['wins']), statOf(st, ['losses']), statOf(st, ['ties']), statOf(st, ['winPercent']), statOf(st, ['streak'])],
    });
  }
  return row;
}

const STANDING_HEADERS = {
  futebol: ['P', 'J', 'V', 'E', 'D', 'Gols', 'SG'],
  basquete: ['V', 'D', '%', 'GB', 'Seq'],
  nfl: ['V', 'D', 'E', '%', 'Seq'],
  volei: ['P', 'J', 'V', 'D', 'Sets'],
};

/* Descobre id e temporada da liga na API-Sports (cache de 7 dias) */
async function resolveApiLeague(lg, field) {
  const base = field === 'apiv' ? APIV : APIF;
  const cacheKey = 'apiLeagues:' + field + ':' + lg[field].country;
  let cached = Store.get(cacheKey, null);
  if (!cached || Date.now() - cached.at > 7 * 864e5) {
    const data = await getJSON(base + 'leagues?country=' + encodeURIComponent(lg[field].country), { key: apiKey() });
    checkApiErrors(data);
    const list = (data.response || []).map(x => {
      const l = x.league || x;
      const seasons = x.seasons || l.seasons || [];
      const cur = seasons.find(s => s.current) || seasons[seasons.length - 1] || {};
      return { id: l.id, name: l.name, season: cur.year != null ? cur.year : cur.season, logo: l.logo };
    });
    cached = { at: Date.now(), list };
    Store.set(cacheKey, cached);
  }
  return cached.list.find(x => lg[field].test(x.name)) || null;
}

async function apifStandings(lg) {
  const info = await resolveApiLeague(lg, 'apif');
  if (!info) throw new Error('Competição não encontrada na API-Sports.');
  const data = await getJSON(APIF + 'standings?league=' + info.id + '&season=' + info.season, { key: apiKey() });
  checkApiErrors(data);
  const groups = (data.response && data.response[0] && data.response[0].league && data.response[0].league.standings) || [];
  return groups.map(g => ({
    name: groups.length > 1 ? ((g[0] && g[0].group) || '') : '',
    rows: g.map(r => ({
      id: String(r.team.id), team: r.team.name, logo: r.team.logo, rank: r.rank,
      note: r.description ? { color: '', desc: r.description } : null,
      cols: [r.points, r.all.played, r.all.win, r.all.draw, r.all.lose, r.all.goals.for + ':' + r.all.goals.against, r.goalsDiff],
    })),
  }));
}

async function apivStandings(lg) {
  const info = await resolveApiLeague(lg, 'apiv');
  if (!info) throw new Error('Competição não encontrada na API-Sports.');
  const data = await getJSON(APIV + 'standings?league=' + info.id + '&season=' + info.season, { key: apiKey() });
  checkApiErrors(data);
  const groups = data.response || [];
  return groups.map(g => {
    const arr = Array.isArray(g) ? g : [g];
    return {
      name: groups.length > 1 ? ((arr[0] && arr[0].group && arr[0].group.name) || '') : '',
      rows: arr.map(r => {
        const gm = r.games || {};
        const w = (gm.win && gm.win.total) != null ? gm.win.total : '';
        const l = (gm.lose && gm.lose.total) != null ? gm.lose.total : '';
        const gf = r.goals ? (r.goals.for + ':' + r.goals.against) : '';
        return { id: String(r.team.id), team: r.team.name, logo: r.team.logo, rank: r.position, note: r.description ? { color: '', desc: r.description } : null, cols: [r.points, gm.played, w, l, gf] };
      }).sort((a, b) => a.rank - b.rank),
    };
  });
}

/* ---------- Artilharia ---------- */
async function fetchScorers(lg, type) {
  type = type || 'goals';
  if (lg.espn) {
    const data = await getJSON(ESPN_SITE + lg.espn + '/statistics');
    const cat = (data.stats || []).find(s => s.name === (type === 'goals' ? 'goalsLeaders' : 'assistsLeaders'));
    return ((cat && cat.leaders) || []).map(x => {
      const a = x.athlete || {};
      const tm = a.team || x.team || {};
      const jm = /Matches:\s*(\d+)/i.exec(x.displayValue || '');
      return {
        name: a.displayName || a.shortName || '—',
        team: tm.displayName || tm.name || '',
        logo: (tm.logos && tm.logos[0] && tm.logos[0].href) || tm.logo || '',
        photo: (a.headshot && a.headshot.href) || '',
        value: x.value != null ? Math.round(x.value) : '',
        games: jm ? jm[1] : '',
      };
    });
  }
  if (lg.apif) {
    const info = await resolveApiLeague(lg, 'apif');
    if (!info) throw new Error('Competição não encontrada na API-Sports.');
    const ep = type === 'goals' ? 'players/topscorers' : 'players/topassists';
    const data = await getJSON(APIF + ep + '?league=' + info.id + '&season=' + info.season, { key: apiKey() });
    checkApiErrors(data);
    return (data.response || []).map(x => {
      const s = (x.statistics && x.statistics[0]) || {};
      return {
        name: x.player.name, team: (s.team && s.team.name) || '', logo: (s.team && s.team.logo) || '', photo: x.player.photo || '',
        value: type === 'goals' ? (s.goals && s.goals.total) : (s.goals && s.goals.assists),
        games: (s.games && s.games.appearences) || '',
      };
    });
  }
  return [];
}

/* ---------- Fórmula 1 ---------- */
async function fetchF1Standings(kind) {
  try {
    const path = kind === 'drivers' ? 'current/driverStandings.json' : 'current/constructorStandings.json';
    const data = await getJSON(JOLPICA + path);
    const list = data.MRData.StandingsTable.StandingsLists[0] || {};
    if (kind === 'drivers') {
      return (list.DriverStandings || []).map(d => ({
        rank: +d.position, name: d.Driver.givenName + ' ' + d.Driver.familyName,
        sub: ((d.Constructors || [])[0] || {}).name || '', points: d.points, wins: d.wins,
      }));
    }
    return (list.ConstructorStandings || []).map(c => ({ rank: +c.position, name: c.Constructor.name, sub: c.Constructor.nationality || '', points: c.points, wins: c.wins }));
  } catch (e) {
    // alternativa: ESPN
    const data = await getJSON(ESPN_STD + 'racing/f1/standings');
    const groups = collectEspnGroups(data, []);
    const g = groups[kind === 'drivers' ? 0 : 1] || groups[0];
    if (!g) throw e;
    return g.entries.map(en => {
      const who = en.athlete || en.team || en.manufacturer || {};
      return {
        rank: +statOf(en.stats, ['rank']) || 0, name: who.displayName || who.name || '—', sub: '',
        points: statOf(en.stats, ['championshipPts', 'points']), wins: statOf(en.stats, ['wins']),
      };
    }).sort((a, b) => a.rank - b.rank);
  }
}

async function fetchF1Last() {
  const data = await getJSON(JOLPICA + 'current/last/results.json');
  const race = data.MRData.RaceTable.Races[0];
  if (!race) return null;
  return {
    name: race.raceName, date: race.date, circuit: race.Circuit && race.Circuit.circuitName,
    results: race.Results.map(r => ({ pos: r.position, name: r.Driver.givenName + ' ' + r.Driver.familyName, team: r.Constructor.name, info: (r.Time && r.Time.time) || r.status, pts: r.points })),
  };
}

async function fetchF1Next() {
  const data = await getJSON(JOLPICA + 'current.json');
  const races = data.MRData.RaceTable.Races || [];
  const now = new Date();
  const next = races.find(r => new Date(r.date + 'T' + (r.time || '23:59:00Z')) >= addDays(now, -0.2));
  if (!next) return null;
  const sess = [['FirstPractice', 'Treino Livre 1'], ['SecondPractice', 'Treino Livre 2'], ['ThirdPractice', 'Treino Livre 3'], ['SprintQualifying', 'Classif. Sprint'], ['Sprint', 'Sprint'], ['Qualifying', 'Classificação']]
    .filter(([k]) => next[k]).map(([k, n]) => ({ name: n, at: new Date(next[k].date + 'T' + (next[k].time || '00:00:00Z')) }));
  sess.push({ name: 'Corrida', at: new Date(next.date + 'T' + (next.time || '00:00:00Z')) });
  return { name: next.raceName, round: next.round, circuit: next.Circuit && next.Circuit.circuitName, sessions: sess };
}

/* ---------- Tênis: ranking ---------- */
async function fetchTennisRanking(lg) {
  const data = await getJSON(ESPN_SITE + lg.espn + '/rankings');
  const r = (data.rankings && data.rankings[0] && data.rankings[0].ranks) || [];
  return r.slice(0, 100).map(x => ({
    rank: x.current, name: (x.athlete && x.athlete.displayName) || '—', flag: (x.athlete && x.athlete.flag) || '',
    country: (x.athlete && x.athlete.flagAltText) || '', points: x.points != null ? Math.round(x.points) : '', trend: x.trend || '',
  }));
}
