{
// ================= helpers =================
const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toDec = a => a > 0 ? 1 + a / 100 : 1 + 100 / (-a);
const toAm = d => d >= 2 ? (d - 1) * 100 : -100 / (d - 1);
const fmtA = a => a == null || !isFinite(a) ? '–' : (a > 0 ? '+' : '') + Math.round(a);
const pct = (p, d = 0) => p == null || !isFinite(p) ? '–' : (p * 100).toFixed(d) + '%';
const f1 = v => v == null || !isFinite(v) ? '–' : (Math.round(v * 10) / 10).toString();
const money = x => isFinite(x) ? '$' + x.toFixed(2) : '–';
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const num = v => { const x = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(x) ? x : null; };
const ord = i => i + (['th', 'st', 'nd', 'rd'][(i % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][i % 100] || 'th');
const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const kick = d => d ? new Date(d).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const spin = '<span class="spin"></span>';
const img = (src, cls = '') => src ? `<img alt="" class="${cls}" src="${esc(src)}" onerror="this.style.visibility='hidden'" loading="lazy">` : '';
const injBad = s => /out|reserve|^ir|doubtful|suspend/i.test(s || '');

async function api(path) {
  const r = await fetch(path);
  const j = await r.json().catch(() => ({ error: 'Bad response from the Parlay Lab server' }));
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
}
function banner(msg) { const b = $('#banner'); b.hidden = !msg; b.textContent = msg || ''; }

// ================= state =================
const S = { games: null, week: '', players: null, news: null, league: null };
let slip = [];
try { slip = JSON.parse(localStorage.getItem('pl.slip2') || '[]'); } catch { slip = []; }
const saveSlip = () => { try { localStorage.setItem('pl.slip2', JSON.stringify(slip)); } catch { } $('#slipCount').textContent = slip.length; };

async function loadGames(force) { if (S.games && !force) return S.games; S.games = (await api('/api/games' + (S.week ? `?week=${S.week}` : ''))).data; return S.games; }
async function loadPlayers() { if (!S.players) S.players = (await api('/api/players')).data; return S.players; }
async function loadNews(force) { if (!S.news || force) S.news = (await api('/api/news')).data; return S.news; }
async function loadLeague(force) {
  if (S.league && !force && !S.league.build?.running) return S.league;
  S.league = (await api('/api/league')).data; stamp(); return S.league;
}

// ================= defense metrics =================
const DM = {
  pts: 'Points', yds: 'Total yards', pass: 'Passing yards', rush: 'Rushing yards',
  qbY: 'Pass yards to QBs', qbTd: 'Pass TDs to QBs', rbY: 'Rush + rec yards to RBs', rbRec: 'Catches to RBs', rbTd: 'TDs to RBs',
  wrY: 'Rec yards to WRs', wrRec: 'Catches to WRs', wrTd: 'TDs to WRs', teY: 'Rec yards to TEs', teRec: 'Catches to TEs', teTd: 'TDs to TEs',
  sacks: 'Sacks made', take: 'Takeaways', thirdPct: '3rd-down % allowed', rzPct: 'Red-zone TD % allowed',
};
const DEF_GROUPS = {
  Overall: ['pts', 'yds', 'pass', 'rush', 'sacks', 'take', 'thirdPct', 'rzPct'],
  'vs QBs': ['qbY', 'qbTd', 'pass', 'sacks', 'take'], 'vs RBs': ['rbY', 'rbRec', 'rbTd', 'rush'],
  'vs WRs': ['wrY', 'wrRec', 'wrTd', 'pass'], 'vs TEs': ['teY', 'teRec', 'teTd', 'pass'],
};
const POS_DEF = { QB: ['qbY', 'qbTd', 'sacks', 'take'], RB: ['rbY', 'rbRec', 'rbTd', 'rush'], FB: ['rbY', 'rbTd'], WR: ['wrY', 'wrRec', 'wrTd', 'pass'], TE: ['teY', 'teRec', 'teTd', 'pass'] };
const isPct = k => k === 'thirdPct' || k === 'rzPct';
const fmtM = (k, v) => v == null ? '–' : isPct(k) ? f1(v) + '%' : f1(v);
function rankWords(k, r, teams = 32) {
  if (!r) return '';
  if (k === 'sacks' || k === 'take') return `${ord(r)} most in the league`;
  return r <= teams / 2 ? `${ord(r)}-most allowed` : `${ord(teams + 1 - r)}-fewest allowed`;
}
// Low rank = gives up a lot = friendlier for the offense. For sacks/takeaways the defense making a lot is BAD for the offense.
const topQ = r => r <= Math.round((S.league?.teams || 32) / 4), botQ = r => r > (S.league?.teams || 32) - Math.round((S.league?.teams || 32) / 4);
function tone(k, r) { if (!r) return ''; const good = topQ(r), bad = botQ(r); if (k === 'sacks' || k === 'take') return good ? 'bad' : bad ? 'go' : ''; return good ? 'go' : bad ? 'bad' : ''; }
function shortRank(k, r, teams = 32) {
  if (!r) return '';
  if (k === 'sacks' || k === 'take') return `${ord(r)} most`;
  return r <= teams / 2 ? `${ord(r)} most` : `${ord(teams + 1 - r)} fewest`;
}
function defRow(d, k, span = 'season') {
  const r = d?.seasonRank?.[k];
  return `<tr><td>${esc(DM[k])}</td><td class="n">${fmtM(k, d?.season?.[k])}</td><td class="n">${fmtM(k, d?.last4?.[k])}</td><td class="n"><span class="pill ${tone(k, r)}" title="${esc(rankWords(k, r, S.league?.teams || 32))}">${esc(shortRank(k, r, S.league?.teams || 32))}</span></td></tr>`;
}

// ================= stats for the line checker =================
const STATS = [
  ['passingYards', 'Passing yards'], ['passingTouchdowns', 'Passing TDs'], ['completions', 'Completions'], ['passingAttempts', 'Pass attempts'],
  ['interceptions', 'Interceptions thrown'], ['rushingYards', 'Rushing yards'], ['rushingAttempts', 'Rush attempts'], ['rushingTouchdowns', 'Rushing TDs'],
  ['receptions', 'Receptions'], ['receivingYards', 'Receiving yards'], ['receivingTargets', 'Targets'], ['receivingTouchdowns', 'Receiving TDs'],
  ['@rushrec', 'Rush + rec yards'], ['@td', 'Anytime TD (1+ = yes)'], ['@passrush', 'Pass + rush yards'],
];
function defKeyFor(stat, pos) {
  if (['passingYards', 'completions', 'passingAttempts', '@passrush'].includes(stat)) return 'qbY';
  if (stat === 'passingTouchdowns') return 'qbTd';
  if (stat === 'interceptions') return 'take';
  if (['rushingYards', 'rushingAttempts'].includes(stat)) return pos === 'RB' || pos === 'FB' ? 'rbY' : 'rush';
  if (stat === '@rushrec') return 'rbY';
  if (['receivingYards', 'receptions', 'receivingTargets'].includes(stat)) {
    const y = stat === 'receivingYards';
    return { WR: y ? 'wrY' : 'wrRec', TE: y ? 'teY' : 'teRec', RB: y ? 'rbY' : 'rbRec' }[pos] || 'pass';
  }
  if (stat === 'receivingTouchdowns' || stat === '@td' || stat === 'rushingTouchdowns') return { WR: 'wrTd', TE: 'teTd', RB: 'rbTd', FB: 'rbTd' }[pos] || 'pts';
  return null;
}
const statKind = s => /pass|completions|interceptions/i.test(s) ? 'pass' : /receiv|receptions|targets/i.test(s) ? 'rec' : /rush/i.test(s) ? 'rush' : 'td';

function parseLog(g) {
  if (!g) return { names: [], labels: [], rows: [] };
  const names = g.names || [], labels = g.labels || [], evs = g.events || {}, rows = [], seen = new Set();
  for (const st of g.seasonTypes || []) {
    if (/preseason/i.test(st.displayName || '')) continue;
    for (const c of st.categories || []) for (const e of c.events || []) {
      if (seen.has(e.eventId)) continue; seen.add(e.eventId);
      const m = evs[e.eventId] || {};
      rows.push({ id: e.eventId, date: m.gameDate, atVs: m.atVs || '', oppAbbr: m.opponent?.abbreviation || '', opp: `${m.atVs || ''} ${m.opponent?.abbreviation || ''}`.trim(),
        wl: m.gameResult || '', res: `${m.gameResult || ''} ${m.score || ''}`.trim(), stats: e.stats || [], post: /post/i.test(st.displayName || '') });
    }
  }
  rows.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  return { names, labels, rows };
}
function statVal(L, row, key) {
  const v = k => { const i = L.names.indexOf(k); return i < 0 ? null : num(row.stats[i]); };
  const sum = (...ks) => { const xs = ks.map(v); return xs.every(x => x == null) ? null : xs.reduce((s, x) => s + (x || 0), 0); };
  if (key === '@td') return sum('rushingTouchdowns', 'receivingTouchdowns');
  if (key === '@rushrec') return sum('rushingYards', 'receivingYards');
  if (key === '@passrush') return sum('passingYards', 'rushingYards');
  return v(key);
}
const hasStat = (L, key) => L.rows.some(r => statVal(L, r, key) != null);

function playerSVG(o) {
  const p = o.primary || '#334155';
  const v = { primary: p, secondary: o.secondary || '#cbd5e1', number: esc(o.number || ''), light: shade(p, 0.4), dark: shade(p, -0.35), deep: shade(p, -0.65), rim: shade(p, 0.75),
    uid: 'pf' + (o.uid || Math.random().toString(36).slice(2, 8)), flipT: o.flip ? 'translate(400 0) scale(-1 1)' : 'translate(0 0)', numX: o.flip ? '194' : '206', numT: o.flip ? 'skewY(3)' : 'skewY(-3)' };
  return `<svg viewBox="0 0 400 480" role="img" aria-label="Illustrated football player in team colors">
  <defs>
    <radialGradient id="${v.uid}shell" cx="0.32" cy="0.26" r="0.85"><stop offset="0" stop-color="#ffffff" stop-opacity="0.95"></stop><stop offset="0.12" stop-color="${v.light}"></stop><stop offset="0.5" stop-color="${v.primary}"></stop><stop offset="0.85" stop-color="${v.dark}"></stop><stop offset="1" stop-color="${v.deep}"></stop></radialGradient>
    <linearGradient id="${v.uid}jersey" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="${v.light}"></stop><stop offset="0.45" stop-color="${v.primary}"></stop><stop offset="1" stop-color="${v.deep}"></stop></linearGradient>
    <linearGradient id="${v.uid}visor" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2430"></stop><stop offset="0.35" stop-color="#3a2a5e"></stop><stop offset="0.6" stop-color="#0d3550"></stop><stop offset="1" stop-color="#05070b"></stop></linearGradient>
    <linearGradient id="${v.uid}refl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity="0"></stop><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.75"></stop><stop offset="1" stop-color="#ffffff" stop-opacity="0"></stop></linearGradient>
    <linearGradient id="${v.uid}metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfcfd"></stop><stop offset="0.5" stop-color="#b9c2cb"></stop><stop offset="1" stop-color="#6f7a85"></stop></linearGradient>
    <linearGradient id="${v.uid}gaiter" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0b0d10"></stop><stop offset="0.5" stop-color="#2a2f36"></stop><stop offset="1" stop-color="#0b0d10"></stop></linearGradient>
    <filter id="${v.uid}soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"></feGaussianBlur></filter>
    <filter id="${v.uid}mesh" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" result="n"></feTurbulence><feColorMatrix in="n" type="saturate" values="0"></feColorMatrix><feComponentTransfer><feFuncA type="table" tableValues="0 0.14"></feFuncA></feComponentTransfer><feComposite in2="SourceGraphic" operator="in"></feComposite></filter>
    <clipPath id="${v.uid}body"><path d="M14 480 C16 420 30 372 70 344 C104 320 148 310 200 308 C252 310 296 320 330 344 C370 372 384 420 386 480 Z"></path></clipPath>
  </defs>
  <g transform="${v.flipT}">

  <path d="M14 480 C16 420 30 372 70 344 C104 320 148 310 200 308 C252 310 296 320 330 344 C370 372 384 420 386 480 Z" fill="url(#${v.uid}jersey)"></path>
  <g clip-path="url(#${v.uid}body)">
    <rect x="0" y="300" width="400" height="180" fill="#ffffff" filter="url(#${v.uid}mesh)"></rect>
    <path d="M26 470 C40 410 66 372 104 352 L120 396 C90 414 70 440 60 480 Z" fill="${v.deep}" opacity="0.35"></path>
    <path d="M374 470 C360 410 334 372 296 352 L280 396 C310 414 330 440 340 480 Z" fill="${v.deep}" opacity="0.55"></path>
    <path d="M30 430 C52 404 80 388 108 380" fill="none" stroke="${v.secondary}" stroke-width="10"></path>
    <path d="M30 446 C52 420 80 404 110 396" fill="none" stroke="#ffffff" stroke-width="5" opacity="0.85"></path>
    <path d="M370 430 C348 404 320 388 292 380" fill="none" stroke="${v.secondary}" stroke-width="10"></path>
    <path d="M370 446 C348 420 320 404 290 396" fill="none" stroke="#ffffff" stroke-width="5" opacity="0.7"></path>
    <ellipse cx="200" cy="318" rx="130" ry="26" fill="#000000" opacity="0.45" filter="url(#${v.uid}soft)"></ellipse>
    <path d="M60 352 C110 330 150 324 200 324 C250 324 290 330 340 352" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.35"></path>
  </g>
  <path d="M150 306 C162 330 180 344 200 348 C220 344 238 330 250 306 C234 318 218 324 200 324 C182 324 166 318 150 306 Z" fill="${v.secondary}"></path>

  <path d="M150 236 C150 270 160 300 176 318 L238 318 C254 300 262 270 262 236 Z" fill="url(#${v.uid}gaiter)"></path>
  <ellipse cx="208" cy="268" rx="112" ry="20" fill="#000000" opacity="0.5" filter="url(#${v.uid}soft)"></ellipse>

  <g transform="translate(30 40) scale(0.85)">
  <path d="M78 176 C76 92 136 38 214 36 C296 36 344 96 344 168 C344 214 328 248 300 266 C268 280 214 284 170 276 C118 266 80 230 78 176 Z" fill="url(#${v.uid}shell)"></path>
  <path d="M78 176 C76 92 136 38 214 36" fill="none" stroke="${v.rim}" stroke-width="5" opacity="0.9"></path>
  <path d="M144 62 C184 40 248 38 292 62 L286 80 C246 60 192 62 152 84 Z" fill="${v.secondary}"></path>
  <path d="M146 64 C186 44 246 42 288 64" fill="none" stroke="#ffffff" stroke-width="2" opacity="0.6"></path>
  <ellipse cx="150" cy="104" rx="46" ry="22" fill="#ffffff" opacity="0.55" transform="rotate(-32 150 104)" filter="url(#${v.uid}soft)"></ellipse>
  <path d="M120 96 C138 74 160 62 188 56" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round" opacity="0.8"></path>
  <path d="M92 214 C108 244 132 260 166 270 L176 248 C148 240 124 226 108 204 Z" fill="${v.deep}" opacity="0.7"></path>
  <ellipse cx="152" cy="196" rx="19" ry="17" fill="${v.deep}"></ellipse>
  <ellipse cx="152" cy="196" rx="9" ry="8" fill="#0b0d10"></ellipse>
  <path d="M164 182 C200 168 216 176 222 196" fill="none" stroke="${v.deep}" stroke-width="3" opacity="0.6"></path>

  <path d="M222 146 C262 134 310 140 346 158 C352 184 348 210 334 228 C298 216 260 214 228 218 C216 196 214 170 222 146 Z" fill="url(#${v.uid}visor)"></path>
  <path d="M236 154 C270 146 306 150 334 164" fill="none" stroke="url(#${v.uid}refl)" stroke-width="7" stroke-linecap="round"></path>
  <path d="M244 200 C270 196 300 198 326 206" fill="none" stroke="#7ad7ff" stroke-width="2" opacity="0.5"></path>

  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M220 146 C206 176 208 208 224 220 L352 236" stroke="#4a545e" stroke-width="12"></path>
    <path d="M220 146 C206 176 208 208 224 220 L352 236" stroke="url(#${v.uid}metal)" stroke-width="8"></path>
    <path d="M230 254 L344 266" stroke="#4a545e" stroke-width="12"></path>
    <path d="M230 254 L344 266" stroke="url(#${v.uid}metal)" stroke-width="8"></path>
    <path d="M224 220 C226 236 228 246 230 254" stroke="#4a545e" stroke-width="12"></path>
    <path d="M224 220 C226 236 228 246 230 254" stroke="url(#${v.uid}metal)" stroke-width="8"></path>
    <path d="M268 224 L272 260" stroke="#4a545e" stroke-width="11"></path>
    <path d="M268 224 L272 260" stroke="url(#${v.uid}metal)" stroke-width="7"></path>
    <path d="M312 230 L314 262" stroke="#4a545e" stroke-width="11"></path>
    <path d="M312 230 L314 262" stroke="url(#${v.uid}metal)" stroke-width="7"></path>
    <path d="M222 148 C208 176 210 206 224 218" stroke="#ffffff" stroke-width="2.5" opacity="0.8"></path>
    <path d="M226 219 L350 234" stroke="#ffffff" stroke-width="2.5" opacity="0.8"></path>
  </g>
  <path d="M176 250 C204 276 246 284 282 280" fill="none" stroke="#14171b" stroke-width="7" stroke-linecap="round"></path>
  <ellipse cx="282" cy="280" rx="15" ry="9" fill="#cfd6dd"></ellipse>
  </g>
  </g>
  <text x="${v.numX}" y="458" text-anchor="middle" font-family="Oswald, sans-serif" font-weight="700" font-size="104" fill="#ffffff" stroke="${v.secondary}" stroke-width="6" paint-order="stroke" transform="${v.numT}" opacity="0.96">${v.number}</text>
</svg>`;
}

// ================= team theme =================
function shade(hex, amt) {
  const h = String(hex || '#334155').replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  if (!isFinite(n)) return '#334155';
  const f = c => Math.max(0, Math.min(255, Math.round(c + (amt > 0 ? (255 - c) * amt : c * amt))));
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
const luma = hex => { const n = parseInt(String(hex).replace('#', ''), 16); if (!isFinite(n)) return 0.3; const r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const hexOf = c => !c ? '' : String(c).startsWith('#') ? c : '#' + c;
function setTheme(color, alt) {
  let p = hexOf(color) || '#0b2a4a'; if (luma(p) > 0.62) p = shade(p, -0.45);
  let a = hexOf(alt); if (!a || luma(a) < 0.18 || luma(a) > 0.95 || a.toLowerCase() === p.toLowerCase()) a = shade(p, 0.6);
  const st = document.documentElement.style;
  st.setProperty('--team', p); st.setProperty('--team2', a); st.setProperty('--team-l', shade(p, 0.35)); st.setProperty('--team-d', shade(p, -0.5));
}
function resetTheme() { const st = document.documentElement.style; for (const k of ['--team', '--team2', '--team-l', '--team-d']) st.removeProperty(k); }
async function loadTeams() { if (!S.teams) S.teams = (await api('/api/teams')).data; return S.teams; }
const teamColor = t => hexOf(t?.color) || S.teams?.[String(t?.id)]?.color || '#94a3b8';

// ================= home =================
async function renderHome() {
  resetTheme();
  view.innerHTML = `
  <section class="hhero">
    <div class="photo" id="hphoto"></div><div class="shade"></div><div class="sheen"></div>
    <div class="hin">
      <div style="animation:up .8s ease both">
        <span class="eyebrow">NFL STATS · MATCHUPS · LINES</span>
        <div class="headline">Know if it hits<br><em>before you pick.</em></div>
        <p class="lead">Type any player's line. Parlay Lab checks his last 10 games, this week's defense, his role in the offense and the weather, then gives you a hit chance.</p>
        <div class="bigsearch">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-4-4"></path></svg>
          <input id="hq" placeholder="Search any player, e.g. Jahmyr Gibbs" autocomplete="off" aria-label="Search any player">
          <span class="go">Check a line</span>
          <div class="suggest" id="hs" hidden></div>
        </div>
        <div class="steps"><span><b>1</b>  Pick a player</span><span><b>2</b>  Type the line</span><span><b>3</b>  See the hit chance</span></div>
      </div>
      <div class="glass" id="hex"><div class="small" style="color:#bfe6ff;font-weight:700;letter-spacing:1px">TOP MATCHUP THIS WEEK</div><div style="margin-top:10px">${spin}</div></div>
    </div>
  </section>
  <div class="ticker"><div id="tick"><span>Loading the latest…</span></div></div>
  <div class="wrap">
    <div class="row between"><h2 style="margin:0">Best matchups this week</h2><span class="muted small">Starters facing the defenses that give up the most to their position</span></div>
    <div class="mgrid sec" id="mups"><p class="muted">${spin} Crunching matchups…</p></div>
    <div class="side" style="margin-top:34px"><div><div class="row between"><h2 style="margin:0">This week's games</h2><a href="#games" class="small muted">All games →</a></div><div class="grid sec" id="hgames"></div></div>
      <aside class="card news"><h3>Latest news</h3><div id="hnews">${spin}</div></aside></div>
  </div>`;
  const im = new Image(); im.onload = () => { const el = $('#hphoto'); if (el) el.style.backgroundImage = 'url(/hero.jpg)'; }; im.src = '/hero.jpg';
  bindSearch($('#hq'), $('#hs'));
  const [g, nw, mu] = await Promise.all([loadGames(false).catch(() => null), loadNews(false).catch(() => null), api('/api/matchups').then(j => j.data).catch(() => []), loadTeams().catch(() => null)]);
  if (!$('#mups')) return;
  const live = (g?.events || []).filter(e => e.competitions?.[0]?.status?.type?.state === 'in').map(e => { const { home, away } = parts(e); return `<span><b>LIVE</b>  ${esc(away.team?.abbreviation)} ${esc(away.score)} · ${esc(home.team?.abbreviation)} ${esc(home.score)}  ${esc(e.competitions[0].status.type.shortDetail)}</span>`; });
  const heads = (nw?.articles || []).slice(0, 8).map(a => `<span>${esc(a.headline)}</span>`);
  const items = [...live, ...heads]; $('#tick').innerHTML = (items.join('') + items.join('')) || '<span>No news right now.</span>';
  const events = (g?.events || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  const upcoming = events.filter(e => e.competitions?.[0]?.status?.type?.state !== 'post');
  $('#hgames').innerHTML = (upcoming.length ? upcoming : events).slice(0, 6).map(gameCard).join('') || '<p class="muted">No games this week.</p>';
  bindGameCards();
  $('#hnews').innerHTML = newsList((nw?.articles || []).slice(0, 7));
  const teams = S.league?.teams || 32;
  if (!mu.length) { $('#mups').innerHTML = `<p class="muted">${S.league?.build?.running ? 'Still crunching this season\'s box scores. Check back in a minute.' : 'No upcoming games to rank yet.'}</p>`; $('#hex').innerHTML = '<div class="small" style="color:#bfe6ff">Search a player to check a line.</div>'; return; }
  $('#mups').innerHTML = mu.slice(0, 8).map((m, i) => `<a class="mcard" href="#player-${esc(m.id)}" style="animation-delay:${(i * 0.06).toFixed(2)}s">
    <div class="mtop" style="background:linear-gradient(135deg, ${shade(m.color, 0.35)}, ${esc(m.color || '#334155')})"><div class="mini">${playerSVG({ primary: m.color, secondary: m.alt, number: m.jersey, uid: 'm' + i })}</div><span class="tag">${esc(m.pos)} · ${esc(m.team)}</span></div>
    <div class="mbody"><b>${esc(m.name)}</b><p>${m.home ? 'vs' : '@'} ${esc(m.opp)}: allows ${f1(m.allowed)} ${esc(m.metric)} a game (${rankWords('x', m.rank, teams)})</p><p>He averages ${f1(m.avg)} in that stat</p></div></a>`).join('');
  const t = mu[0], score = Math.round(100 * (1 - (t.rank - 1) / Math.max(1, teams - 1)));
  $('#hex').innerHTML = `<div class="row between"><div class="small" style="color:#bfe6ff;font-weight:700;letter-spacing:1px">TOP MATCHUP THIS WEEK</div><div class="small" style="color:#bfe6ff">${t.home ? 'vs' : '@'} ${esc(t.opp)}</div></div>
    <div class="disp" style="font-size:26px;font-weight:700;margin-top:6px">${esc(t.name)}</div>
    <div class="row" style="margin-top:12px;gap:16px;flex-wrap:nowrap"><div class="ringbox" style="width:120px;height:120px;flex:none"><svg viewBox="0 0 210 210" style="width:120px;height:120px" aria-hidden="true"><circle cx="105" cy="105" r="90" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="18"></circle><circle class="arc" cx="105" cy="105" r="90" fill="none" stroke="#5fd4ff" stroke-width="18" stroke-linecap="round" stroke-dasharray="565" stroke-dashoffset="${Math.round(565 * (1 - score / 100))}"></circle></svg><div class="mid"><b style="color:#fff;font-size:34px">${score}</b><small style="color:#bfe6ff">matchup</small></div></div>
    <div class="small" style="display:grid;gap:6px"><div>${esc(t.opp)} allows the ${ord(t.rank)}-most ${esc(t.metric)}</div><div>He averages ${f1(t.avg)} a game</div></div></div>
    <a href="#player-${esc(t.id)}" style="display:block;margin-top:14px;padding:10px 12px;border-radius:12px;background:rgba(125,255,176,.18);font-size:13px;font-weight:700;text-decoration:none">Check his line →</a>`;
}
function bindSearch(input, box) {
  if (!input) return;
  let ps = null; loadPlayers().then(x => { ps = x; }).catch(() => { });
  const draw = () => {
    const q = norm(input.value); if (!q || !ps) { box.hidden = true; return; }
    const hits = ps.filter(p => ['QB', 'RB', 'WR', 'TE', 'FB', 'K'].includes(p.pos) && (norm(p.name).includes(q) || norm(p.team) === q)).slice(0, 7);
    box.hidden = !hits.length;
    box.innerHTML = hits.map(p => `<button type="button" data-pid="${esc(p.id)}"><span><i class="dot" style="display:inline-block;width:12px;height:12px;border-radius:4px;margin-right:8px;background:${esc(p.color || '#94a3b8')}"></i>${esc(p.name)}</span><span class="small muted">${esc(p.pos)} · ${esc(p.team)}</span></button>`).join('');
    box.querySelectorAll('[data-pid]').forEach(b => b.onclick = () => { location.hash = 'player-' + b.dataset.pid; });
  };
  input.oninput = draw;
  input.onkeydown = e => { if (e.key === 'Enter') { const f = box.querySelector('[data-pid]'); if (f) f.click(); else location.hash = 'players'; } };
}

// ================= games board =================
function parts(ev) {
  const c = ev.competitions?.[0] || {};
  return { c, home: c.competitors?.find(x => x.homeAway === 'home') || {}, away: c.competitors?.find(x => x.homeAway === 'away') || {} };
}
function weatherTxt(ev, c) {
  if (c?.venue?.indoor) return 'Indoors';
  const w = ev?.weather; if (!w) return '';
  return `${w.temperature ?? w.highTemperature ?? ''}° ${w.displayValue || ''}`.trim();
}
async function renderGames() {
  view.innerHTML = `<p class="muted">${spin} Loading this week's games…</p>`;
  const [g] = await Promise.all([loadGames(true), loadTeams().catch(() => null)]); loadLeague().catch(() => { });
  const weekNo = g.week?.number || S.week || '';
  const events = (g.events || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  const opts = Array.from({ length: 18 }, (_, i) => `<option value="${i + 1}" ${String(i + 1) === String(weekNo) ? 'selected' : ''}>Week ${i + 1}</option>`).join('');
  view.innerHTML = `<div class="row between"><h1>Week ${esc(weekNo)}</h1><select id="week" aria-label="Week" style="width:auto">${opts}</select></div>
  <p class="muted">Tap a game for injuries, how each defense plays, coaching tendencies and news. Scores update every minute.</p>
  <div class="grid sec">${events.map(gameCard).join('') || '<p class="muted">No games this week.</p>'}</div>`;
  $('#week').onchange = e => { S.week = e.target.value; renderGames(); };
  bindGameCards();
}
function bindGameCards() { view.querySelectorAll('[data-game]').forEach(el => { el.onclick = () => { location.hash = 'game-' + el.dataset.game; }; el.onkeydown = e => { if (e.key === 'Enter') el.onclick(); }; }); }
function gameCard(ev, i = 0) {
  const { c, home, away } = parts(ev);
  const st = c.status?.type || ev.status?.type || {}, live = st.state === 'in', done = st.state === 'post';
  const c1 = teamColor(away.team), c2 = teamColor(home.team);
  const row = x => `<div class="team"><i style="background:${esc(teamColor(x.team))}"></i><span>${esc(x.team?.displayName)} <span class="rec">${esc(x.records?.[0]?.summary || '')}</span></span><b class="score">${live || done ? esc(x.score) : ''}</b></div>`;
  const o = c.odds?.[0];
  return `<article class="gcard" data-game="${esc(ev.id)}" tabindex="0" role="link" style="animation-delay:${(i * 0.04).toFixed(2)}s">
    <div class="gstripe" style="background:linear-gradient(90deg, ${esc(c1)} 50%, ${esc(c2)} 50%)"></div>
    <div class="gbody"><div class="row between small" style="font-weight:600"><span class="${live ? 'miss' : ''}">${live ? 'LIVE · ' : ''}${esc(live || done ? st.shortDetail : kick(ev.date))}</span><span class="muted">${esc(weatherTxt(ev, c))}</span></div>
    ${row(away)}${row(home)}
    ${o ? `<div class="small muted">Line: ${esc(o.details || '')}${o.overUnder ? ' · O/U ' + esc(o.overUnder) : ''}</div>` : ''}</div></article>`;
}

// ================= player page =================
async function renderPlayer(id) {
  view.innerHTML = `<div class="wrap"><p class="muted">${spin} Loading player…</p></div>`;
  const [pj, ps, L] = await Promise.all([api('/api/player?id=' + encodeURIComponent(id)), loadPlayers().catch(() => []), loadLeague(), loadGames(false).catch(() => null), loadTeams().catch(() => null)]);
  const { bio, gamelog, prevlog, overview, usage } = pj.data;
  const me = ps.find(p => String(p.id) === String(id)) || {};
  const P = { id, name: bio?.displayName || me.name || 'Player', pos: bio?.position?.abbreviation || me.pos || '', teamId: String(bio?.team?.id || me.teamId || ''),
    teamName: bio?.team?.displayName || me.teamName || '', teamAbbr: bio?.team?.abbreviation || me.team || '', inj: bio?.injuries?.[0], jersey: bio?.jersey || me.jersey || '' };
  P.status = P.inj?.status || me.status || '';
  const tm = S.teams?.[P.teamId] || {};
  P.color = hexOf(bio?.team?.color) || me.color || tm.color || '#0b2a4a'; P.alt = hexOf(bio?.team?.alternateColor) || me.alt || tm.alt || '#cbd5e1';
  setTheme(P.color, P.alt);
  const LG = parseLog(gamelog), PREV = parseLog(prevlog);
  const ev = (S.games?.events || []).find(e => e.competitions?.[0]?.competitors?.some(c => String(c.team?.id) === P.teamId));
  const G = ev ? (() => { const { c, home, away } = parts(ev); const mine = String(home.team?.id) === P.teamId; const opp = mine ? away : home;
    return { ev, c, home: mine, opp: opp.team, oppId: String(opp.team?.id), weather: ev.weather, indoor: !!c.venue?.indoor, started: (c.status?.type?.state || 'pre') !== 'pre' }; })() : null;
  const D = G ? L.defense?.[G.oppId] : null;
  const choices = STATS.filter(([k]) => hasStat(LG, k));
  P.ctx = { LG, PREV, G, D, usage, L };
  const def = choices.find(([k]) => k === ({ QB: 'passingYards', RB: 'rushingYards', WR: 'receivingYards', TE: 'receivingYards' }[P.pos])) || choices[0];
  const mainAvg = def ? avg(LG.rows.map(r => statVal(LG, r, def[0])).filter(v => v != null)) : null;
  const words = P.name.split(' '), first = words.length > 1 ? words.slice(0, -1).join(' ') : '', last = words[words.length - 1];
  const stCls = !P.status ? 'ok' : injBad(P.status) ? 'no' : 'q';
  view.innerHTML = `
  <section class="phero">
    <div class="lines"></div><div class="beam" style="left:58%"></div><div class="beam b2" style="left:84%"></div><div class="sheen"></div>
    <div class="pin">
      <div>
        <div class="chips"><span class="chip">${esc(P.pos)} · ${esc(P.teamName)}</span><span class="chip ${stCls}">${esc(P.status || 'Healthy')}${P.inj?.type?.description ? ' · ' + esc(P.inj.type.description) : ''}</span></div>
        <div class="pname" style="margin-top:14px">${first ? esc(first) + '<br>' : ''}${esc(last)}</div>
        <div class="facts">
          <div><small>This week</small><b>${G ? `${G.home ? 'vs' : '@'} ${esc(G.opp?.shortDisplayName || G.opp?.displayName || '')} · ${esc(kick(G.ev.date))}` : 'No game (bye)'}</b></div>
          ${G ? `<div><small>Weather</small><b>${esc(weatherTxt(G.ev, G.c) || 'Not posted yet')}</b></div>` : ''}
          ${def && mainAvg != null ? `<div><small>Season</small><b>${f1(mainAvg)} ${esc(def[1].toLowerCase())}/g</b></div>` : ''}
        </div>
      </div>
      <div class="fig">${playerSVG({ primary: P.color, secondary: P.alt, number: P.jersey, uid: 'hero' })}</div>
    </div>
    <div class="fade"></div>
  </section>
  <div class="ticker"><div id="ptick"><span>Loading his latest news…</span></div></div>
  <div class="wrap">
    <div class="side">
      <section class="card"><h2>Check a line</h2>
        ${choices.length ? `<div class="form">
          <label>Stat<select id="cs">${choices.map(([k, l]) => `<option value="${k}" ${k === def[0] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label>Line<input id="cl" type="number" step="0.5" inputmode="decimal" placeholder="e.g. 64.5"></label>
          <label>Pick<span class="seg" id="side"><button type="button" class="on" data-s="over">Over</button><button type="button" data-s="under">Under</button></span></label>
          <label>Odds (optional)<input id="co" type="text" inputmode="numeric" placeholder="-115" maxlength="6"></label></div>
          <div id="check"></div>` : '<p class="muted">No games played yet this season, so there is nothing to check against.</p>'}
      </section>
      <aside style="display:grid;gap:18px;align-content:start">
        <section class="card"><h3>${G ? `${esc(G.opp?.abbreviation)} defense vs ${esc(P.pos || 'his position')}` : 'Opponent defense'}</h3>${G ? (D ? oppDefense(D, P.pos) : `<p class="muted">${L.build?.running ? 'Still crunching box scores…' : 'No data yet.'}</p>`) : '<p class="muted">No game this week.</p>'}</section>
        <section class="card"><h3>Usage</h3>${usageBlock(usage, P.pos)}</section>
      </aside>
    </div>
    <section class="card sec"><div class="row between"><h3 style="margin:0">Splits</h3><select id="ss" aria-label="Stat for splits" style="width:auto">${choices.map(([k, l]) => `<option value="${k}" ${k === def?.[0] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div><div id="splits" class="sec"></div></section>
    <section class="card sec"><h3>Game log this season</h3>${logTable(LG)}</section>
    ${splitTable(overview)}
    <section class="card sec news"><h3>Latest on ${esc(P.name)}</h3><div id="pnews">${spin}</div></section>
  </div>`;

  if (choices.length) {
    let side = 'over';
    const run = () => { $('#check').innerHTML = checkBlock(P, $('#cs').value, num($('#cl').value), side, $('#co').value); bindAdd(P, side); };
    $('#cs').onchange = run; $('#cl').oninput = run; $('#co').oninput = run;
    $('#side').querySelectorAll('button').forEach(b => b.onclick = () => { side = b.dataset.s; $('#side').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); run(); });
    run();
    const drawSplits = () => { $('#splits').innerHTML = splitsBlock(P, $('#ss').value); };
    $('#ss').onchange = drawSplits; drawSplits();
  }
  const arts = (overview?.news || []).slice(0, 5);
  loadNews().then(nw => {
    const lastN = norm(last), firstN = words[0];
    const mine = (nw.articles || []).filter(a => norm(a.headline + ' ' + a.description).includes(lastN) && (a.headline + ' ' + a.description).includes(firstN));
    const teamN = (nw.articles || []).filter(a => P.teamName && (a.headline + ' ' + a.description).includes(P.teamName.split(' ').pop()));
    const all = [...arts, ...mine];
    if ($('#pnews')) $('#pnews').innerHTML = newsList(all.slice(0, 8));
    const tick = [...all, ...teamN].slice(0, 8).map(a => `<span>${esc(a.headline)}</span>`);
    if (G) tick.unshift(`<span><b>THIS WEEK</b>  ${esc(P.teamAbbr)} ${G.home ? 'vs' : '@'} ${esc(G.opp?.abbreviation)} · ${esc(kick(G.ev.date))}</span>`);
    if ($('#ptick')) $('#ptick').innerHTML = tick.join('') + tick.join('');
  }).catch(() => { if ($('#pnews')) $('#pnews').innerHTML = newsList(arts); });
}

// ================= single game =================
async function renderGame(id) {
  view.innerHTML = `<p class="muted">${spin} Loading matchup…</p>`;
  const [sj, L] = await Promise.all([api('/api/game?id=' + encodeURIComponent(id)), loadLeague(), loadGames(false).catch(() => null), loadTeams().catch(() => null)]);
  const s = sj.data, comp = s.header?.competitions?.[0] || {};
  const home = comp.competitors?.find(c => c.homeAway === 'home') || {}, away = comp.competitors?.find(c => c.homeAway === 'away') || {};
  const ev = (S.games?.events || []).find(e => String(e.id) === String(id));
  const pr = s.predictor, hp = num(pr?.homeTeam?.gameProjection), ap = num(pr?.awayTeam?.gameProjection);
  const w = s.gameInfo?.weather, venue = s.gameInfo?.venue;
  const logo = t => t.team?.logos?.[0]?.href || t.team?.logo;
  const line = s.pickcenter?.[0];
  const A = away.team || {}, H = home.team || {};
  view.innerHTML = `<p><a href="#games" class="muted">← All games</a></p>
  <section class="card"><div class="hero2">
    <div class="tside"><i class="tbadge" style="background:${esc(teamColor(A))}">${esc(A.abbreviation)}</i><div><h2>${esc(A.displayName)}</h2><span class="muted">${esc(away.record?.[0]?.displayValue || away.record?.[0]?.summary || '')} · away</span></div></div>
    <div class="vs muted">@<br><span class="small">${esc(comp.status?.type?.shortDetail || kick(comp.date))}</span></div>
    <div class="tside r"><div><h2>${esc(H.displayName)}</h2><span class="muted">${esc(home.record?.[0]?.displayValue || home.record?.[0]?.summary || '')} · home</span></div><i class="tbadge" style="background:${esc(teamColor(H))}">${esc(H.abbreviation)}</i></div></div>
    ${hp != null ? `<div class="wp"><i style="width:${ap}%;background:${esc(teamColor(A))}"></i><i style="width:${hp}%;background:${esc(teamColor(H))}"></i></div>
      <div class="row between small muted"><span>${esc(A.abbreviation)} ${f1(ap)}%</span><span>ESPN win chance</span><span>${esc(H.abbreviation)} ${f1(hp)}%</span></div>` : ''}
    <p class="small muted" style="margin:10px 0 0">${esc(venue?.fullName || '')}${venue?.address?.city ? ', ' + esc(venue.address.city) : ''}${venue?.indoor ? ' · indoors' : ''}${w ? ` · ${esc(w.temperature ?? '')}° ${esc(w.displayValue || '')}` : ev ? ' · ' + esc(weatherTxt(ev, ev.competitions?.[0])) : ''}${line ? ` · Line: ${esc(line.details || '')}${line.overUnder ? ', O/U ' + esc(line.overUnder) : ''}` : ''}</p>
  </section>
  <div class="two sec">
    <section class="card"><h3>Injuries</h3>${injuryBlock(s.injuries)}</section>
    <section class="card"><h3>Coaching tendencies</h3>${tendencyBlock(A, H, L)}</section>
  </div>
  <section class="sec card"><h3>How each defense plays</h3><p class="small muted">Per game this season and over the last 4 games. Green = gives up a lot (good for the other offense). Red = tough.</p>
    <div class="two">${defenseCard(L.defense?.[A.id], `${A.displayName} defense (faces ${H.abbreviation})`)}${defenseCard(L.defense?.[H.id], `${H.displayName} defense (faces ${A.abbreviation})`)}</div></section>
  <div class="two sec">
    <section class="card"><h3>Last 5 games</h3>${lastFive(s.lastFiveGames)}</section>
    <section class="card"><h3>Against the spread</h3>${atsBlock(s)}</section>
    <section class="card"><h3>Top players: tap one to check a line</h3>${leadersBlock(s.leaders)}</section>
    <section class="card news"><h3>Matchup news</h3>${newsList((s.news?.articles || []).slice(0, 8))}</section>
  </div>`;
}
function defenseCard(d, title) {
  if (!d) return `<div><h3 class="small">${esc(title)}</h3><p class="muted small">${S.league?.build?.running ? 'Still crunching box scores. Check back in a minute.' : 'No games played yet.'}</p></div>`;
  const keys = ['pts', 'qbY', 'rbY', 'wrY', 'teY', 'rush', 'sacks', 'take', 'thirdPct', 'rzPct'];
  return `<div><h3 class="small">${esc(title)}</h3><div class="scroll"><table><thead><tr><th>Allowed per game</th><th class="n">Season</th><th class="n">Last 4</th><th class="n">Rank</th></tr></thead><tbody>${keys.map(k => defRow(d, k)).join('')}</tbody></table></div></div>`;
}
function tendencyBlock(A, H, L) {
  const a = L.offense?.[A.id], h = L.offense?.[H.id];
  if (!a && !h) return `<p class="muted">${L.build?.running ? 'Still crunching box scores…' : 'No games yet.'}</p>`;
  const rows = [['Pass rate', 'passRate', v => f1(v) + '%'], ['Plays per game', 'playsPg', f1], ['4th-down tries per game', 'fourthPg', f1], ['4th-down success', 'fourthPct', v => f1(v) + '%'],
    ['3rd-down success', 'thirdPct', v => f1(v) + '%'], ['Red-zone TD rate', 'rzPct', v => f1(v) + '%'], ['Points per game', 'ptsPg', f1], ['Yards per game', 'ydsPg', f1]];
  const cell = (o, k, f) => o && o[k] != null ? `${f(o[k])} <span class="muted small">${ord(o.rank?.[k] || 0)}</span>` : '–';
  return `<table><thead><tr><th></th><th class="n">${esc(A.abbreviation)}</th><th class="n">${esc(H.abbreviation)}</th></tr></thead><tbody>
  ${rows.map(([l, k, f]) => `<tr><td>${l}</td><td class="n">${cell(a, k, f)}</td><td class="n">${cell(h, k, f)}</td></tr>`).join('')}</tbody></table>
  <p class="small muted">Small number = league rank (1st = highest). A high pass rate and lots of 4th-down tries mean an aggressive play-caller.</p>`;
}
function injuryBlock(list) {
  if (!list?.length) return `<p class="muted">No injuries listed.</p>`;
  return list.map(t => `<h3 class="small" style="margin-top:8px">${esc(t.team?.displayName || t.team?.abbreviation)}</h3>${(t.injuries || []).length ? `<table><tbody>${t.injuries.map(i =>
    `<tr><td>${i.athlete?.id ? `<a href="#player-${esc(i.athlete.id)}">${esc(i.athlete.displayName)}</a>` : esc(i.athlete?.displayName)} <span class="muted small">${esc(i.athlete?.position?.abbreviation || '')}</span></td><td class="small muted">${esc(i.details?.type || i.type?.description || '')}</td><td class="n"><span class="pill ${injBad(i.status) ? 'bad' : 'warn'}">${esc(i.status)}</span></td></tr>`).join('')}</tbody></table>` : '<p class="muted small">None listed.</p>'}`).join('');
}
function lastFive(l) {
  if (!l?.length) return `<p class="muted">Not available.</p>`;
  return l.map(t => `<p style="margin:6px 0"><b>${esc(t.team?.abbreviation || t.team?.displayName)}</b> ${(t.events || []).map(e =>
    `<span class="pill ${e.gameResult === 'W' ? 'go' : e.gameResult === 'L' ? 'bad' : ''}">${esc(e.gameResult || '')} ${esc(e.atVs || '')} ${esc(e.opponent?.abbreviation || '')} ${esc(e.score || '')}</span>`).join(' ')}</p>`).join('');
}
function atsBlock(s) {
  const ats = (s.againstTheSpread || []).map(t => `<p style="margin:6px 0"><b>${esc(t.team?.abbreviation || t.team?.displayName)}</b> ${(t.records || []).map(r => `<span class="pill">${esc(r.type || r.name || r.description || 'ATS')}: ${esc(r.summary)}</span>`).join(' ')}</p>`).join('');
  return ats || `<p class="muted">Not available.</p>`;
}
function leadersBlock(Ls) {
  if (!Ls?.length) return `<p class="muted">Not available.</p>`;
  return Ls.map(t => `<h3 class="small" style="margin-top:8px">${esc(t.team?.displayName || '')}</h3><table><tbody>${(t.leaders || []).map(c => {
    const top = c.leaders?.[0]; return top ? `<tr><td class="muted small">${esc(c.displayName)}</td><td>${top.athlete?.id ? `<a href="#player-${esc(top.athlete.id)}">${esc(top.athlete.displayName)}</a>` : esc(top.athlete?.displayName)}</td><td class="n small">${esc(top.displayValue)}</td></tr>` : ''; }).join('')}</tbody></table>`).join('');
}
function newsList(arts) {
  if (!arts?.length) return `<p class="muted">No recent stories.</p>`;
  return `<ul>${arts.map(a => { const href = a.links?.web?.href || ''; return `<li>${href.startsWith('https://') ? `<a href="${esc(href)}" target="_blank" rel="noopener"><b>${esc(a.headline)}</b></a>` : `<b>${esc(a.headline)}</b>`}
    <div class="small muted">${esc(a.description || '')}${a.published ? ' · ' + esc(ago(new Date(a.published).getTime())) : ''}</div></li>`; }).join('')}</ul>`;
}

// ================= defenses tab =================
async function renderDefense() {
  view.innerHTML = `<p class="muted">${spin} Loading defenses…</p>`;
  const L = await loadLeague(true);
  let group = localStorage.getItem('pl.dg') || 'vs WRs', span = 'season', sortK = null;
  const draw = () => {
    const keys = DEF_GROUPS[group]; sortK = keys.includes(sortK) ? sortK : keys[0];
    const ds = Object.values(L.defense || {}).sort((a, b) => (a[span + 'Rank']?.[sortK] || 99) - (b[span + 'Rank']?.[sortK] || 99));
    view.innerHTML = `<h1>Defenses</h1><p class="muted">What every defense gives up per game, worked out from every box score this season. Sorted so the friendliest matchups for an offense are on top.</p>
    <div class="row">${Object.keys(DEF_GROUPS).map(g => `<button class="${g === group ? '' : 'ghost'}" data-g="${g}">${g}</button>`).join('')}
      <select id="span" aria-label="Time span"><option value="season">This season</option><option value="last4" ${span === 'last4' ? 'selected' : ''}>Last 4 games</option></select></div>
    ${ds.length ? `<div class="scroll sec"><table><thead><tr><th>#</th><th>Defense</th>${keys.map(k => `<th class="n"><button class="sort ${k === sortK ? 'on' : ''}" data-k="${k}">${esc(DM[k])}</button></th>`).join('')}</tr></thead><tbody>
      ${ds.map((d, i) => `<tr><td class="muted">${i + 1}</td><td><b>${esc(d.abbr)}</b></td>${keys.map(k => `<td class="n"><span class="pill ${tone(k, d[span + 'Rank']?.[k])}">${fmtM(k, d[span][k])}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="small muted">Green = gives up a lot (or rarely gets sacks and takeaways). Red = tough. Tap a column to sort by it.</p>` : `<p class="muted sec">${L.build?.running ? `${spin} Crunching box scores (${L.build.done}/${L.build.total}). The first run takes a minute or two.` : 'No finished games yet.'}</p>`}`;
    view.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { group = b.dataset.g; try { localStorage.setItem('pl.dg', group); } catch { } sortK = null; draw(); });
    view.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { sortK = b.dataset.k; draw(); });
    $('#span').onchange = e => { span = e.target.value; draw(); };
  };
  draw();
}

// ================= players =================
async function renderPlayers() {
  view.innerHTML = `<h1>Players</h1><p class="muted">Search any NFL player, then type the line from your sportsbook to see how often he beats it and how his matchup looks.</p>
  <div class="search"><input id="q" placeholder="Player or team, e.g. Amon-Ra St. Brown or DET" autocomplete="off" aria-label="Search players"></div>
  <div class="row" style="margin-top:10px" id="posF">${['All', 'QB', 'RB', 'WR', 'TE'].map((p, i) => `<button class="${i ? 'ghost' : ''}" data-pos="${p}">${p}</button>`).join('')}</div>
  <div class="results" id="res"><p class="muted">${spin} Loading every roster…</p></div>`;
  let pos = 'All';
  const ps = await loadPlayers();
  const draw = () => {
    const q = norm($('#q').value);
    const hits = ps.filter(p => (pos === 'All' || p.pos === pos) && (!q || norm(p.name).includes(q) || norm(p.team) === q || norm(p.teamName).includes(q))).slice(0, 40);
    $('#res').innerHTML = hits.map(p => `<button class="res" data-pid="${esc(p.id)}"><span><i class="dot" style="background:${esc(p.color || '#94a3b8')}"></i>${esc(p.name)} <span class="muted small">${esc(p.pos)} · ${esc(p.teamName)}</span></span>${p.status ? `<span class="pill ${injBad(p.status) ? 'bad' : 'warn'}">${esc(p.status)}</span>` : ''}</button>`).join('') || '<p class="muted">No match.</p>';
    $('#res').querySelectorAll('[data-pid]').forEach(b => b.onclick = () => { location.hash = 'player-' + b.dataset.pid; });
  };
  $('#q').oninput = draw;
  $('#posF').querySelectorAll('button').forEach(b => b.onclick = () => { pos = b.dataset.pos; $('#posF').querySelectorAll('button').forEach(x => x.classList.toggle('ghost', x !== b)); draw(); });
  draw(); $('#q').focus();
}

function oppDefense(D, pos) {
  const keys = [...new Set([...(POS_DEF[pos] || ['pts', 'yds']), 'pts', 'thirdPct', 'rzPct'])];
  return `<div class="scroll"><table><thead><tr><th>Allowed per game</th><th class="n">Season</th><th class="n">Last 4</th><th class="n">Rank</th></tr></thead><tbody>${keys.map(k => defRow(D, k)).join('')}</tbody></table></div>
  <p class="small muted">Last ${D.log?.length || 0} games vs this defense: ${(D.log || []).slice().reverse().map(g => `${esc(g.opp)} ${g.pts} pts`).join(' · ')}</p>`;
}
function usageBlock(u, pos) {
  if (!u?.length) return `<p class="muted">No box scores for him yet this season.</p>`;
  const share = (a, b) => b ? a / b : null;
  const pick = pos === 'QB' ? null : (pos === 'RB' || pos === 'FB') ? 'carries' : 'targets';
  const line = (rows, k, t) => { const a = rows.reduce((s, r) => s + r[k], 0), b = rows.reduce((s, r) => s + r[t], 0); return { per: a / rows.length, share: share(a, b) }; };
  const S3 = u.slice(0, 3), Sall = u;
  const c3 = line(S3, 'carries', 'teamCarries'), cA = line(Sall, 'carries', 'teamCarries'), t3 = line(S3, 'targets', 'teamTargets'), tA = line(Sall, 'targets', 'teamTargets');
  const trend = (a, b) => a.share == null || b.share == null ? '' : a.share - b.share >= 0.03 ? '<span class="pill go">rising</span>' : b.share - a.share >= 0.03 ? '<span class="pill bad">falling</span>' : '<span class="pill">steady</span>';
  return `<div class="stat">
    ${pos === 'QB' ? `<div><small>Pass attempts / game</small><span class="num">${f1(avg(Sall.map(r => r.passAtt)))}</span></div><div><small>Last 3</small><span class="num">${f1(avg(S3.map(r => r.passAtt)))}</span></div>` : ''}
    <div><small>Carries / game</small><span class="num">${f1(cA.per)}</span></div><div><small>Share of team carries</small><span class="num">${pct(cA.share)}</span><small>Last 3: ${pct(c3.share)} ${pick === 'carries' ? trend(c3, cA) : ''}</small></div>
    <div><small>Targets / game</small><span class="num">${f1(tA.per)}</span></div><div><small>Target share</small><span class="num">${pct(tA.share)}</span><small>Last 3: ${pct(t3.share)} ${pick === 'targets' ? trend(t3, tA) : ''}</small></div></div>
  <div class="scroll" style="margin-top:10px"><table><thead><tr><th>Game</th><th class="n">Carries</th><th class="n">Share</th><th class="n">Targets</th><th class="n">Share</th></tr></thead><tbody>
  ${u.slice(0, 8).map(r => `<tr><td class="small">${esc(r.opp)}</td><td class="n">${r.carries}</td><td class="n">${pct(share(r.carries, r.teamCarries))}</td><td class="n">${r.targets}</td><td class="n">${pct(share(r.targets, r.teamTargets))}</td></tr>`).join('')}</tbody></table></div>
  <p class="small muted">Share of the team's carries and targets. Rising usage is often a better sign than one big game.</p>`;
}

// ----- the core: check a line -----
function evaluate(P, stat, line, side) {
  const { LG, PREV, G, D, usage } = P.ctx;
  const rows = LG.rows.filter(r => !r.post || true).map(r => ({ r, v: statVal(LG, r, stat) })).filter(x => x.v != null);
  const vals = rows.map(x => x.v);
  const isOver = side === 'over';
  const beat = v => isOver ? v > line : v < line;
  const rate = a => line == null || !a.length ? null : a.filter(beat).length / a.length;
  const out = { rows, vals, n: vals.length, avgAll: avg(vals), avg5: avg(vals.slice(0, 5)), avg3: avg(vals.slice(0, 3)), med: null, r5: rate(vals.slice(0, 5)), r10: rate(vals.slice(0, 10)), rAll: rate(vals), sig: [] };
  const sorted = vals.slice().sort((a, b) => a - b); out.med = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
  if (line == null || !vals.length) return out;
  const S = (dir, txt) => out.sig.push({ dir: isOver ? dir : -dir, txt });   // dir is from the OVER point of view
  const last10 = vals.slice(0, 10), o10 = last10.filter(v => v > line).length;
  S(o10 / last10.length >= 0.6 ? 1 : o10 / last10.length <= 0.4 ? -1 : 0, `Went over ${line} in ${o10} of his last ${last10.length} games.`);
  const d = (out.avgAll - line) / Math.max(Math.abs(line), 1);
  S(d >= 0.1 ? 1 : d <= -0.1 ? -1 : 0, `Season average ${f1(out.avgAll)}, median ${f1(out.med)}, vs a line of ${line}.`);
  if (vals.length >= 5) { const t = (out.avg3 - out.avgAll) / Math.max(Math.abs(out.avgAll), 1); S(t >= 0.15 ? 1 : t <= -0.15 ? -1 : 0, `Last 3 games average ${f1(out.avg3)} (${t >= 0 ? '+' : ''}${Math.round(t * 100)}% vs his season).`); }
  if (G && D) {
    const k = defKeyFor(stat, P.pos), r = D.seasonRank?.[k], r4 = D.last4Rank?.[k];
    if (k && r) {
      const friendly = (k === 'sacks') ? false : true;
      const dir = friendly ? (topQ(r) ? 1 : botQ(r) ? -1 : 0) : 0;
      S(dir, `${G.opp?.abbreviation} allows ${fmtM(k, D.season[k])} (${DM[k]}) per game, ${rankWords(k, r, S_teams())} (last 4: ${fmtM(k, D.last4[k])}${r4 ? ', ' + rankWords(k, r4, S_teams()) : ''}).`);
    }
    if (statKind(stat) === 'pass' && D.seasonRank?.sacks) { const rs = D.seasonRank.sacks; S(topQ(rs) ? -1 : 0, `${G.opp?.abbreviation} pass rush: ${f1(D.season.sacks)} sacks per game (${ord(rs)} most).`); }
  }
  if (usage?.length >= 4) {
    const kind = statKind(stat);
    const pair = kind === 'rush' ? ['carries', 'teamCarries', 'carry share'] : kind === 'rec' ? ['targets', 'teamTargets', 'target share'] : null;
    if (pair) {
      const sh = rs => { const b = rs.reduce((s, r) => s + r[pair[1]], 0); return b ? rs.reduce((s, r) => s + r[pair[0]], 0) / b : null; };
      const a3 = sh(usage.slice(0, 3)), all = sh(usage);
      if (a3 != null && all != null) S(a3 - all >= 0.04 ? 1 : all - a3 >= 0.04 ? -1 : 0, `${pair[2][0].toUpperCase() + pair[2].slice(1)}: ${pct(a3)} over the last 3 games vs ${pct(all)} for the season.`);
    }
  }
  if (G) {
    const venue = LG.rows.filter(r => G.home ? r.atVs === 'vs' : r.atVs === '@').map(r => statVal(LG, r, stat)).filter(v => v != null);
    if (venue.length >= 3) { const a = avg(venue), dd = (a - line) / Math.max(Math.abs(line), 1); S(dd >= 0.1 ? 1 : dd <= -0.1 ? -1 : 0, `${G.home ? 'At home' : 'On the road'} he averages ${f1(a)} (${venue.length} games).`); }
    const vs = [...LG.rows, ...PREV.rows].filter(r => r.oppAbbr === G.opp?.abbreviation).map(r => ({ r, v: statVal(r === undefined ? LG : (LG.rows.includes(r) ? LG : PREV), r, stat) })).filter(x => x.v != null);
    if (vs.length) { const a = avg(vs.map(x => x.v)); S(vs.length >= 2 ? (a > line * 1.1 ? 1 : a < line * 0.9 ? -1 : 0) : 0, `Against ${G.opp?.abbreviation} (this season and last): ${vs.map(x => x.v).join(', ')}.`); }
    const w = G.weather, wt = num(w?.temperature ?? w?.highTemperature), wd = String(w?.displayValue || '');
    if (!G.indoor && (statKind(stat) === 'pass' || statKind(stat) === 'rec') && ((wt != null && wt <= 25) || /snow|rain|wind|storm/i.test(wd))) S(-1, `Weather: ${wt ?? ''}° ${wd}. Cold, wind or rain usually cuts passing.`);
    else if (G.indoor) S(0, 'Indoors, so weather won\'t matter.');
  }
  model(P, stat, line, side, out);
  if (P.status) out.warn = /out|reserve|^ir|suspend/i.test(P.status) ? `He's listed as ${P.status}. He may not play.` : `He's listed as ${P.status}. Check his status before kickoff.`;
  if (vals.length < 4) out.warn = (out.warn ? out.warn + ' ' : '') + `Only ${vals.length} games this season, so these numbers are a small sample.`;
  return out;
}
const S_teams = () => S.league?.teams || 32;

// ----- Parlay Lab estimate: projects his number for THIS game, then the chance it clears the line -----
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function normCdf(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
function poisCdf(k, lam) { let s = 0, term = Math.exp(-lam); for (let i = 0; i <= k; i++) { s += term; term *= lam / (i + 1); } return s; }
function sdOf(a) { if (a.length < 2) return null; const m = avg(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); }
function model(P, stat, line, side, out) {
  const { LG, G, D, usage, L } = P.ctx, vals = out.vals, kind = statKind(stat);
  if (!vals.length || line == null) return;
  if (/out|reserve|^ir|suspend/i.test(P.status || '')) { out.est = null; out.estNote = `No estimate: he's listed as ${P.status}.`; return; }
  const base = vals.length >= 5 ? 0.45 * out.avgAll + 0.35 * out.avg5 + 0.2 * out.avg3 : out.avgAll;
  const F = [];
  const k = defKeyFor(stat, P.pos);
  if (D && k && k !== 'sacks') {
    const lg = avg(Object.values(L.defense || {}).map(d => d.season?.[k]).filter(x => x != null && isFinite(x)));
    const opp = D.season.games >= 4 && D.last4?.[k] != null ? 0.6 * D.season[k] + 0.4 * D.last4[k] : D.season[k];
    if (lg > 0 && opp != null) F.push(['Matchup', clamp(1 + 0.5 * (opp / lg - 1), 0.8, 1.2), `${G.opp?.abbreviation} allows ${f1(opp)} vs a league average of ${f1(lg)}`]);
  }
  if (usage?.length >= 4 && (kind === 'rush' || kind === 'rec')) {
    const [a, b] = kind === 'rush' ? ['carries', 'teamCarries'] : ['targets', 'teamTargets'];
    const sh = rs => { const t = rs.reduce((s, r) => s + r[b], 0); return t ? rs.reduce((s, r) => s + r[a], 0) / t : null; };
    const s3 = sh(usage.slice(0, 3)), sA = sh(usage);
    if (s3 && sA) F.push(['Usage trend', clamp(1 + 0.5 * (s3 / sA - 1), 0.85, 1.15), `${kind === 'rush' ? 'carry' : 'target'} share ${pct(s3)} lately vs ${pct(sA)}`]);
  }
  if (G) {
    const venue = LG.rows.filter(r => G.home ? r.atVs === 'vs' : r.atVs === '@').map(r => statVal(LG, r, stat)).filter(v => v != null);
    if (venue.length >= 3 && out.avgAll > 0) F.push([G.home ? 'Home game' : 'Road game', clamp(1 + 0.3 * (avg(venue) / out.avgAll - 1), 0.93, 1.07), `he averages ${f1(avg(venue))} ${G.home ? 'at home' : 'on the road'}`]);
    const wt = num(G.weather?.temperature ?? G.weather?.highTemperature), wd = String(G.weather?.displayValue || '');
    if (!G.indoor && (kind === 'pass' || kind === 'rec') && ((wt != null && wt <= 25) || /snow|rain|wind|storm/i.test(wd))) F.push(['Weather', 0.93, `${wt ?? ''}° ${wd}`]);
  }
  if (/doubtful/i.test(P.status || '')) F.push(['Injury', 0.8, `listed Doubtful`]);
  else if (/questionable/i.test(P.status || '')) F.push(['Injury', 0.95, `listed Questionable`]);
  const mu = Math.max(0.01, base * F.reduce((p, f) => p * f[1], 1));
  const count = /Touchdowns|interceptions|^@td$/.test(stat);
  let pOver;
  if (count) pOver = 1 - poisCdf(Math.floor(line), mu);
  else { const sd = Math.max(sdOf(vals) || 0, 0.3 * mu, 0.8); pOver = 1 - normCdf((line - mu) / sd); }
  const overs = vals.filter(v => v > line).length, emp = (overs + 1) / (vals.length + 2);
  const p = clamp(0.65 * pOver + 0.35 * emp, 0.03, 0.97);
  out.proj = mu; out.base = base; out.factors = F; out.est = side === 'over' ? p : 1 - p;
}

function checkBlock(P, stat, line, side, oddsTxt) {
  const E = evaluate(P, stat, line, side);
  if (!E.n) return '<p class="muted">No games with this stat yet.</p>';
  const odds = num(oddsTxt), validOdds = odds != null && Math.abs(odds) >= 100;
  const implied = validOdds ? 1 / toDec(odds) : null;
  const sideW = side === 'over' ? 'Over' : 'Under';
  const last = E.rows.slice(0, 10).reverse(), max = Math.max(...last.map(x => x.v), line || 0, 1);
  const bars = `<div class="bars">${line != null ? `<div class="ln" style="bottom:${(line / max) * 100}%"></div>` : ''}
    ${last.map((x, i) => `<div class="b" style="height:${Math.max(2, (x.v / max) * 100)}%;animation-delay:${(i * 0.06).toFixed(2)}s;background:${line == null ? 'var(--team-l)' : (side === 'over' ? x.v > line : x.v < line) ? 'linear-gradient(180deg, var(--team-l), var(--team))' : '#e2e8f0'}"><span>${esc(x.v)}</span></div>`).join('')}</div>
    <div class="blabels">${last.map(x => `<span>${esc(x.r.opp)}</span>`).join('')}</div>`;
  if (line == null) return `<p class="muted" style="margin:16px 0 8px">Type the line from your sportsbook to get his hit chance.</p>
    <div class="stat"><div><small>Season avg</small><span class="num">${f1(E.avgAll)}</span></div><div><small>Last 5 avg</small><span class="num">${f1(E.avg5)}</span></div><div><small>Median</small><span class="num">${f1(E.med)}</span></div></div><div class="sec">${bars}</div>`;
  const est = E.est;
  let vCls = 'mid', vTxt;
  if (est == null) { vCls = 'bad'; vTxt = E.estNote || 'No estimate for this one.'; }
  else if (implied != null) {
    const edge = est - implied;
    vCls = edge >= 0.03 ? 'go' : edge <= -0.03 ? 'bad' : 'mid';
    vTxt = `${vCls === 'go' ? 'Good look' : vCls === 'bad' ? 'Skip it' : 'Close call'}: odds of ${fmtA(odds)} need ${pct(implied, 1)}. Our estimate is ${Math.abs(edge * 100).toFixed(1)} points ${edge >= 0 ? 'better' : 'worse'}.`;
  } else {
    vCls = est >= 0.55 ? 'go' : est <= 0.45 ? 'bad' : 'mid';
    vTxt = `${vCls === 'go' ? `Leans ${sideW.toLowerCase()}` : vCls === 'bad' ? 'Leans the other way' : 'Close to a coin flip'}. Add the odds to see if the price is worth it.`;
  }
  const shown = est ?? E.r10;
  const lab = STATS.find(s => s[0] === stat)?.[1]?.toLowerCase() || '';
  return `<div class="result">
      <div class="ringbox"><svg viewBox="0 0 210 210" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--team-l)"></stop><stop offset="1" style="stop-color:var(--team)"></stop></linearGradient></defs>
        <circle cx="105" cy="105" r="90" fill="none" stroke="#edf1f6" stroke-width="16"></circle>
        <circle class="arc" cx="105" cy="105" r="90" fill="none" stroke="url(#rg)" stroke-width="16" stroke-linecap="round" stroke-dasharray="565" stroke-dashoffset="${Math.round(565 * (1 - (shown ?? 0)))}"></circle></svg>
        <div class="mid"><b>${pct(shown)}</b><small>${est != null ? `chance ${sideW.toLowerCase()} hits` : `hit rate, last ${Math.min(10, E.n)}`}</small></div></div>
      <div style="display:grid;gap:12px">
        <div class="verdict ${vCls}">${esc(vTxt)}</div>
        <div class="stat"><div><small>Hit last ${Math.min(10, E.n)}</small><span class="num">${E.rows.slice(0, 10).filter(x => side === 'over' ? x.v > line : x.v < line).length} of ${Math.min(10, E.n)}</span></div>
          <div><small>Season avg</small><span class="num">${f1(E.avgAll)}</span></div><div><small>Last 5 avg</small><span class="num">${f1(E.avg5)}</span></div><div><small>Hit this season</small><span class="num">${pct(E.rAll)}</span></div></div>
        ${bars}
      </div></div>
    ${est != null ? `<details class="how"><summary>How this number is worked out</summary><ul>
      <li>Starting point: <b>${f1(E.base)}</b> ${esc(lab)}, a blend of his season (45%), last 5 (35%) and last 3 (20%) games.</li>
      ${E.factors.map(f => `<li>${esc(f[0])}: × ${f[1].toFixed(2)} (${esc(f[2])})</li>`).join('')}
      <li>Projection for this game: <b>${f1(E.proj)}</b>. The chance of clearing ${esc(line)} mixes how much his games usually swing with how often he has actually cleared it.</li>
      <li>News isn't scored automatically; injury status is. Read his headlines below.</li></ul></details>` : ''}
    <h3 class="sec" style="margin-bottom:4px">Why: ${E.sig.filter(s => s.dir > 0).length} for, ${E.sig.filter(s => s.dir < 0).length} against</h3>
    <ul class="sig">${E.sig.map(s => `<li class="${s.dir > 0 ? 'up' : s.dir < 0 ? 'dn' : ''}"><i>${s.dir > 0 ? '+' : s.dir < 0 ? '–' : '•'}</i><span>${esc(s.txt)}</span></li>`).join('')}</ul>
    ${E.warn ? `<p class="verdict mid">${esc(E.warn)}</p>` : ''}
    <button class="addbtn" id="addLeg">Add ${esc(P.name)} ${sideW.toLowerCase()} ${esc(line)} to my parlay</button>`;
}
function bindAdd(P, side) {
  const b = $('#addLeg'); if (!b) return;
  b.onclick = () => {
    const stat = $('#cs').value, line = num($('#cl').value), E = evaluate(P, stat, line, side);
    const leg = { id: Date.now(), pid: P.id, name: P.name, team: P.teamAbbr, opp: P.ctx.G?.opp?.abbreviation || '', gameId: P.ctx.G?.ev?.id || '',
      stat, statLabel: STATS.find(s => s[0] === stat)?.[1] || stat, line, side, odds: $('#co').value || '', r10: E.r10, rAll: E.rAll, n: E.n, est: E.est,
      pro: E.sig.filter(s => s.dir > 0).length, con: E.sig.filter(s => s.dir < 0).length, at: Date.now() };
    slip.push(leg); saveSlip(); b.textContent = 'Added ✓'; b.disabled = true;
  };
}
function splitsBlock(P, stat) {
  const { LG, PREV, G } = P.ctx;
  const vals = rs => rs.map(r => statVal(LG, r, stat)).filter(v => v != null);
  const rows = [['Last 3', LG.rows.slice(0, 3)], ['Last 5', LG.rows.slice(0, 5)], ['Last 10', LG.rows.slice(0, 10)], ['Season', LG.rows],
    ['Home', LG.rows.filter(r => r.atVs === 'vs')], ['Away', LG.rows.filter(r => r.atVs === '@')], ['In wins', LG.rows.filter(r => r.wl === 'W')], ['In losses', LG.rows.filter(r => r.wl === 'L')]];
  const prevVals = PREV.rows.map(r => statVal(PREV, r, stat)).filter(v => v != null);
  const vsOpp = G ? [...LG.rows.filter(r => r.oppAbbr === G.opp?.abbreviation).map(r => statVal(LG, r, stat)), ...PREV.rows.filter(r => r.oppAbbr === G.opp?.abbreviation).map(r => statVal(PREV, r, stat))].filter(v => v != null) : [];
  const line = (lab, v) => `<tr><td>${lab}</td><td class="n">${v.length}</td><td class="n">${f1(avg(v))}</td><td class="n">${v.length ? Math.min(...v) : '–'}</td><td class="n">${v.length ? Math.max(...v) : '–'}</td></tr>`;
  return `<div class="scroll"><table><thead><tr><th></th><th class="n">Games</th><th class="n">Average</th><th class="n">Low</th><th class="n">High</th></tr></thead><tbody>
    ${rows.map(([l, r]) => line(l, vals(r))).join('')}${G ? line(`vs ${esc(G.opp?.abbreviation)} (2 seasons)`, vsOpp) : ''}${prevVals.length ? line('Last season', prevVals) : ''}</tbody></table></div>`;
}
function logTable(L) {
  if (!L.rows.length) return '<p class="muted">No games logged this season.</p>';
  return `<div class="scroll"><table><thead><tr><th>Date</th><th>Opp</th><th>Result</th>${L.labels.map(l => `<th class="n">${esc(l)}</th>`).join('')}</tr></thead><tbody>
  ${L.rows.map(r => `<tr><td class="small">${esc(r.date ? new Date(r.date).toLocaleDateString([], { month: 'numeric', day: 'numeric' }) : '')}</td><td>${esc(r.opp)}</td><td class="small">${esc(r.res)}</td>${r.stats.map(s => `<td class="n">${esc(s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function splitTable(ov) {
  const st = ov?.statistics; if (!st?.splits?.length) return '';
  return `<section class="sec card"><h3>Season and career</h3><div class="scroll"><table><thead><tr><th></th>${(st.labels || []).map(l => `<th class="n">${esc(l)}</th>`).join('')}</tr></thead><tbody>
  ${st.splits.map(s => `<tr><td>${esc(s.displayName)}</td>${(s.stats || []).map(v => `<td class="n">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}

// ================= news + injuries =================
async function renderNews() {
  view.innerHTML = `<p class="muted">${spin} Loading news and the injury report…</p>`;
  const [nw, inj] = await Promise.all([loadNews(true), api('/api/injuries').then(j => j.data).catch(() => null)]);
  view.innerHTML = `<h1>News &amp; injuries</h1><p class="muted small">Updates every minute while this page is open.</p>
  <div class="two sec"><section class="card news"><h3>Latest NFL news</h3>${newsList((nw.articles || []).slice(0, 30))}</section>
  <section class="card"><div class="row between"><h3>League injury report</h3><input id="iq" placeholder="Filter team or player" style="max-width:220px" aria-label="Filter injuries"></div><div id="inj"></div></section></div>`;
  const draw = () => {
    const q = norm($('#iq').value);
    const teams = (inj?.injuries || []).map(t => ({ name: t.displayName, list: (t.injuries || []).filter(i => !q || norm(t.displayName).includes(q) || norm(i.athlete?.displayName).includes(q)) })).filter(t => t.list.length);
    $('#inj').innerHTML = teams.length ? teams.map(t => `<h3 class="small" style="margin-top:12px">${esc(t.name)}</h3><table><tbody>${t.list.map(i => `<tr><td>${i.athlete?.id ? `<a href="#player-${esc(i.athlete.id)}">${esc(i.athlete.displayName)}</a>` : esc(i.athlete?.displayName)} <span class="small muted">${esc(i.athlete?.position?.abbreviation || '')}</span><div class="small muted">${esc(i.shortComment || '')}</div></td><td class="n"><span class="pill ${injBad(i.status) ? 'bad' : 'warn'}">${esc(i.status)}</span></td></tr>`).join('')}</tbody></table>`).join('') : '<p class="muted">Nothing matches.</p>';
  };
  $('#iq').oninput = draw; draw();
}

// ================= parlay =================
function legHit(l) { return l.side === 'over' ? 'Over' : 'Under'; }
function renderSlip() {
  const stake = num(localStorage.getItem('pl.stake')) || 10;
  if (!slip.length) {
    view.innerHTML = `<h1>My parlay</h1><p class="muted">Empty. Open a player, type a line under "Check a line", and tap "Add to my parlay". You can also add a team bet below.</p>${customForm()}`;
    bindCustom(); return;
  }
  const withOdds = slip.filter(l => Math.abs(num(l.odds) || 0) >= 100);
  const allOdds = withOdds.length === slip.length;
  const dec = allOdds ? slip.reduce((p, l) => p * toDec(num(l.odds)), 1) : null;
  const playerLegs = slip.filter(l => l.pid);
  const hist = playerLegs.length === slip.length && playerLegs.every(l => l.rAll != null) ? slip.reduce((p, l) => p * l.rAll, 1) : null;
  const weakest = playerLegs.slice().sort((a, b) => (a.est ?? a.rAll ?? 1) - (b.est ?? b.rAll ?? 1))[0];
  const estLegs = playerLegs.filter(l => l.est != null), estAll = estLegs.length ? estLegs.reduce((p, l) => p * l.est, 1) : null;
  const estLab = estLegs.length === slip.length ? 'Parlay Lab estimate, all hit' : `Estimate, ${estLegs.length} player leg${estLegs.length > 1 ? 's' : ''} only`;
  const games = {}; slip.forEach(l => { if (l.gameId) games[l.gameId] = (games[l.gameId] || 0) + 1; });
  const sgp = Object.values(games).some(x => x > 1);
  view.innerHTML = `<h1>My parlay · ${slip.length} leg${slip.length > 1 ? 's' : ''}</h1>
  <div class="two sec"><section class="card">${slip.map((l, i) => `<div class="leg">
      <div>${l.pid ? `<a href="#player-${esc(l.pid)}"><b>${esc(l.name)}</b></a> ${legHit(l)} ${esc(l.line)} ${esc(l.statLabel)}
        <div class="small muted">${esc(l.team)}${l.opp ? ' vs ' + esc(l.opp) : ''} · <b>estimate ${pct(l.est)}</b> · hit ${pct(l.rAll)} this season (${l.n} games), ${pct(l.r10)} last 10 · matchup ${l.pro} for, ${l.con} against</div>` :
        `<b>${esc(l.name)}</b><div class="small muted">Team or other bet</div>`}</div>
      <input class="oddsIn" data-i="${i}" value="${esc(l.odds)}" placeholder="Odds" aria-label="Odds for this leg" inputmode="numeric" maxlength="6">
      <button class="x" data-rm="${i}" aria-label="Remove leg">✕</button></div>`).join('')}
    <p class="row" style="margin-top:12px"><button class="ghost" id="clr">Clear all</button></p>${customForm()}</section>
  <section class="card"><h3>Payout</h3><label class="small muted">Stake ($)<br><input id="stk" type="number" min="1" step="1" value="${stake}" style="width:140px"></label>
    ${dec ? `<p class="muted small" style="margin:14px 0 4px">Parlay odds</p><div class="big">${esc(fmtA(toAm(dec)))}</div><p>Pays <b id="pay">${money(stake * dec)}</b> total (<span id="prof">${money(stake * dec - stake)}</span> profit)</p>
      <div class="stat"><div><small>${estLab}</small><span class="num ${estAll != null && estLegs.length === slip.length ? (estAll >= 1 / dec ? 'hit' : 'miss') : ''}">${pct(estAll, 1)}</span></div><div><small>Odds need</small><span class="num">${pct(1 / dec, 1)}</span></div><div><small>All hit together, this season</small><span class="num">${pct(hist, 1)}</span></div></div>`
      : `<p class="muted" style="margin-top:14px">Type the odds for every leg (like -115 or +140) to see the payout. ${withOdds.length}/${slip.length} entered.</p>
      <div class="stat">${estAll != null ? `<div><small>${estLab}</small><span class="num">${pct(estAll, 1)}</span></div>` : ''}${hist != null ? `<div><small>All hit together, this season</small><span class="num">${pct(hist, 1)}</span></div>` : ''}</div>`}
    <ul class="small" style="margin-top:14px">
      ${weakest && slip.length > 1 ? `<li><b>Weakest leg:</b> ${esc(weakest.name)} ${legHit(weakest)} ${esc(weakest.line)} (estimate ${pct(weakest.est)}).</li>` : ''}
      ${sgp ? '<li><b>Same-game legs:</b> your sportsbook prices these as a same-game parlay, so the real odds will be lower than multiplying them.</li>' : ''}
      <li>The all-hit numbers multiply each leg's chance, treating the legs as unrelated. Every leg you add makes the parlay much less likely to hit.</li>
    </ul></section></div>`;
  view.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { slip.splice(+b.dataset.rm, 1); saveSlip(); renderSlip(); });
  view.querySelectorAll('.oddsIn').forEach(inp => inp.onchange = () => { slip[+inp.dataset.i].odds = inp.value.trim(); saveSlip(); renderSlip(); });
  $('#clr').onclick = () => { slip = []; saveSlip(); renderSlip(); };
  $('#stk').oninput = e => { try { localStorage.setItem('pl.stake', e.target.value); } catch { } const s = num(e.target.value) || 0; if (dec && $('#pay')) { $('#pay').textContent = money(s * dec); $('#prof').textContent = money(s * dec - s); } };
  bindCustom();
}
function customForm() {
  return `<details class="sec"><summary class="small" style="cursor:pointer">Add a team bet (moneyline, spread, total)</summary>
    <div class="row" style="margin-top:8px"><input id="cuName" placeholder="e.g. Lions -3.5" style="flex:1"><input id="cuOdds" placeholder="-110" style="width:100px" inputmode="numeric" maxlength="6"><button id="cuAdd">Add</button></div></details>`;
}
function bindCustom() {
  const b = $('#cuAdd'); if (!b) return;
  b.onclick = () => { const name = $('#cuName').value.trim(); if (!name) return; slip.push({ id: Date.now(), name, odds: $('#cuOdds').value.trim(), at: Date.now() }); saveSlip(); renderSlip(); };
}

// ================= router =================
async function route() {
  const h = location.hash.replace('#', '') || 'home';
  try {
    let vid = localStorage.getItem('pl.vid');
    if (!vid) { vid = Math.random().toString(36).slice(2, 12); localStorage.setItem('pl.vid', vid); }
    fetch('/api/hit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: vid, p: h }), keepalive: true }).catch(() => { });
  } catch { }
  const tab = h.startsWith('game') ? 'games' : h.startsWith('player') ? 'players' : h;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  const hero = h === 'home' || h.startsWith('player-');
  document.body.classList.toggle('over', hero); view.classList.toggle('wrap', !hero);
  if (!h.startsWith('player-')) resetTheme();
  banner('');
  try {
    if (h.startsWith('game-')) await renderGame(h.slice(5));
    else if (h.startsWith('player-')) await renderPlayer(h.slice(7));
    else if (h === 'games') await renderGames();
    else if (h === 'players') await renderPlayers();
    else if (h === 'defense') await renderDefense();
    else if (h === 'news') await renderNews();
    else if (h === 'slip') renderSlip();
    else await renderHome();
    window.scrollTo(0, 0);
  } catch (e) {
    document.body.classList.remove('over'); view.classList.add('wrap');
    view.innerHTML = `<p class="miss">${esc(e.message)}</p><p class="muted">Check your internet connection, and make sure Parlay Lab is still running.</p>`;
  }
}
window.addEventListener('hashchange', () => { lastUpdate = Date.now(); route(); });

// ================= auto refresh: every page stays current without losing what you typed =================
let lastUpdate = Date.now(), lastTyped = 0, refreshing = false, refreshErr = false;
document.addEventListener('input', () => { lastTyped = Date.now(); });
const anyLive = () => (S.games?.events || []).some(e => e.competitions?.[0]?.status?.type?.state === 'in');
function everyMs(h) {
  if (h === 'home') return 120000;
  if (h.startsWith('game-') || h === 'games') return anyLive() ? 30000 : 60000;
  if (h === 'news') return 60000;
  if (h.startsWith('player-')) return anyLive() ? 60000 : 120000;
  if (h === 'defense') return 300000;
  return 0;                                    // player search and parlay don't need it
}
function keepState() {
  const vals = {}; view.querySelectorAll('input[id],select[id]').forEach(el => { vals[el.id] = el.value; });
  return { vals, side: $('#side .on')?.dataset.s, open: [...view.querySelectorAll('details')].map(d => d.open), y: window.scrollY, focus: document.activeElement?.id };
}
function restoreState(k) {
  for (const [id, v] of Object.entries(k.vals)) { const el = document.getElementById(id); if (el && el.value !== v) el.value = v; }
  if (k.side && k.side !== 'over') $(`#side [data-s="${k.side}"]`)?.click();
  for (const id of ['cl', 'iq', 'q']) { const el = document.getElementById(id); if (el?.oninput && el.value) el.oninput(); }
  for (const id of ['ss']) document.getElementById(id)?.onchange?.();
  view.querySelectorAll('details').forEach((d, i) => { if (k.open[i]) d.open = true; });
  window.scrollTo(0, k.y);
  if (k.focus) document.getElementById(k.focus)?.focus({ preventScroll: true });
}
async function refresh(force) {
  const h = location.hash.replace('#', '') || 'home', every = everyMs(h);
  if (refreshing || document.hidden || (!every && !force)) return;
  if (!force && Date.now() - lastUpdate < every) return;
  if (Date.now() - lastTyped < 15000) return;          // never refresh while you're typing
  refreshing = true;
  const k = keepState();
  try {
    S.games = null; S.news = null;
    await loadLeague(true).catch(() => { });
    if (h.startsWith('game-')) await renderGame(h.slice(5));
    else if (h.startsWith('player-')) await renderPlayer(h.slice(7));
    else if (h === 'defense') await renderDefense();
    else if (h === 'news') await renderNews();
    else if (h === 'games') await renderGames();
    else if (h === 'home') await renderHome();
    restoreState(k); refreshErr = false;
  } catch { refreshErr = true; }                        // keep showing the last good data
  lastUpdate = Date.now(); refreshing = false; stamp();
}
function stamp() {
  const L = S.league, el = $('#dbStatus'); if (!el) return;
  const crunch = L?.build?.running ? `${spin} Crunching box scores ${L.build.done}/${L.build.total || '…'}` : L ? `${L.games} games crunched` : '';
  el.innerHTML = `${crunch}${crunch ? ' · ' : ''}${refreshErr ? '<span class="miss">Can\'t reach ESPN, retrying</span>' : `Updated ${ago(lastUpdate)}`}${anyLive() ? ' · <span class="pill bad">LIVE</span>' : ''}`;
}
setInterval(() => { refresh(false); stamp(); }, 15000);
setInterval(() => { if (S.league?.build?.running && !document.hidden) loadLeague(true).catch(() => { }); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastUpdate > 20000) refresh(true); });
window.addEventListener('focus', () => { if (Date.now() - lastUpdate > 20000) refresh(true); });

saveSlip();
loadLeague().catch(() => { });
route();
}
