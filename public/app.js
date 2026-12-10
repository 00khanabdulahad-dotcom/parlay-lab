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
function defRow(d, k, span = 'season') {
  const r = d?.[span + 'Rank']?.[k];
  return `<tr><td>${esc(DM[k])}</td><td class="n">${fmtM(k, d?.season?.[k])}</td><td class="n">${fmtM(k, d?.last4?.[k])}</td><td class="n"><span class="pill ${tone(k, d?.seasonRank?.[k])}">${esc(rankWords(k, d?.seasonRank?.[k], S.league?.teams || 32))}</span></td></tr>`;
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
  const g = await loadGames(true); loadLeague().catch(() => { });
  const weekNo = g.week?.number || S.week || '';
  const events = (g.events || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  const opts = Array.from({ length: 18 }, (_, i) => `<option value="${i + 1}" ${String(i + 1) === String(weekNo) ? 'selected' : ''}>Week ${i + 1}</option>`).join('');
  view.innerHTML = `<div class="row between"><h1>Week ${esc(weekNo)}</h1><select id="week" aria-label="Week">${opts}</select></div>
  <p class="muted">Tap a game for injuries, defense matchups, coaching tendencies and news. Scores update every minute.</p>
  <div class="grid">${events.map(gameCard).join('') || '<p class="muted">No games this week.</p>'}</div>`;
  $('#week').onchange = e => { S.week = e.target.value; renderGames(); };
  view.querySelectorAll('[data-game]').forEach(el => { el.onclick = () => { location.hash = 'game-' + el.dataset.game; }; el.onkeydown = e => { if (e.key === 'Enter') el.onclick(); }; });
}
function gameCard(ev) {
  const { c, home, away } = parts(ev);
  const st = c.status?.type || ev.status?.type || {}, live = st.state === 'in', done = st.state === 'post';
  const t = x => `<div class="team">${img(x.team?.logo)}<span>${esc(x.team?.displayName)} <span class="rec">${esc(x.records?.[0]?.summary || '')}</span></span></div><div class="score">${live || done ? esc(x.score) : ''}</div>`;
  const o = c.odds?.[0];
  return `<article class="card click" data-game="${esc(ev.id)}" tabindex="0" role="link">
    <div class="row between small muted"><span>${live ? '<span class="pill bad">LIVE</span> ' : ''}${esc(live || done ? st.shortDetail : kick(ev.date))}</span><span>${esc(weatherTxt(ev, c))}</span></div>
    <div class="match">${t(away)}${t(home)}</div>
    ${o ? `<p class="small muted" style="margin:10px 0 0">Line: ${esc(o.details || '')}${o.overUnder ? ' · O/U ' + esc(o.overUnder) : ''}</p>` : ''}</article>`;
}

// ================= single game =================
async function renderGame(id) {
  view.innerHTML = `<p class="muted">${spin} Loading matchup…</p>`;
  const [sj, L] = await Promise.all([api('/api/game?id=' + encodeURIComponent(id)), loadLeague(), loadGames(false).catch(() => null)]);
  const s = sj.data, comp = s.header?.competitions?.[0] || {};
  const home = comp.competitors?.find(c => c.homeAway === 'home') || {}, away = comp.competitors?.find(c => c.homeAway === 'away') || {};
  const ev = (S.games?.events || []).find(e => String(e.id) === String(id));
  const pr = s.predictor, hp = num(pr?.homeTeam?.gameProjection), ap = num(pr?.awayTeam?.gameProjection);
  const w = s.gameInfo?.weather, venue = s.gameInfo?.venue;
  const logo = t => t.team?.logos?.[0]?.href || t.team?.logo;
  const line = s.pickcenter?.[0];
  const A = away.team || {}, H = home.team || {};
  view.innerHTML = `<p><a href="#games" class="muted">← All games</a></p>
  <section class="card"><div class="hero">
    <div class="side">${img(logo(away))}<div><h2>${esc(A.displayName)}</h2><span class="muted">${esc(away.record?.[0]?.displayValue || away.record?.[0]?.summary || '')} · away</span></div></div>
    <div class="vs muted">@<br><span class="small">${esc(comp.status?.type?.shortDetail || kick(comp.date))}</span></div>
    <div class="side r"><div><h2>${esc(H.displayName)}</h2><span class="muted">${esc(home.record?.[0]?.displayValue || home.record?.[0]?.summary || '')} · home</span></div>${img(logo(home))}</div></div>
    ${hp != null ? `<div class="wp"><i style="width:${ap}%;background:#5b6b7c"></i><i style="width:${hp}%;background:var(--go)"></i></div>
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
    $('#res').innerHTML = hits.map(p => `<button class="res" data-pid="${esc(p.id)}"><span>${esc(p.name)} <span class="muted small">${esc(p.pos)} · ${esc(p.teamName)}</span></span>${p.status ? `<span class="pill ${injBad(p.status) ? 'bad' : 'warn'}">${esc(p.status)}</span>` : ''}</button>`).join('') || '<p class="muted">No match.</p>';
    $('#res').querySelectorAll('[data-pid]').forEach(b => b.onclick = () => { location.hash = 'player-' + b.dataset.pid; });
  };
  $('#q').oninput = draw;
  $('#posF').querySelectorAll('button').forEach(b => b.onclick = () => { pos = b.dataset.pos; $('#posF').querySelectorAll('button').forEach(x => x.classList.toggle('ghost', x !== b)); draw(); });
  draw(); $('#q').focus();
}

async function renderPlayer(id) {
  view.innerHTML = `<p class="muted">${spin} Loading player…</p>`;
  const [pj, ps, L] = await Promise.all([api('/api/player?id=' + encodeURIComponent(id)), loadPlayers().catch(() => []), loadLeague(), loadGames(false).catch(() => null)]);
  const { bio, gamelog, prevlog, overview, usage } = pj.data;
  const me = ps.find(p => String(p.id) === String(id)) || {};
  const P = { id, name: bio?.displayName || me.name || 'Player', pos: bio?.position?.abbreviation || me.pos || '', teamId: String(bio?.team?.id || me.teamId || ''),
    teamName: bio?.team?.displayName || me.teamName || '', teamAbbr: bio?.team?.abbreviation || me.team || '', inj: bio?.injuries?.[0] };
  P.status = P.inj?.status || me.status || '';
  const LG = parseLog(gamelog), PREV = parseLog(prevlog);
  // this week's game
  const ev = (S.games?.events || []).find(e => e.competitions?.[0]?.competitors?.some(c => String(c.team?.id) === P.teamId));
  const G = ev ? (() => { const { c, home, away } = parts(ev); const mine = String(home.team?.id) === P.teamId; const opp = mine ? away : home;
    return { ev, c, home: mine, opp: opp.team, oppId: String(opp.team?.id), weather: ev.weather, indoor: !!c.venue?.indoor, started: (c.status?.type?.state || 'pre') !== 'pre' }; })() : null;
  const D = G ? L.defense?.[G.oppId] : null;
  const choices = STATS.filter(([k]) => hasStat(LG, k));
  P.ctx = { LG, PREV, G, D, usage, L };
  const def = choices.find(([k]) => k === ({ QB: 'passingYards', RB: 'rushingYards', WR: 'receivingYards', TE: 'receivingYards' }[P.pos])) || choices[0];
  view.innerHTML = `<p><a href="#players" class="muted">← All players</a></p>
  <section class="card"><div class="row between"><div class="row">${img(bio?.headshot?.href, 'head')}
    <div><h1>${esc(P.name)}</h1><span class="muted">${esc(P.pos)} · ${esc(P.teamName)}${bio?.age ? ' · age ' + esc(bio.age) : ''}${bio?.experience?.years != null ? ' · ' + esc(bio.experience.years) + ' yr exp' : ''}</span></div></div>
    ${P.status ? `<span class="pill ${injBad(P.status) ? 'bad' : 'warn'}">${esc(P.status)}${P.inj?.type?.description ? ' · ' + esc(P.inj.type.description) : ''}</span>` : '<span class="pill go">No injury listed</span>'}</div>
    <p class="small muted" style="margin:10px 0 0">${G ? `This week: ${G.home ? 'vs' : '@'} <b>${esc(G.opp?.displayName)}</b> · <a href="#game-${esc(G.ev.id)}">${esc(kick(G.ev.date))}</a> · ${esc(weatherTxt(G.ev, G.c) || 'weather not posted yet')}` : 'No game found this week (bye week, or the schedule isn\'t out yet).'}</p></section>

  <section class="sec card hl"><h2>Check a line</h2><p class="muted small">Type the line and odds from your sportsbook app.</p>
    ${choices.length ? `<div class="form">
      <label>Stat<select id="cs">${choices.map(([k, l]) => `<option value="${k}" ${k === def[0] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Line<input id="cl" type="number" step="0.5" inputmode="decimal" placeholder="e.g. 64.5"></label>
      <label>Pick<span class="seg" id="side"><button type="button" class="on" data-s="over">Over</button><button type="button" data-s="under">Under</button></span></label>
      <label>Odds (optional)<input id="co" type="text" inputmode="numeric" placeholder="-115" maxlength="6"></label></div>
      <div id="check" style="margin-top:14px"></div>` : '<p class="muted">No games played yet this season, so there is nothing to check against.</p>'}</section>

  <div class="two sec">
    <section class="card"><h3>${G ? `${esc(G.opp?.abbreviation)} defense vs ${esc(P.pos || 'his position')}` : 'Opponent defense'}</h3>${G ? (D ? oppDefense(D, P.pos) : `<p class="muted">${L.build?.running ? 'Still crunching box scores…' : 'No data yet.'}</p>`) : '<p class="muted">No game this week.</p>'}</section>
    <section class="card"><h3>Usage</h3>${usageBlock(usage, P.pos)}</section>
  </div>
  <section class="sec card"><h3>Splits</h3><div class="row"><select id="ss" aria-label="Stat for splits">${choices.map(([k, l]) => `<option value="${k}" ${k === def?.[0] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div><div id="splits"></div></section>
  <section class="sec card"><h3>Game log this season</h3>${logTable(LG)}</section>
  ${splitTable(overview)}
  <section class="sec card news"><h3>Latest on ${esc(P.name)}</h3><div id="pnews">${spin}</div></section>`;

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
    const last = norm(P.name.split(' ').slice(-1)[0]), first = P.name.split(' ')[0];
    const more = (nw.articles || []).filter(a => norm(a.headline + ' ' + a.description).includes(last) && (a.headline + ' ' + a.description).includes(first));
    if ($('#pnews')) $('#pnews').innerHTML = newsList([...arts, ...more].slice(0, 8));
  }).catch(() => { if ($('#pnews')) $('#pnews').innerHTML = newsList(arts); });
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
  <div class="scroll" style="margin-top:10px"><table><thead><tr><th>Game</th><th class="n">Carries</th><th class="n">Team</th><th class="n">Share</th><th class="n">Targets</th><th class="n">Team</th><th class="n">Share</th></tr></thead><tbody>
  ${u.slice(0, 8).map(r => `<tr><td class="small">${esc(new Date(r.date).toLocaleDateString([], { month: 'numeric', day: 'numeric' }))} ${esc(r.opp)}</td><td class="n">${r.carries}</td><td class="n muted">${r.teamCarries}</td><td class="n">${pct(share(r.carries, r.teamCarries))}</td><td class="n">${r.targets}</td><td class="n muted">${r.teamTargets}</td><td class="n">${pct(share(r.targets, r.teamTargets))}</td></tr>`).join('')}</tbody></table></div>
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
  const pro = E.sig.filter(s => s.dir > 0).length, con = E.sig.filter(s => s.dir < 0).length;
  const sideW = side === 'over' ? 'Over' : 'Under';
  const last = E.rows.slice(0, 12).reverse(), max = Math.max(...last.map(x => x.v), line || 0, 1);
  return `${line == null ? '<p class="muted">Type the line to see hit rates and the matchup check.</p>' : `
    ${estBlock(E, sideW, line, implied, stat)}
    <div class="verdict"><div><small>${sideW} ${esc(line)} hit</small><span class="big">${pct(E.r10)}</span><small>last ${Math.min(10, E.n)} games</small></div>
      <div class="stat grow"><div><small>Last 5</small><span class="num">${pct(E.r5)}</span></div><div><small>Season</small><span class="num">${pct(E.rAll)}</span></div>
      <div><small>Season avg</small><span class="num">${f1(E.avgAll)}</span></div><div><small>Median</small><span class="num">${f1(E.med)}</span></div>
      <div><small>Last 5 avg</small><span class="num">${f1(E.avg5)}</span></div>${implied != null ? `<div><small>Odds imply</small><span class="num">${pct(implied, 1)}</span></div>` : ''}</div></div>
    ${implied != null && E.r10 != null ? `<p class="small">The odds ${esc(fmtA(odds))} need it to hit <b>${pct(implied, 1)}</b> of the time to break even. He's hit it <b>${pct(E.rAll)}</b> of the time this season.</p>` : ''}
    <h3 style="margin-top:14px">Matchup check: ${pro} for ${sideW}, ${con} against</h3>
    <ul class="sig">${E.sig.map(s => `<li class="${s.dir > 0 ? 'hit' : s.dir < 0 ? 'miss' : ''}"><span>${s.dir > 0 ? '▲' : s.dir < 0 ? '▼' : '•'}</span> ${esc(s.txt)}</li>`).join('')}</ul>
    ${E.warn ? `<p class="pill warn" style="white-space:normal">${esc(E.warn)}</p>` : ''}
    <p><button id="addLeg">Add ${esc(P.name)} ${sideW.toLowerCase()} ${esc(line)} to my parlay</button></p>`}
  <div class="bars">${line != null ? `<div class="ln" style="bottom:${(line / max) * 100}%"></div>` : ''}
    ${last.map(x => `<div class="b" style="height:${Math.max(2, (x.v / max) * 100)}%;background:${line == null ? '#5b6b7c' : (side === 'over' ? x.v > line : x.v < line) ? 'var(--go)' : 'var(--bad)'}"><span>${esc(x.v)}</span></div>`).join('')}</div>
  <div class="blabels">${last.map(x => `<span>${esc(x.r.opp)}</span>`).join('')}</div>
  <p class="small muted">Each bar is one game, oldest on the left. ${line != null ? `Dashed line = ${esc(line)}. Green = your pick would have won.` : ''}</p>`;
}
function estBlock(E, sideW, line, implied, stat) {
  if (E.est == null) return E.estNote ? `<p class="pill bad" style="white-space:normal">${esc(E.estNote)}</p>` : '';
  const edge = implied != null ? E.est - implied : null;
  const lab = STATS.find(s => s[0] === stat)?.[1]?.toLowerCase() || '';
  return `<div class="est"><div><small>Parlay Lab estimate: ${sideW} ${esc(line)}</small><span class="huge ${E.est >= 0.55 ? 'hit' : E.est <= 0.45 ? 'miss' : ''}">${pct(E.est)}</span>
      ${edge != null ? `<small>${edge >= 0 ? 'Above' : 'Below'} what the odds need (${pct(implied, 1)}) by <b class="${edge >= 0 ? 'hit' : 'miss'}">${Math.abs(edge * 100).toFixed(1)} pts</b></small>` : '<small>Add the odds to compare with what the sportsbook needs</small>'}</div>
    <details><summary class="small">How this number is worked out</summary><ul class="small">
      <li>Starting point: <b>${f1(E.base)}</b> ${esc(lab)}, a blend of his season (45%), last 5 (35%) and last 3 (20%) games.</li>
      ${E.factors.map(f => `<li>${esc(f[0])}: × ${f[1].toFixed(2)} (${esc(f[2])})</li>`).join('')}
      <li>Projection for this game: <b>${f1(E.proj)}</b>. The chance of clearing ${esc(line)} uses how much his games usually swing, mixed with how often he has actually cleared it.</li>
      <li>News isn't scored automatically; injury status is. Read the headlines below before you decide.</li></ul></details></div>`;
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
  const h = location.hash.replace('#', '') || 'games';
  const tab = h.startsWith('game') ? 'games' : h.startsWith('player') ? 'players' : h;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  banner('');
  try {
    if (h.startsWith('game-')) await renderGame(h.slice(5));
    else if (h.startsWith('player-')) await renderPlayer(h.slice(7));
    else if (h === 'players') await renderPlayers();
    else if (h === 'defense') await renderDefense();
    else if (h === 'news') await renderNews();
    else if (h === 'slip') renderSlip();
    else await renderGames();
    window.scrollTo(0, 0);
  } catch (e) {
    view.innerHTML = `<p class="miss">${esc(e.message)}</p><p class="muted">Check your internet connection, and make sure the Parlay Lab Terminal window is still open.</p>`;
  }
}
window.addEventListener('hashchange', () => { lastUpdate = Date.now(); route(); });

// ================= auto refresh: every page stays current without losing what you typed =================
let lastUpdate = Date.now(), lastTyped = 0, refreshing = false, refreshErr = false;
document.addEventListener('input', () => { lastTyped = Date.now(); });
const anyLive = () => (S.games?.events || []).some(e => e.competitions?.[0]?.status?.type?.state === 'in');
function everyMs(h) {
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
  const h = location.hash.replace('#', '') || 'games', every = everyMs(h);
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
