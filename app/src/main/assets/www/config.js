/* ===========================================================
   Configuração: esportes, competições e temas de cores
   =========================================================== */

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports/';
const ESPN_STD = 'https://site.api.espn.com/apis/v2/sports/';
const APIF = 'https://v3.football.api-sports.io/';
const APIV = 'https://v1.volleyball.api-sports.io/';
const JOLPICA = 'https://api.jolpi.ca/ergast/f1/';

const SPORTS = [
  { id: 'futebol', name: 'Futebol', icon: '⚽' },
  { id: 'basquete', name: 'Basquete', icon: '🏀' },
  { id: 'volei', name: 'Vôlei', icon: '🏐' },
  { id: 'tenis', name: 'Tênis', icon: '🎾' },
  { id: 'futsal', name: 'Futsal', icon: '🥅' },
  { id: 'nfl', name: 'Fut. Americano', icon: '🏈' },
  { id: 'f1', name: 'Fórmula 1', icon: '🏎️' },
];

/* Normaliza nomes: sem acento, minúsculo, sem hífen */
function norm(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[-–_/.]/g, ' ').replace(/\s+/g, ' ').trim();
}
function compact(s) { return norm(s).replace(/\s/g, ''); }

/* Primeira divisão de um estadual (exclui feminino, sub-20, 2ª divisão, copas) */
function isTopDivision(n) {
  return !/(women|feminin|\bu ?\d\d\b|\bsub ?\d\d\b|\b2\b|\b3\b|segunda|serie b|\ba2\b|\ba3\b|\bb\b|youth|junior|juniores|copa|taca|torneio|super|recopa|amador)/.test(n);
}
function stateTest(prefixes) {
  return (name) => {
    const c = compact(name), n = norm(name);
    return prefixes.some(p => c.startsWith(p)) && isTopDivision(n);
  };
}

const L = (key, sport, group, name, extra) => Object.assign({ key, sport, group, name }, extra || {});
const espnSoccer = (code, group, name, extra) =>
  L(code, 'futebol', group, name, Object.assign({ espn: 'soccer/' + code, scorers: true }, extra || {}));

/* Estaduais que a ESPN não tem: vêm da API-Sports (chave gratuita) */
const STATES_APIF = [
  ['AC', 'Acreano', ['acreano']],
  ['AL', 'Alagoano', ['alagoano']],
  ['AP', 'Amapaense', ['amapaense']],
  ['AM', 'Amazonense', ['amazonense']],
  ['BA', 'Baiano', ['baiano']],
  ['DF', 'Brasiliense (Candangão)', ['brasiliense', 'candango']],
  ['ES', 'Capixaba', ['capixaba']],
  ['SC', 'Catarinense', ['catarinense']],
  ['CE', 'Cearense', ['cearense']],
  ['GO', 'Goiano', ['goiano']],
  ['MA', 'Maranhense', ['maranhense']],
  ['MT', 'Mato-Grossense', ['matogrossense']],
  ['MS', 'Sul-Mato-Grossense', ['sulmatogrossense']],
  ['PA', 'Paraense', ['paraense']],
  ['PB', 'Paraibano', ['paraibano']],
  ['PR', 'Paranaense', ['paranaense']],
  ['PE', 'Pernambucano', ['pernambucano']],
  ['PI', 'Piauiense', ['piauiense']],
  ['RN', 'Potiguar', ['potiguar', 'norteriograndense']],
  ['RO', 'Rondoniense', ['rondoniense']],
  ['RR', 'Roraimense', ['roraimense']],
  ['SE', 'Sergipano', ['sergipano']],
  ['TO', 'Tocantinense', ['tocantinense']],
];

const LEAGUES = [
  /* ---------- Brasil ---------- */
  espnSoccer('bra.1', 'Brasil', 'Brasileirão Série A', { flag: '🇧🇷' }),
  espnSoccer('bra.2', 'Brasil', 'Brasileirão Série B', { flag: '🇧🇷' }),
  L('apif-bra-c', 'futebol', 'Brasil', 'Brasileirão Série C', { flag: '🇧🇷', scorers: true, apif: { country: 'Brazil', test: n => norm(n) === 'serie c' } }),
  L('apif-bra-d', 'futebol', 'Brasil', 'Brasileirão Série D', { flag: '🇧🇷', scorers: true, apif: { country: 'Brazil', test: n => norm(n) === 'serie d' } }),
  espnSoccer('bra.copa_do_brazil', 'Brasil', 'Copa do Brasil', { flag: '🇧🇷', cup: true }),
  L('apif-nordeste', 'futebol', 'Brasil', 'Copa do Nordeste', { flag: '🇧🇷', scorers: true, apif: { country: 'Brazil', test: n => norm(n).includes('copa do nordeste') } }),
  L('apif-copinha', 'futebol', 'Brasil', 'Copinha (Copa SP de Futebol Jr.)', { flag: '🇧🇷', scorers: true, apif: { country: 'Brazil', test: n => { const x = norm(n); return x.includes('copinha') || (x.includes('sao paulo') && /junior|juniores/.test(x)); } } }),

  /* ---------- Estaduais ---------- */
  espnSoccer('bra.camp.paulista', 'Estaduais', 'Paulistão (SP)', { flag: '🇧🇷' }),
  espnSoccer('bra.camp.carioca', 'Estaduais', 'Carioca (RJ)', { flag: '🇧🇷' }),
  espnSoccer('bra.camp.mineiro', 'Estaduais', 'Mineiro (MG)', { flag: '🇧🇷' }),
  espnSoccer('bra.camp.gaucho', 'Estaduais', 'Gaúcho (RS)', { flag: '🇧🇷' }),
  ...STATES_APIF.map(([uf, nome, prefixes]) =>
    L('apif-est-' + uf.toLowerCase(), 'futebol', 'Estaduais', nome + ' (' + uf + ')', {
      flag: '🇧🇷', scorers: true, apif: { country: 'Brazil', test: stateTest(prefixes) }
    })),
  L('apif-pi-2', 'futebol', 'Estaduais', 'Piauiense 2ª Divisão (PI)', {
    flag: '🇧🇷', scorers: true, apif: { country: 'Brazil', test: n => compact(n).startsWith('piauiense') && /(\b2\b|segunda|serie b|\bb\b)/.test(norm(n)) && !/(women|feminin|sub|u ?\d\d)/.test(norm(n)) }
  }),

  /* ---------- América do Sul ---------- */
  espnSoccer('conmebol.libertadores', 'América do Sul', 'Copa Libertadores', { flag: '🌎' }),
  espnSoccer('conmebol.sudamericana', 'América do Sul', 'Copa Sul-Americana', { flag: '🌎' }),
  espnSoccer('conmebol.recopa', 'América do Sul', 'Recopa Sul-Americana', { flag: '🌎', cup: true }),
  espnSoccer('conmebol.america', 'América do Sul', 'Copa América', { flag: '🌎' }),
  espnSoccer('arg.1', 'Argentina', 'Liga Profesional (Argentina)', { flag: '🇦🇷' }),

  /* ---------- FIFA ---------- */
  espnSoccer('fifa.world', 'FIFA', 'Copa do Mundo (Masculina)', { flag: '🌍' }),
  espnSoccer('fifa.wwc', 'FIFA', 'Copa do Mundo Feminina', { flag: '🌍' }),
  espnSoccer('fifa.cwc', 'FIFA', 'Copa do Mundo de Clubes', { flag: '🌍' }),
  espnSoccer('fifa.intercontinental_cup', 'FIFA', 'Copa Intercontinental', { flag: '🌍', cup: true, espnAlt: ['soccer/fifa.intercontinental.cup'] }),

  /* ---------- Europa / UEFA ---------- */
  espnSoccer('uefa.champions', 'UEFA', 'Liga dos Campeões', { flag: '🇪🇺' }),
  espnSoccer('uefa.europa', 'UEFA', 'Liga Europa', { flag: '🇪🇺' }),
  espnSoccer('uefa.europa.conf', 'UEFA', 'Liga Conferência', { flag: '🇪🇺' }),
  espnSoccer('uefa.nations', 'UEFA', 'Liga das Nações', { flag: '🇪🇺' }),
  espnSoccer('uefa.euro', 'UEFA', 'Eurocopa', { flag: '🇪🇺' }),

  espnSoccer('eng.1', 'Inglaterra', 'Premier League', { flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' }),
  espnSoccer('eng.2', 'Inglaterra', 'Championship (2ª div.)', { flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' }),
  espnSoccer('eng.fa', 'Inglaterra', 'Copa da Inglaterra (FA Cup)', { flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cup: true }),
  espnSoccer('eng.league_cup', 'Inglaterra', 'Copa da Liga Inglesa', { flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cup: true }),

  espnSoccer('esp.1', 'Espanha', 'La Liga', { flag: '🇪🇸' }),
  espnSoccer('esp.2', 'Espanha', 'La Liga 2 (2ª div.)', { flag: '🇪🇸' }),
  espnSoccer('esp.copa_del_rey', 'Espanha', 'Copa do Rei', { flag: '🇪🇸', cup: true }),

  espnSoccer('ger.1', 'Alemanha', 'Bundesliga', { flag: '🇩🇪' }),
  espnSoccer('ger.2', 'Alemanha', '2. Bundesliga (2ª div.)', { flag: '🇩🇪' }),

  espnSoccer('ita.1', 'Itália', 'Serie A Italiana', { flag: '🇮🇹' }),
  espnSoccer('ita.2', 'Itália', 'Serie B Italiana', { flag: '🇮🇹' }),
  espnSoccer('ita.coppa_italia', 'Itália', 'Copa da Itália', { flag: '🇮🇹', cup: true }),

  espnSoccer('fra.1', 'França', 'Ligue 1', { flag: '🇫🇷' }),
  espnSoccer('fra.2', 'França', 'Ligue 2 (2ª div.)', { flag: '🇫🇷' }),

  espnSoccer('por.1', 'Portugal', 'Liga Portugal', { flag: '🇵🇹' }),
  L('apif-por-2', 'futebol', 'Portugal', 'Liga Portugal 2 (2ª div.)', { flag: '🇵🇹', scorers: true, apif: { country: 'Portugal', test: n => { const x = norm(n); return x.includes('liga portugal 2') || x.includes('segunda liga'); } } }),

  espnSoccer('ksa.1', 'Arábia Saudita', 'Saudi Pro League', { flag: '🇸🇦' }),
  espnSoccer('caf.nations', 'África', 'Copa Africana de Nações', { flag: '🌍' }),

  /* ---------- Outros esportes ---------- */
  L('nba', 'basquete', 'Basquete', 'NBA', { flag: '🇺🇸', espn: 'basketball/nba' }),
  L('apiv-superliga-f', 'volei', 'Vôlei', 'Superliga Feminina', {
    flag: '🇧🇷', apiv: { country: 'Brazil', test: n => { const x = norm(n); return x.includes('superliga') && /(women|fem)/.test(x); } }
  }),
  L('tenis-atp', 'tenis', 'Tênis', 'Grand Slams · Masculino (ATP)', { flag: '🎾', espn: 'tennis/atp', tennis: true }),
  L('tenis-wta', 'tenis', 'Tênis', 'Grand Slams · Feminino (WTA)', { flag: '🎾', espn: 'tennis/wta', tennis: true }),
  L('lnf-1', 'futsal', 'Futsal', 'Liga Nacional de Futsal (1ª div.)', { flag: '🇧🇷', unavailable: true }),
  L('lnf-2', 'futsal', 'Futsal', 'Liga Nacional de Futsal (2ª div.)', { flag: '🇧🇷', unavailable: true }),
  L('nfl', 'nfl', 'Futebol Americano', 'NFL', { flag: '🇺🇸', espn: 'football/nfl' }),
  L('f1', 'f1', 'Fórmula 1', 'Fórmula 1', { flag: '🏁', espn: 'racing/f1', race: true }),
];

const LEAGUE_BY_KEY = Object.fromEntries(LEAGUES.map(l => [l.key, l]));
const LEAGUE_ORDER = Object.fromEntries(LEAGUES.map((l, i) => [l.key, i]));

/* Temas: par de cores (fundo + destaque) */
const THEMES = [
  { id: 'laranja', name: 'Preto & Laranja', bg: '#000000', surface: '#111111', surface2: '#1c1c1c', line: '#262626', text: '#f2f2f2', muted: '#8d8d8d', accent: '#ff7a00', onAccent: '#000000' },
  { id: 'limao', name: 'Grafite & Verde-limão', bg: '#0e1012', surface: '#171a1d', surface2: '#21252a', line: '#2c3136', text: '#eef1f3', muted: '#8a939b', accent: '#b6ff3b', onAccent: '#0e1012' },
  { id: 'ciano', name: 'Azul-noite & Ciano', bg: '#050d1a', surface: '#0c1a2d', surface2: '#132640', line: '#1c3152', text: '#e8f1fb', muted: '#7f93ad', accent: '#22d3ee', onAccent: '#050d1a' },
  { id: 'dourado', name: 'Vinho & Dourado', bg: '#160407', surface: '#250a10', surface2: '#331119', line: '#431a23', text: '#f8ecee', muted: '#a8888d', accent: '#f5c542', onAccent: '#160407' },
  { id: 'rosa', name: 'Roxo & Rosa', bg: '#100720', surface: '#1b0f31', surface2: '#251641', line: '#321f55', text: '#f3eefb', muted: '#9a8db3', accent: '#ff4fa3', onAccent: '#100720' },
  { id: 'amarelo', name: 'Verde-floresta & Amarelo', bg: '#03120a', surface: '#0a2115', surface2: '#102d1d', line: '#173a27', text: '#eaf6ee', muted: '#83a08e', accent: '#ffd60a', onAccent: '#03120a' },
  { id: 'claro', name: 'Branco & Azul', bg: '#eef1f5', surface: '#ffffff', surface2: '#f4f6f9', line: '#dde2ea', text: '#10151c', muted: '#68717d', accent: '#0a66ff', onAccent: '#ffffff', light: true },
];
