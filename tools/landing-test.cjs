// Scripted autoland test in the browser (Playwright + SwiftShader): start on the 6 NM final (approach mode armed by the game),
// engage autopilot + autothrottle, let it capture the ILS and flare; after touchdown: idle, reversers, brakes. Reports the touchdown
// sink rate, distance past the threshold, centreline error, rollout and any crash. Needs a static server on :8765.
// Usage: NODE_PATH=$(npm root -g) node tools/landing-test.cjs a320neo b777-300er atr72-600
const { chromium } = require('playwright');
(async () => {
  const ids = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const ac of ids) {
    const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
    await ctx.addInitScript((ac) => {
      localStorage.setItem('openskies.settings', JSON.stringify({ scenery: 'lite', quality: 'low', traffic: false }));
      localStorage.setItem('openskies.plan', JSON.stringify({ acId: ac, airport: 'KDFW', start: 'approach', hour: 12, weather: 'clear', fuel: 30, payload: 50, windDir: 0, windSpd: 0, turb: 0 }));
    }, ac);
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.slice(0, 120)));
    let res = '';
    try {
      await p.goto('http://127.0.0.1:8765/', { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => !document.getElementById('menu').classList.contains('hidden'), null, { timeout: 90000 });
      await p.click('#tileFly'); await p.waitForTimeout(400); await p.selectOption('#startSel', 'approach'); await p.click('#flyBtn');
      await p.waitForFunction(() => window.__app?.flying, null, { timeout: 150000 });
      await p.waitForTimeout(1000);
      res = await p.evaluate(async () => {
        const app = window.__app, fm = app.fm, ap = app.ap, rwy = app.rwy;
        let td = null, stopped = null; const s0 = fm.time; let fpm = 0;
        const oe = fm.emit.bind(fm); fm.emit = (t, d) => { if (t === 'touchdown') fpm = d.fpm; return oe(t, d); };
        // the game reads the keyboard every frame: brake through the input object (as a pilot holding the brake key would)
        let brake = 0;
        const { Input } = await import('./js/input.js');
        const origPoll = Input.prototype.poll;
        Input.prototype.poll = function (dt, f) { const c = origPoll.call(this, dt, f); return { ...c, brake }; };
        ap.engage(); ap.at = true;
        const R = 6371000;
        const along = () => { // metres past the threshold along the runway, and lateral offset
          const dN = (fm.lat - rwy.lat) * R, dE = (fm.lon - rwy.lon) * R * Math.cos(rwy.lat);
          return [dN * Math.cos(rwy.heading) + dE * Math.sin(rwy.heading), -dN * Math.sin(rwy.heading) + dE * Math.cos(rwy.heading)];
        };
        while (fm.time - s0 < 400) {
          await new Promise((r) => setTimeout(r, 50));
          if (app.crashed || fm.crashed) break;
          if (!td && fm.onGround) {
            const [x, y] = along(); td = { t: Math.round(fm.time - s0), x: Math.round(x), y: +y.toFixed(1), ias: Math.round(fm.out.ias) };
          }
          if (td && fm.onGround) { ap.disconnect && ap.engaged && ap.disconnect(); ap.at = false; fm.ctl.throttle = 0; fm.reversers = fm.out.gs > 60; brake = fm.out.gs < 80 ? 0.8 : 0.4; }
          if (td && fm.out.gs < 3) { const [x] = along(); stopped = Math.round(x); break; }
        }
        Input.prototype.poll = origPoll;
        return { gsEnd: Math.round(fm.out.gs), td, fpm: fpm || null, stoppedAt: stopped, rollout: stopped != null && td ? stopped - td.x : null, rwyLen: Math.round(rwy.length), crashed: fm.crashed || false, simT: Math.round(fm.time - s0) };
      });
    } catch (e) { errs.push('TEST ' + e.message.slice(0, 120)); }
    console.log(ac.padEnd(10), JSON.stringify(res), errs.length ? 'ERRORS ' + errs.join(' | ') : 'no errors');
    await ctx.close();
  }
  await b.close();
})();
