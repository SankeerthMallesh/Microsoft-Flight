// OpenSkies multiplayer server: a lobby of servers (rooms), each with its own map (start airport).
//   GET  /servers               -> { servers: [{ id, name, map, players, official }] }
//   POST /servers {name, map}   -> { server }        (player-made server; removed after 30 min empty)
//   GET  /ws/<serverId>         -> WebSocket into that server's room
// Room protocol (JSON): client -> hello {cs, acId, liveryId}, s {state}, chat {text}
//                       server -> welcome {id, server, players}, join {p}, s {id, ...}, leave {id}, chat {id, cs, text}
import { DurableObject } from 'cloudflare:workers';

const OFFICIAL = [
  { id: 'global-ny', name: 'Global #1 — New York', map: 'KJFK' },
  { id: 'global-ldn', name: 'Global #2 — London', map: 'EGLL' },
  { id: 'global-dxb', name: 'Global #3 — Dubai', map: 'OMDB' },
  { id: 'global-tyo', name: 'Global #4 — Tokyo', map: 'RJTT' },
  { id: 'global-lax', name: 'Global #5 — Los Angeles', map: 'KLAX' },
  { id: 'training-dal', name: 'Training — Dallas Love', map: 'KDAL' },
];
const MAX_PLAYERS = 40;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const lobby = (env) => env.LOBBY.get(env.LOBBY.idFromName('lobby'));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/servers') return lobby(env).fetch(request);
    const m = url.pathname.match(/^\/ws\/([a-z0-9-]{3,40})$/);
    if (m) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426, headers: CORS });
      const info = await (await lobby(env).fetch(new Request('https://lobby/info/' + m[1]))).json();
      if (!info.server) return new Response('no such server', { status: 404, headers: CORS });
      const room = env.ROOM.get(env.ROOM.idFromName(m[1]));
      const req = new Request(request); req.headers.set('X-Server', JSON.stringify(info.server));
      return room.fetch(req);
    }
    return json({ ok: true, name: 'OpenSkies multiplayer' });
  },
};

export class Lobby extends DurableObject {
  async all() {
    const custom = (await this.ctx.storage.get('custom')) || {};
    const counts = (await this.ctx.storage.get('counts')) || {};
    const now = Date.now();
    let dirty = false;
    for (const [id, s] of Object.entries(custom)) if (!(counts[id] > 0) && now - (s.lastActive || s.created) > 30 * 60e3) { delete custom[id]; dirty = true; }
    if (dirty) await this.ctx.storage.put('custom', custom);
    const list = [...OFFICIAL.map((s) => ({ ...s, official: true })), ...Object.values(custom)];
    return { list: list.map((s) => ({ id: s.id, name: s.name, map: s.map, official: !!s.official, players: counts[s.id] || 0 })), custom, counts };
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/info/')) {
      const id = url.pathname.slice(6);
      const { list } = await this.all();
      return json({ server: list.find((s) => s.id === id) || null });
    }
    if (url.pathname === '/count' && request.method === 'POST') {
      const { id, players } = await request.json();
      const counts = (await this.ctx.storage.get('counts')) || {};
      counts[id] = players; await this.ctx.storage.put('counts', counts);
      const custom = (await this.ctx.storage.get('custom')) || {};
      if (custom[id]) { custom[id].lastActive = Date.now(); await this.ctx.storage.put('custom', custom); }
      return json({ ok: true });
    }
    if (request.method === 'POST') {
      let b; try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
      const name = clean(b.name, 40), map = clean(b.map, 4).toUpperCase();
      if (!name || !/^[A-Z0-9]{3,4}$/.test(map)) return json({ error: 'name and a 3–4 letter airport code are required' }, 400);
      const { custom } = await this.all();
      if (Object.keys(custom).length >= 200) return json({ error: 'too many servers right now, try again later' }, 429);
      const id = 'u-' + crypto.randomUUID().slice(0, 8);
      custom[id] = { id, name, map, created: Date.now() };
      await this.ctx.storage.put('custom', custom);
      return json({ server: { id, name, map, official: false, players: 0 } });
    }
    const { list } = await this.all();
    return json({ servers: list });
  }
}

export class Room extends DurableObject {
  async fetch(request) {
    const server = JSON.parse(request.headers.get('X-Server') || 'null');
    if (server) await this.ctx.storage.put('server', server);
    if (this.ctx.getWebSockets().length >= MAX_PLAYERS) return new Response('server full', { status: 503, headers: CORS });
    const [client, ws] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ id: null });
    return new Response(null, { status: 101, webSocket: client });
  }
  players(except) {
    const out = [];
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a?.id && ws !== except) out.push(a.p); }
    return out;
  }
  broadcast(msg, except) {
    const s = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) { if (ws === except) continue; const a = ws.deserializeAttachment(); if (!a?.id) continue; try { ws.send(s); } catch { /* closing */ } }
  }
  async report() {
    const server = await this.ctx.storage.get('server');
    if (server) await this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')).fetch(new Request('https://lobby/count', { method: 'POST', body: JSON.stringify({ id: server.id, players: this.players().length }) }));
  }
  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const a = ws.deserializeAttachment() || {};
    if (m.t === 'hello' && !a.id) {
      const p = { id: crypto.randomUUID().slice(0, 8), cs: clean(m.cs, 12) || 'PILOT', acId: clean(m.acId, 24), liveryId: clean(m.liveryId, 40) };
      ws.serializeAttachment({ id: p.id, p });
      ws.send(JSON.stringify({ t: 'welcome', id: p.id, server: await this.ctx.storage.get('server'), players: this.players(ws) }));
      this.broadcast({ t: 'join', p }, ws);
      await this.report();
      return;
    }
    if (!a.id) return;
    if (m.t === 's') {
      const n = (k) => (typeof m[k] === 'number' && isFinite(m[k]) ? m[k] : 0);
      const st = { lat: n('lat'), lon: n('lon'), alt: n('alt'), gs: n('gs'), trk: n('trk'), vs: n('vs'), g: !!m.g };
      this.broadcast({ t: 's', id: a.id, ...st }, ws);
      // remember the last position (sent to pilots who join later, so they don't spawn inside this aircraft)
      if (!a.st || Date.now() - a.st > 2000) { a.p.s = st; a.st = Date.now(); ws.serializeAttachment(a); }
    } else if (m.t === 'chat') {
      const text = clean(m.text, 200); if (text) this.broadcast({ t: 'chat', id: a.id, cs: a.p.cs, text });
    }
  }
  async webSocketClose(ws) { await this.left(ws); }
  async webSocketError(ws) { await this.left(ws); }
  async left(ws) {
    const a = ws.deserializeAttachment();
    try { ws.close(); } catch { /* already closed */ }
    if (a?.id) { ws.serializeAttachment({ id: null }); this.broadcast({ t: 'leave', id: a.id }); }
    await this.report();
  }
}
