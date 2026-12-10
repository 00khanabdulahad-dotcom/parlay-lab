// Parlay Lab — local server. Start with:  node server.js   (then open http://localhost:3000)
// No npm install and no API keys needed. Needs Node 18 or newer. All data is free from ESPN.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DB_FILE = path.join(ROOT, '.league.json');
const PLAYERS_FILE = path.join(ROOT, '.players.json');
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const ESPN3 = 'https://site.web.api.espn.com/apis/common/v3/sports/football/nfl';
const MIN = 60 * 1000;

// ---------------- small cache for live ESPN calls ----------------
const cache = {};
const inflight = new Map();
async function cached(k, ttl, fn) {
  const hit = cache[k];
  if (hit && Date.now() - hit.t < ttl) return { data: hit.v, at: hit.t };
  if (inflight.has(k)) return inflight.get(k);
  const p = (async () => {
    try { const v = await fn(); cache[k] = { t: Date.now(), v }; return { data: v, at: cache[k].t }; }
    catch (e) { if (hit) return { data: hit.v, at: hit.t, stale: true }; throw e; }
    finally { inflight.delete(k); }
  })();
  inflight.set(k, p);
  return p;
}
async function getJSON(u, tries = 2) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 ParlayLab', Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`ESPN returned ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 800 * (i + 1))); }
  }
}
const n = v => { const x = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(x) ? x : 0; };
const part = (v, i) => { const x = parseInt(String(v ?? '').split(/[-/]/)[i], 10); return isFinite(x) ? x : 0; };
const seasonYear = () => { const d = new Date(); return d.getMonth() < 6 ? d.getFullYear() - 1 : d.getFullYear(); };

// ---------------- players (every rostered player) ----------------
let players = null;
try { const p = JSON.parse(fs.readFileSync(PLAYERS_FILE, 'utf8')); if (Date.now() - p.t < 60 * MIN && p.teams) players = p; } catch { }
async function loadPlayers(force) {
  if (players && !force && Date.now() - players.t < 60 * MIN) return players.list;
  const t = await getJSON(`${ESPN}/teams`);
  const teams = (t.sports?.[0]?.leagues?.[0]?.teams || []).map(x => x.team);
  const out = [];
  await pool(teams, 8, async team => {
    try {
      const r = await getJSON(`${ESPN}/teams/${team.id}/roster`);
      for (const grp of r.athletes || []) for (const a of grp.items || []) out.push({
        id: String(a.id), name: a.displayName || a.fullName, pos: a.position?.abbreviation || '', team: team.abbreviation,
        teamName: team.displayName, teamId: String(team.id), jersey: a.jersey || '', status: a.injuries?.[0]?.status || '',
        color: team.color ? '#' + team.color : '', alt: team.alternateColor ? '#' + team.alternateColor : '',
      });
    } catch { }
  });
  if (!out.length) { if (players) return players.list; throw new Error('Could not load NFL rosters from ESPN'); }
  out.sort((a, b) => a.name.localeCompare(b.name));
  const teamMap = {};
  for (const t of teams) teamMap[String(t.id)] = { id: String(t.id), abbr: t.abbreviation, name: t.displayName, short: t.shortDisplayName || t.name, color: t.color ? '#' + t.color : '#334155', alt: t.alternateColor ? '#' + t.alternateColor : '#cbd5e1' };
  players = { t: Date.now(), list: out, teams: teamMap };
  try { fs.writeFileSync(PLAYERS_FILE, JSON.stringify(players)); } catch { }
  return out;
}
async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

// ---------------- league database: one compact record per finished game ----------------
let league = { season: null, games: {} };
try { league = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { }
const build = { running: false, done: 0, total: 0, error: null, at: 0 };
let computed = null;

function compactGame(s, ev, stype) {
  const comp = s.header?.competitions?.[0] || ev.competitions?.[0] || {};
  const score = {}, homeOf = {};
  for (const c of comp.competitors || []) { score[c.team?.id || c.id] = n(c.score); homeOf[c.team?.id || c.id] = c.homeAway === 'home'; }
  const teams = (s.boxscore?.teams || []).map(t => {
    const m = {}; for (const x of t.statistics || []) m[x.name] = x.displayValue;
    const id = String(t.team?.id);
    return {
      id, abbr: t.team?.abbreviation, home: !!homeOf[id], pts: score[id] ?? 0,
      yds: n(m.totalYards), pass: n(m.netPassingYards), rush: n(m.rushingYards), to: n(m.turnovers),
      sacked: part(m.sacksYardsLost, 0), passAtt: part(m.completionAttempts, 1), rushAtt: n(m.rushingAttempts),
      third: [part(m.thirdDownEff, 0), part(m.thirdDownEff, 1)], fourth: [part(m.fourthDownEff, 0), part(m.fourthDownEff, 1)],
      rz: [part(m.redZoneAttempts, 0), part(m.redZoneAttempts, 1)],
    };
  });
  if (teams.length !== 2) return null;
  const pl = {};
  for (const side of s.boxscore?.players || []) {
    const tid = String(side.team?.id);
    for (const cat of side.statistics || []) {
      const keys = cat.keys || [];
      for (const a of cat.athletes || []) {
        const id = String(a.athlete?.id || ''); if (!id) continue;
        const g = k => { const i = keys.indexOf(k); return i < 0 ? 0 : a.stats?.[i]; };
        const p = pl[id] ||= { n: a.athlete.displayName, t: tid };
        if (cat.name === 'passing') { const ca = g('completions/passingAttempts'); p.ps = [part(ca, 0), part(ca, 1), n(g('passingYards')), n(g('passingTouchdowns')), n(g('interceptions'))]; }
        if (cat.name === 'rushing') p.ru = [n(g('rushingAttempts')), n(g('rushingYards')), n(g('rushingTouchdowns'))];
        if (cat.name === 'receiving') p.re = [n(g('receptions')), n(g('receivingYards')), n(g('receivingTouchdowns')), n(g('receivingTargets'))];
      }
    }
  }
  return { id: String(ev.id), date: ev.date, week: ev.week?.number ?? null, stype, teams, pl };
}

async function buildLeague() {
  if (build.running) return;
  Object.assign(build, { running: true, done: 0, total: 0, error: null });
  try {
    const sb = await getJSON(`${ESPN}/scoreboard`);
    const season = sb.season?.year || seasonYear(), stype = sb.season?.type, cur = sb.week?.number || 1;
    if (league.season !== season) league = { season, games: {} };
    const lists = [];
    const regLast = stype === 2 ? cur : stype === 3 || stype === 4 ? 18 : 0;
    for (let w = 1; w <= regLast; w++) lists.push([2, w]);
    if (stype === 3) for (let w = 1; w <= cur; w++) lists.push([3, w]);
    const todo = [];
    await pool(lists, 6, async ([st, w]) => {
      try {
        const d = await getJSON(`${ESPN}/scoreboard?dates=${season}&seasontype=${st}&week=${w}`);
        for (const ev of d.events || []) {
          const done = ev.status?.type?.completed || ev.competitions?.[0]?.status?.type?.completed;
          if (done && !league.games[ev.id]) todo.push([ev, st]);
        }
      } catch { }
    });
    build.total = todo.length;
    let sinceSave = 0;
    await pool(todo, 6, async ([ev, st]) => {
      try {
        const s = await getJSON(`${ESPN}/summary?event=${ev.id}`);
        const g = compactGame(s, ev, st);
        if (g) { league.games[ev.id] = g; computed = null; }
      } catch { }
      build.done++;
      if (++sinceSave >= 15) { sinceSave = 0; save(); }
    });
    save();
  } catch (e) { build.error = e.message; }
  finally { build.running = false; build.at = Date.now(); }
}
function save() { try { fs.writeFileSync(DB_FILE, JSON.stringify(league)); } catch { } }

// ---------------- crunch the numbers ----------------
const DEF_METRICS = ['pts', 'yds', 'pass', 'rush', 'qbY', 'qbTd', 'rbY', 'rbRec', 'rbTd', 'wrY', 'wrRec', 'wrTd', 'teY', 'teRec', 'teTd', 'sacks', 'take', 'thirdPct', 'rzPct'];
function computeLeague() {
  if (computed) return computed;
  const pos = {}; for (const p of players?.list || []) pos[p.id] = p.pos;
  const D = {}, O = {};
  const games = Object.values(league.games).sort((a, b) => new Date(a.date) - new Date(b.date));
  for (const g of games) for (let s = 0; s < 2; s++) {
    const off = g.teams[s], def = g.teams[1 - s];
    const r = { date: g.date, opp: off.abbr, pts: off.pts, yds: off.yds, pass: off.pass, rush: off.rush, sacks: off.sacked, take: off.to,
      third: off.third, rz: off.rz, qbY: 0, qbTd: 0, rbY: 0, rbRec: 0, rbTd: 0, wrY: 0, wrRec: 0, wrTd: 0, teY: 0, teRec: 0, teTd: 0 };
    for (const [id, p] of Object.entries(g.pl)) {
      if (p.t !== off.id) continue;
      const ps = pos[id] || (p.ps && p.ps[1] >= 5 ? 'QB' : '');
      const ru = p.ru || [0, 0, 0], re = p.re || [0, 0, 0, 0];
      if (ps === 'QB' && p.ps) { r.qbY += p.ps[2]; r.qbTd += p.ps[3]; }
      if (ps === 'RB' || ps === 'FB') { r.rbY += ru[1] + re[1]; r.rbRec += re[0]; r.rbTd += ru[2] + re[2]; }
      if (ps === 'WR') { r.wrY += re[1]; r.wrRec += re[0]; r.wrTd += re[2]; }
      if (ps === 'TE') { r.teY += re[1]; r.teRec += re[0]; r.teTd += re[2]; }
    }
    (D[def.id] ||= { id: def.id, abbr: def.abbr, g: [] }).g.push(r);
    (O[off.id] ||= { id: off.id, abbr: off.abbr, g: [] }).g.push({ date: g.date, pts: off.pts, yds: off.yds, passAtt: off.passAtt, sacked: off.sacked, rushAtt: off.rushAtt, third: off.third, fourth: off.fourth, rz: off.rz });
  }
  const agg = gs => {
    const o = { games: gs.length };
    for (const k of DEF_METRICS) if (!['thirdPct', 'rzPct'].includes(k)) o[k] = gs.reduce((s, x) => s + x[k], 0) / (gs.length || 1);
    const t = gs.reduce((s, x) => [s[0] + x.third[0], s[1] + x.third[1]], [0, 0]), z = gs.reduce((s, x) => [s[0] + x.rz[0], s[1] + x.rz[1]], [0, 0]);
    o.thirdPct = t[1] ? t[0] / t[1] * 100 : null; o.rzPct = z[1] ? z[0] / z[1] * 100 : null;
    return o;
  };
  const defense = {};
  for (const d of Object.values(D)) defense[d.id] = { id: d.id, abbr: d.abbr, season: agg(d.g), last4: agg(d.g.slice(-4)), log: d.g.slice(-6) };
  // rank 1 = allows the MOST (friendliest matchup for an offense); for sacks/takeaways rank 1 = gets the most.
  for (const span of ['season', 'last4']) for (const k of DEF_METRICS) {
    const list = Object.values(defense).filter(d => d[span][k] != null).sort((a, b) => b[span][k] - a[span][k]);
    list.forEach((d, i) => { (d[span + 'Rank'] ||= {})[k] = i + 1; });
  }
  const offense = {};
  for (const o of Object.values(O)) {
    const gs = o.g, sum = k => gs.reduce((s, x) => s + x[k], 0);
    const drop = sum('passAtt') + sum('sacked'), plays = drop + sum('rushAtt');
    const f = gs.reduce((s, x) => [s[0] + x.fourth[0], s[1] + x.fourth[1]], [0, 0]);
    const t = gs.reduce((s, x) => [s[0] + x.third[0], s[1] + x.third[1]], [0, 0]), z = gs.reduce((s, x) => [s[0] + x.rz[0], s[1] + x.rz[1]], [0, 0]);
    offense[o.id] = { id: o.id, abbr: o.abbr, games: gs.length, passRate: plays ? drop / plays * 100 : null, playsPg: plays / (gs.length || 1),
      fourthPg: f[1] / (gs.length || 1), fourthPct: f[1] ? f[0] / f[1] * 100 : null, thirdPct: t[1] ? t[0] / t[1] * 100 : null,
      rzPct: z[1] ? z[0] / z[1] * 100 : null, ptsPg: sum('pts') / (gs.length || 1), ydsPg: sum('yds') / (gs.length || 1) };
  }
  for (const k of ['passRate', 'playsPg', 'fourthPg', 'fourthPct', 'thirdPct', 'rzPct', 'ptsPg', 'ydsPg']) {
    Object.values(offense).filter(o => o[k] != null).sort((a, b) => b[k] - a[k]).forEach((o, i) => { (o.rank ||= {})[k] = i + 1; });
  }
  computed = { season: league.season, games: games.length, teams: Object.keys(defense).length, defense, offense };
  return computed;
}

function usage(pid) {
  const rows = [];
  for (const g of Object.values(league.games)) {
    const p = g.pl[pid]; if (!p) continue;
    let tc = 0, tt = 0, ta = 0;
    for (const q of Object.values(g.pl)) if (q.t === p.t) { tc += q.ru?.[0] || 0; tt += q.re?.[3] || 0; ta += q.ps?.[1] || 0; }
    const opp = g.teams.find(t => t.id !== p.t), me = g.teams.find(t => t.id === p.t);
    rows.push({ date: g.date, opp: (me?.home ? 'vs ' : '@ ') + (opp?.abbr || ''), carries: p.ru?.[0] || 0, teamCarries: tc, targets: p.re?.[3] || 0, teamTargets: tt,
      passAtt: p.ps?.[1] || 0, teamPassAtt: ta, rzNote: null });
  }
  return rows.sort((a, b) => new Date(b.date) - new Date(a.date));
}

async function buildPlayer(id) {
  const yr = league.season || seasonYear();
  const [bio, log, prev, ov] = await Promise.allSettled([
    getJSON(`${ESPN3}/athletes/${id}`),
    getJSON(`${ESPN3}/athletes/${id}/gamelog`),
    getJSON(`${ESPN3}/athletes/${id}/gamelog?season=${yr - 1}`),
    getJSON(`${ESPN3}/athletes/${id}/overview`),
  ]);
  const v = x => x.status === 'fulfilled' ? x.value : null;
  return { bio: v(bio)?.athlete || v(bio), gamelog: v(log), prevlog: v(prev), overview: v(ov), usage: usage(String(id)) };
}

const POS_KEY = { QB: ['qbY', 'pass yards to QBs', p => p.ps?.[2] || 0, p => p.ps?.[1] || 0], RB: ['rbY', 'rush + rec yards to RBs', p => (p.ru?.[1] || 0) + (p.re?.[1] || 0), p => p.ru?.[0] || 0],
  WR: ['wrY', 'receiving yards to WRs', p => p.re?.[1] || 0, p => p.re?.[3] || 0], TE: ['teY', 'receiving yards to TEs', p => p.re?.[1] || 0, p => p.re?.[3] || 0] };
async function matchups() {
  const L = computeLeague(); const plist = players?.list || [];
  const byId = Object.fromEntries(plist.map(p => [p.id, p]));
  const sb = (await cached('games:', MIN / 2, () => getJSON(`${ESPN}/scoreboard`))).data;
  const opp = {};
  for (const ev of sb.events || []) {
    const c = ev.competitions?.[0]; if (!c || c.status?.type?.state === 'post') continue;
    const [x, y] = c.competitors || []; if (!x || !y) continue;
    opp[String(x.team.id)] = { opp: String(y.team.id), oppAbbr: y.team.abbreviation, gameId: ev.id, date: ev.date, home: x.homeAway === 'home' };
    opp[String(y.team.id)] = { opp: String(x.team.id), oppAbbr: x.team.abbreviation, gameId: ev.id, date: ev.date, home: y.homeAway === 'home' };
  }
  const agg = {};
  for (const g of Object.values(league.games)) for (const [id, p] of Object.entries(g.pl)) {
    const me = byId[id]; if (!me || !POS_KEY[me.pos]) continue;
    const k = POS_KEY[me.pos]; const a = agg[id] ||= { id, vol: 0, prod: 0, n: 0 };
    a.vol += k[3](p); a.prod += k[2](p); a.n++;
  }
  const best = {};
  for (const a of Object.values(agg)) {
    const me = byId[a.id]; if (/out|reserve|^ir|suspend/i.test(me.status || '')) continue;
    const key = me.teamId + me.pos + (me.pos === 'WR' ? '' : '');
    if (!best[key] || a.vol > best[key].vol) best[key] = a;
  }
  const out = [];
  for (const a of Object.values(best)) {
    const me = byId[a.id], o = opp[me.teamId]; if (!o) continue;
    const d = L.defense[o.opp]; const k = POS_KEY[me.pos][0]; const r = d?.seasonRank?.[k]; if (!r) continue;
    out.push({ id: me.id, name: me.name, pos: me.pos, team: me.team, teamId: me.teamId, color: me.color, alt: me.alt, jersey: me.jersey, status: me.status,
      opp: o.oppAbbr, home: o.home, gameId: o.gameId, date: o.date, metric: POS_KEY[me.pos][1], allowed: d.season[k], rank: r, avg: a.n ? a.prod / a.n : 0, games: a.n });
  }
  out.sort((x, y) => x.rank - y.rank || y.avg - x.avg);
  return out.slice(0, 12);
}

// ---------------- private visit log: one line per page view in the server log (no IPs, no names) ----------------
const lastHit = new Map();
function logVisit(body, ua) {
  const v = String(body.v || '').replace(/[^a-z0-9]/gi, '').slice(0, 12);
  let page = String(body.p || 'home').replace(/[^\w:-]/g, '').slice(0, 40);
  if (!v) return;
  const m = page.match(/^player-(\d+)$/);
  if (m) { const pl = players?.list?.find(x => x.id === m[1]); page = 'player:' + (pl ? pl.name.replace(/[^\w .'-]/g, '') : m[1]); }
  else if (/^game-\d+$/.test(page)) page = 'game';
  const key = v + '|' + page, now = Date.now();
  if (now - (lastHit.get(key) || 0) < 10000) return;
  lastHit.set(key, now); if (lastHit.size > 5000) lastHit.clear();
  const dev = /mobile|iphone|android/i.test(ua || '') ? 'phone' : 'computer';
  console.log(`[visit] v=${v} page=${page} dev=${dev}`);
}

// ---------------- routes ----------------
const routes = {
  'GET /api/games': async q => cached(`games:${q.get('week') || ''}`, MIN / 2, () =>
    getJSON(`${ESPN}/scoreboard${q.get('week') ? `?week=${encodeURIComponent(q.get('week'))}&seasontype=2` : ''}`)),
  'GET /api/game': async q => cached(`game:${q.get('id')}`, MIN / 2, () => getJSON(`${ESPN}/summary?event=${encodeURIComponent(q.get('id'))}`)),
  'GET /api/news': async () => cached('news', 2 * MIN, () => getJSON(`${ESPN}/news?limit=60`)),
  'GET /api/injuries': async () => cached('injuries', 5 * MIN, () => getJSON(`${ESPN}/injuries`)),
  'GET /api/players': async () => ({ data: await loadPlayers() }),
  'GET /api/teams': async () => { await loadPlayers(); return { data: players?.teams || {} }; },
  'GET /api/matchups': async () => (build.running && build.total > 20) ? { data: [] } : cached('matchups', 5 * MIN, matchups),
  'GET /api/player': async q => cached(`p:${q.get('id')}`, 3 * MIN, () => buildPlayer(encodeURIComponent(q.get('id')))),
  'POST /api/hit': async (q, body, req) => { logVisit(body, req.headers['user-agent']); return { data: { ok: true } }; },
  'GET /api/health': async () => ({ data: { ok: true, games: Object.keys(league.games).length } }),
  'GET /api/league': async () => {
    const L = computeLeague();
    // During a big first crunch (fresh server), rankings from a few games would mislead: hold them back.
    const cold = build.running && build.total > 20;
    return { data: { ...L, ...(cold ? { defense: {}, offense: {}, teams: 32 } : {}), build: { ...build }, rostersAt: players?.t || null } };
  },
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
function send(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname.startsWith('/api/')) {
    const fn = routes[`${req.method} ${u.pathname}`];
    if (!fn) return send(res, 404, { error: 'Not found' });
    try {
      let body = {};
      if (req.method === 'POST') { let raw = ''; for await (const c of req) { raw += c; if (raw.length > 2000) break; } try { body = JSON.parse(raw || '{}'); } catch { body = {}; } }
      return send(res, 200, await fn(u.searchParams, body, req));
    }
    catch (e) { return send(res, 502, { error: e.message }); }
  }
  const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUB, rel));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

async function startData() {
  try { await loadPlayers(); computed = null; } catch (e) { console.log('  Roster load failed, will retry:', e.message); }
  await buildLeague();
  console.log(`  League data ready: ${Object.keys(league.games).length} finished games.`);
}

if (require.main === module) {
  const HOST = process.env.HOST || (process.env.RENDER || process.env.PORT ? '0.0.0.0' : '127.0.0.1'); // online hosts need 0.0.0.0
  server.listen(PORT, HOST, () => {
    const link = `http://localhost:${PORT}`;
    console.log(`\n  Parlay Lab is running → ${link}\n  Keep this window open. Press Ctrl+C to stop.\n`);
    if (!process.env.NO_OPEN && process.platform === 'darwin') exec(`open ${link}`);
    startData();
    setInterval(() => { buildLeague(); }, 10 * MIN);          // pick up newly finished games
    setInterval(() => { loadPlayers(true).then(() => { computed = null; }).catch(() => { }); }, 60 * MIN); // rosters + injury tags
  });
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') console.log(`\n  Port ${PORT} is busy. Parlay Lab may already be running → http://localhost:${PORT}\n`);
    else console.error(e);
    process.exit(1);
  });
}
module.exports = { server, routes, startData, computeLeague, compactGame };
