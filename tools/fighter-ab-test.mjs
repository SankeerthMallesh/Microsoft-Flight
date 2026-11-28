// Fighter check: each fighter must hold FL350 on the autopilot at full afterburner (supersonic) without diving.
//   node tools/fighter-ab-test.mjs
import { FlightModel } from '../js/sim/flightmodel.js';
import { Autopilot } from '../js/sim/autopilot.js';
import { Systems } from '../js/sim/systems.js';
import { buildAircraft } from '../js/model/builder.js';
import { getAircraft } from '../js/data/aircraft.js';
import { FT, isa } from '../js/sim/math.js';
const DT = 1 / 60;
for (const id of ['f22a', 'f15c', 'f16c', 'fa18ef', 'f35a', 'f14d']) {
  const ac = getAircraft(id), phys = buildAircraft(ac).physics;
  const fm = new FlightModel(ac, phys); fm.assist = 'assisted';
  const ap = new Autopilot(fm); ap.on(() => {}); const sys = new Systems(fm); fm.systems = sys;
  const altMsl = 35000 * FT;
  fm.reset({ h: altMsl, groundH: 0, heading: 0, flapIndex: 0, gearDown: false });
  sys.setState('air');
  const atm = isa(altMsl, 0); fm.vel = [0.9 * atm.a, 0, 0]; fm.calcOutputs(atm, [0, 0, 0]);
  ap.sync(); ap.alt = 35000; ap.vert = 'ALT'; ap.lat = 'HDG'; ap.hdg = 0; ap.engaged = true; ap.at = false;
  for (const e of fm.engines) e.n1 = 100;
  let minAlt = 1e9, maxAlt = 0, maxM = 0, t = 0;
  while (t < 300) { fm.ctl.throttle = 1; ap.update(DT); fm.step(DT); t += DT; if (t > 20) { minAlt = Math.min(minAlt, fm.out.alt); maxAlt = Math.max(maxAlt, fm.out.alt); } maxM = Math.max(maxM, fm.out.mach); }
  console.log(id.padEnd(7), 'alt', Math.round(fm.out.alt), 'range', Math.round(minAlt), '-', Math.round(maxAlt), 'mach', fm.out.mach.toFixed(2), 'max', maxM.toFixed(2), 'pitch', (fm.out.pitch ?? 0).toFixed(1), 'ab', fm.engines[0].ab?.toFixed(2), fm.crashed || '');
}
