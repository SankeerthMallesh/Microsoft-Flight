// Multiplayer client: server browser + one WebSocket per joined server (see multiplayer/worker.js).
// Other players are drawn by the traffic system (same models, liveries, labels and map / ND symbols).
import { getAircraft } from './data/aircraft.js';
import { R2D, D2R } from './sim/math.js';

const FT = 0.3048, KT = 0.514444;

// maps a player can pick when making a server (any 3–4 letter airport code also works)
export const MAPS = [
  ['KJFK', 'New York JFK'], ['EGLL', 'London Heathrow'], ['OMDB', 'Dubai'], ['RJTT', 'Tokyo Haneda'], ['KLAX', 'Los Angeles'],
  ['KSFO', 'San Francisco'], ['LFPG', 'Paris CDG'], ['EDDF', 'Frankfurt'], ['WSSS', 'Singapore'], ['YSSY', 'Sydney'],
  ['VHHH', 'Hong Kong'], ['KDAL', 'Dallas Love'], ['KDFW', 'Dallas/Fort Worth'], ['KATL', 'Atlanta'], ['KORD', 'Chicago O\'Hare'],
  ['CYYZ', 'Toronto'], ['LEMD', 'Madrid'], ['EHAM', 'Amsterdam'], ['LIRF', 'Rome'], ['TNCM', 'St Maarten'], ['LXGB', 'Gibraltar'], ['PHNL', 'Honolulu'],
];

export function mpUrl(settings) {
  const u = (settings.mpUrl || window.OPENSKIES_CONFIG?.mpUrl || '').trim().replace(/\/+$/, '');
  return u;
}

export class Multiplayer {
  constructor(base) { this.base = base; this.ws = null; this.server = null; this.id = null; this.peers = new Map(); this.sendT = 0; }
  get configured() { return !!this.base; }
  get connected() { return !!this.ws && this.ws.readyState === 1 && !!this.id; }

  async list() {
    const r = await fetch(this.base + '/servers', { cache: 'no-store' });
    if (!r.ok) throw new Error('server list HTTP ' + r.status);
    return (await r.json()).servers;
  }
  async create(name, map) {
    const r = await fetch(this.base + '/servers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, map }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return j.server;
  }

  // join: resolves on welcome; handlers: { onJoin(p), onLeave(p), onChat(cs, text), onClose() }
  join(server, me, handlers = {}) {
    this.leave();
    this.server = server; this.me = me; this.h = handlers;
    const wsBase = this.base.replace(/^http/, 'ws');
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws/${server.id}`);
      this.ws = ws;
      const to = setTimeout(() => { reject(new Error('server did not answer')); try { ws.close(); } catch { /* */ } }, 10000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', cs: me.cs, acId: me.acId, liveryId: me.liveryId }));
      ws.onerror = () => { clearTimeout(to); reject(new Error('could not connect')); };
      ws.onclose = () => { clearTimeout(to); if (this.ws === ws) { this.ws = null; this.id = null; this.h.onClose?.(); } };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome') { clearTimeout(to); this.id = m.id; this.peers.clear(); for (const p of m.players) { if (p.s) p.t = performance.now() / 1000; this.peers.set(p.id, p); } resolve(m); }
        else if (m.t === 'join') { this.peers.set(m.p.id, m.p); this.h.onJoin?.(m.p); }
        else if (m.t === 'leave') { const p = this.peers.get(m.id); this.peers.delete(m.id); this.dropPeer(m.id); if (p) this.h.onLeave?.(p); }
        else if (m.t === 'chat') this.h.onChat?.(m.cs, m.text, m.id === this.id);
        else if (m.t === 's') { const p = this.peers.get(m.id); if (p) { p.s = m; p.t = performance.now() / 1000; this.feed(p); } }
      };
    });
  }
  leave() {
    if (this.ws) { const ws = this.ws; this.ws = null; try { ws.close(); } catch { /* */ } }
    for (const id of this.peers.keys()) this.dropPeer(id);
    this.peers.clear(); this.id = null; this.server = null;
  }
  chat(text) { if (this.connected && text.trim()) this.ws.send(JSON.stringify({ t: 'chat', text: text.trim().slice(0, 200) })); }

  // other players -> traffic targets
  attach(traffic) { this.traffic = traffic; }
  feed(p) {
    const tr = this.traffic; if (!tr || !tr.active) return;
    const id = 'mp:' + p.id;
    let tg = tr.targets.get(id);
    if (!tg) {
      let acId = p.acId; try { getAircraft(acId); } catch { acId = 'a320neo'; }
      tg = tr.newTarget(id, { cs: p.cs }, { acId, liveryId: p.liveryId });
      tg.mp = true;
    }
    tg.cs = p.cs;
    const s = p.s;
    tr.report(tg, { lat: s.lat * D2R, lon: s.lon * D2R, altFt: s.g ? null : s.alt, gs: s.gs, trk: s.trk, vs: s.vs, ground: s.g, t: performance.now() / 1000 - 0.1 });
  }
  dropPeer(pid) {
    const tr = this.traffic; if (!tr) return;
    const tg = tr.targets.get('mp:' + pid);
    if (tg) { tr.dropTarget(tg); tr.targets.delete(tg.id); }
  }

  // own state, 4 times a second
  tick(fm, dt) {
    if (!this.connected) return;
    this.sendT -= dt; if (this.sendT > 0) return;
    this.sendT = 0.25;
    const o = fm.out;
    this.ws.send(JSON.stringify({ t: 's', lat: +(fm.lat * R2D).toFixed(7), lon: +(fm.lon * R2D).toFixed(7), alt: Math.round(o.alt), gs: +(o.gs * KT).toFixed(1), trk: +((o.gs > 2 ? o.track : o.hdg) * D2R).toFixed(4), vs: +((o.vs * FT) / 60).toFixed(2), g: !!fm.onGround }));
  }
  // is a spawn point clear of other pilots? (lat/lon degrees, radius metres; altFt null = on the ground)
  isClear(lat, lon, radius, altFt = null) {
    for (const p of this.peers.values()) {
      const s = p.s; if (!s) continue;
      if (altFt == null ? !s.g : s.g || Math.abs(s.alt - altFt) > 1500) continue;
      const dn = (s.lat - lat) * 111320, de = (s.lon - lon) * 111320 * Math.cos(lat * D2R);
      if (dn * dn + de * de < radius * radius) return false;
    }
    return true;
  }
  get count() { return this.peers.size + (this.connected ? 1 : 0); }
}
