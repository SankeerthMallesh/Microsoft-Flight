// Scripted takeoff test in the browser (Playwright + SwiftShader): full power from the runway, rotate at Vr, hold 10 deg pitch
// with a damped proportional pilot, gear up with a positive climb, 75 s of sim time. Prints rotation / lift-off speeds, gear,
// altitude, max AoA, stall and crash per aircraft. Needs a local static server on :8765 (python3 -m http.server 8765).
// Usage: NODE_PATH=$(npm root -g) node tools/takeoff-test.cjs a320neo b777-300er c172 atr72-600 f16c
const { chromium } = require('playwright');
(async () => {
  const ids = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  for (const ac of ids) {
    const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
    await ctx.addInitScript((ac) => { localStorage.setItem('openskies.settings', JSON.stringify({ scenery: 'lite', quality: 'low', traffic: false }));
      localStorage.setItem('openskies.plan', JSON.stringify({ acId: ac, airport: 'KDFW', start: 'runway', hour: 12, weather: 'clear', fuel: 50, payload: 50, windDir: 0, windSpd: 0, turb: 0 })); }, ac);
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
    let res = '';
    try {
      await p.goto('http://127.0.0.1:8765/', { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => !document.getElementById('menu').classList.contains('hidden'), null, { timeout: 90000 });
      await p.click('#tileFly'); await p.waitForTimeout(400); await p.selectOption('#startSel', 'runway'); await p.click('#flyBtn');
      await p.waitForFunction(() => window.__app?.flying, null, { timeout: 150000 });
      await p.waitForTimeout(1500);
      // scripted pilot: full power, rotate at Vr (pitch to ~10 deg), gear up with positive climb, hold 10 deg
      res = await p.evaluate(async () => {
        const app = window.__app, fm = app.fm, vr = fm.vspeeds().vr;
        const inp = app.input || null;
        let pitchCmd = 0;
        const orig = window.__pollOrig || null;
        // override input polling via the controls object each frame
        // replace the keyboard: the game polls input and steps the physics in the same frame
        const { Input } = await import('./js/input.js');
        const origPoll = Input.prototype.poll;
        Input.prototype.poll = function (dt, f) { const c = origPoll.call(this, dt, f); return { ...c, pitch: pitchCmd, roll: Math.max(-1, Math.min(1, -f.out.roll / 20)), yaw: 0 }; };
        const hold = { restore: () => { Input.prototype.poll = origPoll; } };
        fm.parkingBrake = false; fm.ctl.throttle = 1; for (const e of fm.engines) if (e.ab !== undefined) e.abArm = true;
        const t0 = performance.now(); let rot = null, lift = null, gearUp = null, maxAoa = 0, stalled = false, crashed = false, log = [];
        const simT = () => fm.time;
        const s0 = simT();
        while (simT() - s0 < 75) {
          await new Promise((r) => setTimeout(r, 50));
          const o = fm.out;
          if (app.crashed) { crashed = true; break; }
          if (!rot && o.ias >= vr) rot = { t: simT() - s0, ias: Math.round(o.ias) };
          if (rot) { const dp = o.pitch - (window.__lp ?? o.pitch); window.__lp = o.pitch; pitchCmd = Math.max(-0.6, Math.min(0.6, (10 - o.pitch) * 0.04 - dp * 0.25 - (o.alpha > 13 ? 0.3 : 0))); }
          if (!lift && !fm.onGround && rot) lift = { t: +(simT() - s0).toFixed(1), ias: Math.round(o.ias) };
          if (lift && !gearUp && o.vs > 300 && o.agl > 50) { gearUp = +(simT() - s0).toFixed(1); if (!fm.ac.geo.fixedGear) fm.gearDown = false; }
          if (rot) log.push([+(simT() - s0).toFixed(1), Math.round(o.ias), +o.pitch.toFixed(1), +o.alpha.toFixed(1), Math.round(o.agl), Math.round(o.vs), fm.onGround ? 'G' : 'A']);
          if (!fm.onGround) maxAoa = Math.max(maxAoa, o.alpha);
          if (o.stall) stalled = true;
          if (performance.now() - t0 > 600000) break;
        }
        hold.restore();
        const o = fm.out;
        return { vr: Math.round(vr), rot, lift, gearUp, gearPos: +fm.gearPos.toFixed(2), alt: Math.round(o.agl), ias: Math.round(o.ias), vs: Math.round(o.vs), maxAoa: +maxAoa.toFixed(1), stalled, crashed, reason: fm.crashed, pitch: +o.pitch.toFixed(1), track: log.slice(-12), simT: Math.round(simT() - s0) };
      });
    } catch (e) { errs.push('TEST ' + e.message.slice(0, 120)); }
    console.log(ac.padEnd(10), JSON.stringify(res), errs.length ? 'ERRORS ' + errs.join(' | ') : 'no errors');
    await ctx.close();
  }
  await b.close();
})();
