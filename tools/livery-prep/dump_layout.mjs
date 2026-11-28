// Dump the procedural builder's fuselage profile / fin box / nose position for an aircraft type, as the
// cfg keys bl_prepare.py / bl_fg_airliner.py need (profile [xn, cz, ht, hw], finBox, xcg = model x of the nose).
// Usage: node tools/livery-prep/dump_layout.mjs <aircraft-id>   (built as a `detailed` type)
import { getAircraft } from '../../js/data/aircraft.js';
import { buildAircraft } from '../../js/model/builder.js';
const ac = { ...getAircraft(process.argv[2]) };
ac.detailed = ac.detailed || { glb: '', meta: '' };
const { layout, physics } = buildAircraft(ac);
const r = (v) => Math.round(v * 1e4) / 1e4;
const prof = [];
for (let i = 0; i <= 200; i++) {
  const xn = (layout.L * i) / 200, p = layout.profile(Math.min(xn, layout.L - 1e-3));
  prof.push([r(xn), r(p.cz), r(p.ht), r(p.hw)]);
}
const f = layout.fin;
const out = { id: ac.id, length: ac.length, span: ac.span, diameter: ac.geo.d, height: ac.geo.dh || ac.geo.d, xcg: layout.xcg,
  noseModelX: layout.xcg, groundZ: physics.groundZ, eye: physics.eye, gear: physics.gear,
  finBox: [f.xMin, f.xMax, f.zRoot, f.h], fin: f, profile: prof };
console.log(JSON.stringify(out));
