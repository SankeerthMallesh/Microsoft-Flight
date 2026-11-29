# fg_anim.py: turn FlightGear animations (recorded by tools/fg-cockpit/bl_fg.py as o['fg_anim']) into OpenSkies moving parts.
#  - control surfaces (ailerons, elevators, rudder, flaps, slats, spoilers/speedbrakes) -> separate nodes + hinge lines in
#    meta.surfaces (same format as models/f22a.meta.json; js/world.js animateParts drives them from the flight model)
#  - landing gear legs, bogies and doors driven by gear/gear[n]/position-norm -> separate nodes whose FlightGear animation
#    chain is evaluated at 21 gear positions; meta.gearAnim stores the transforms relative to gear-down (identity when
#    down, so contacts and the static pose are unchanged). js/world.js interpolates them with the gear position.
# All geometry is in model coordinates (x forward, y left, z up), after the exporter's alignment matrix and fuselage plugs.
import json, math, re
from mathutils import Matrix, Vector

SURF = [  # property regex -> surface type (trim channels are ignored)
    (re.compile(r'aileron(?!-trim)', re.I), 'aileron'),
    (re.compile(r'elevator(?!-trim)', re.I), 'elevator'),
    (re.compile(r'rudder(?!-trim)', re.I), 'rudder'),
    (re.compile(r'slat', re.I), 'slat'),
    (re.compile(r'flap', re.I), 'flap'),
    (re.compile(r'speedbrake|spoiler|lift-dump|ground-spoiler', re.I), 'spoiler'),
]
# a roll spoiler is a spoiler; an aileron that also droops with the flaps (747-8 inboard) is an aileron
PRIORITY = ['spoiler', 'aileron', 'flap', 'slat', 'elevator', 'rudder']
GENERIC = re.compile(r'multiplay/generic|^sim/model/|/float\[|/int\[', re.I)
GEAR = re.compile(r'gear/gear\[\d+\]/position-norm|gear/gear-pos-norm|gear/position-norm', re.I)
TRIM = re.compile(r'trim', re.I)
REV = re.compile(r'reverser-pos-norm|reverser-position|reverse-pos|/reverser$', re.I)
SWEEP = re.compile(r'wing-sweep', re.I)
NOZZLE = re.compile(r'nozzle-pos-norm', re.I)
# baked drivers: name, property regex, reference value (the modelled pose: gear down, reversers stowed, nozzles at 0,
# wings at the sweep the table maps to 0 deg - found from the table, None)
DRIVERS = [('gear', GEAR, 1.0), ('reverser', REV, 0.0), ('sweep', SWEEP, None), ('nozzle', NOZZLE, 0.0)]
N_SAMPLES = 21
WHEELSPIN = re.compile(r'rollspeed|wheel.*(speed|spin|rot)|gear\[\d+\]/.*spin', re.I)
FLEX = re.compile(r'wingflex', re.I)  # aircraft/wingflex (A330: lift force), sim/systems/wingflexer/z-m (777/787/A350)
FLEX_F = [i * 0.25 - 0.5 for i in range(13)]  # baked lift fractions: -0.5 .. 2.5 (1 = level flight)
FAN = re.compile(r'engines/engine\[\d+\]/(n1|n2|fan|rpm|thrust-rpm)', re.I)
STEER = re.compile(r'steer|tiller|controls/flight/rudder|rudder-pos', re.I)


def value(rec, x):
    """FlightGear animation output (deg or m) for property value x."""
    t = rec.get('table')
    if t:
        t = sorted(t)
        if x <= t[0][0]: return t[0][1]
        if x >= t[-1][0]: return t[-1][1]
        for (a, da), (b, db) in zip(t, t[1:]):
            if a <= x <= b: return da + (db - da) * (x - a) / (b - a or 1)
    v = x * (rec.get('factor') if rec.get('factor') is not None else 1.0) + (rec.get('offset') or 0.0)
    if rec.get('min') is not None: v = max(rec['min'], v)
    if rec.get('max') is not None: v = min(rec['max'], v)
    return v


def to_model(rec, A, S, xcg, plugs, dz):
    """FG world record -> model coordinates (hinge point through the alignment, plugs and gear levelling)."""
    c = A @ Vector(rec['c'])
    for cut, dL in plugs:
        if xcg - c.x > cut: c.x -= dL
    c.z += dz
    v = (A.to_3x3() @ Vector(rec['v'])).normalized()
    r = dict(rec); r['c'] = c; r['v'] = v; r['S'] = S
    return r


def rec_matrix(r, x):
    d = value(r, x)
    if r['type'] == 'rotate':
        return Matrix.Translation(r['c']) @ Matrix.Rotation(math.radians(d), 4, r['v']) @ Matrix.Translation(-r['c'])
    if r['type'] == 'translate':
        return Matrix.Translation(r['v'] * d * r['S'])
    return Matrix.Identity(4)  # spin: not baked


def chain_matrix(chain, gear_x, rx=GEAR):
    M = Matrix.Identity(4)
    for r in chain:  # declaration order = innermost first
        x = gear_x if rx.search(r['prop']) else 0.0
        M = rec_matrix(r, x) @ M
    return M


def build(objs, A, S, xcg, plugs, group_of, level_dz, centroid, flex_k=0.04):
    """Returns (surface_groups, gear_groups, fan_groups): lists of (node_name, [objects], meta_entry)."""
    surfaces, gears, fans, flexes, fsets = {}, {}, {}, {}, {}
    def fsig(o_chain):  # wing-flex chain of an object -> set key (objects flexing the same way share a set)
        fx = [r for r in o_chain if r['type'] == 'rotate' and FLEX.search(r['prop'])]
        if not fx: return None
        k = json.dumps([[r['prop'], [round(x, 3) for x in r['c']], [round(x, 4) for x in r['v']], r.get('factor'), r.get('offset'), r.get('table')] for r in fx])
        fsets.setdefault(k, {'chain': fx, 'objs': []})
        return k
    for o in objs:
        raw = json.loads(o.get('fg_anim', '[]')) if o.get('fg_anim') else []
        if not raw: continue
        key = group_of.get(o.name)
        conv = [to_model(r, A, S, xcg, plugs, level_dz.get(key, 0.0)) for r in raw if r['type'] in ('rotate', 'translate', 'spin')]
        chain = [r for r in conv if r['type'] != 'spin']
        fk = fsig(chain)
        if fk: fsets[fk]['objs'].append(o)
        drv = next((d for d in DRIVERS if any(d[1].search(r['prop']) for r in chain)), None)
        # gear parts also carry wheel spin (rolling) and nose-wheel steering, played back at runtime on top of the retraction
        spin = next((r for r in conv if r['type'] == 'spin' and WHEELSPIN.search(r['prop'])), None) if (key or (drv and drv[0] == 'gear')) else None
        steer = next((r for r in chain if r['type'] == 'rotate' and STEER.search(r['prop'])), None) if (key or (drv and drv[0] == 'gear')) else None
        if drv or spin or steer:
            cs = lambda r: [round(x, 3) for x in r['c']] + [round(x, 4) for x in r['v']] if r else None
            sig = (drv[0] if drv else 'static') + json.dumps([[r['type'], r['prop'], cs(r), r.get('table'), r.get('factor'), r.get('offset')] for r in chain]) + json.dumps([cs(spin), cs(steer)])
            gears.setdefault((key, sig, fk), {'objs': [], 'chain': chain, 'key': key, 'drv': drv, 'spin': spin, 'steer': steer, 'flex': fk})['objs'].append(o)
            continue
        if key: continue  # other gear-group animations (steering, compression) stay with the static leg
        # engine fans / spinners spun by N1: one node per fan (hub on the spin axis)
        fan = next((r for r in conv if r['type'] == 'spin' and FAN.search(r['prop'])), None)
        if fan:
            fans.setdefault((tuple(round(x, 1) for x in fan['c']), fk), {'objs': [], 'rec': fan, 'flex': fk})['objs'].append(o)
            continue
        # surface type by priority (a roll spoiler is a spoiler, a flaperon a flap), hinge = its first rotate animation
        typ, rec = None, None
        for t in PRIORITY:
            rx = dict((tt, r) for r, tt in SURF)[t]
            # the control name says what it is; for generic multiplayer channels (A320: sim/multiplay/generic/float[6]) use
            # the animation's name ("Left aileron") or its object names ("AileronL", "Rudder") instead
            label = lambda r: r['prop'] if not GENERIC.search(r['prop']) else ' '.join([r.get('name') or ''] + (r.get('objs') or []))
            rot = [r for r in chain if r['type'] == 'rotate' and not TRIM.search(r['prop']) and rx.search(label(r))]
            if rot: typ, rec = t, rot[0]; break
        if not typ:
            if fk: flexes.setdefault(fk, []).append(o)  # plain wing section: flexes only
            continue
        sig = (typ, tuple(round(x, 2) for x in rec['c']), tuple(round(x, 3) for x in rec['v']), fk)
        g = surfaces.setdefault(sig, {'objs': [], 'rec': rec, 'typ': typ, 'chain': chain, 'flex': fk})
        g['objs'].append(o)

    out_s = []
    for n, g in enumerate(surfaces.values()):
        typ, rec = g['typ'], g['rec']
        cs = [centroid(o) for o in g['objs']]
        cy = sum(c.y for c in cs) / len(cs)
        side = 0 if typ == 'rudder' else (1 if cy >= 0 else -1)
        # a speedbrake on the centre line (F-15 dorsal brake) is not a roll spoiler: own type, deploys with the speedbrake only
        if typ == 'spoiler' and abs(cy) < 1.0 and re.search(r'speedbrake', rec['prop'], re.I): typ, side = 'speedbrake', 1
        v = Vector(rec['v'])
        if typ == 'rudder':
            if v.z < 0: v = -v
        elif v.y * (side or 1) < 0: v = -v
        span = max(1.0, max(abs((c - rec['c']).dot(v)) for c in cs) * 2)
        p0 = Vector(rec['c']); p1 = p0 + v * span
        ent = {'node': f'surf_{typ}_{n}', 'type': typ, 'side': side, 'p0': [round(x, 4) for x in p0], 'p1': [round(x, 4) for x in p1]}
        t = rec.get('table')
        mx = max(abs(d) for _, d in t) if t else abs(value(rec, 1.0))
        if 2 <= mx <= 70: ent['maxDeg'] = round(mx, 1)
        if typ == 'flap':  # Fowler travel: FlightGear translate along the track at full flap
            sl = Vector((0, 0, 0))
            for r in g['chain']:
                if r['type'] == 'translate' and SURF[4][0].search(r['prop']): sl += r['v'] * value(r, 1.0) * r['S']
            ent['slide'] = [round(x, 4) for x in sl]
            ent['chord'] = 0.001  # no generic slide: the FlightGear track is used instead
        if g.get('flex'): ent['flexKey'] = g['flex']
        out_s.append((ent['node'], g['objs'], ent))

    out_g = []
    for n, g in enumerate(gears.values()):
        chain = g['chain']
        mats, dname = None, 'gear'
        if g['drv']:
            dname, drx, ref = g['drv']
            if ref is None:  # e.g. F-14 sweep: the table's first index is the modelled 20 deg position
                ref = min((r['table'][0][0] for r in chain if drx.search(r['prop']) and r.get('table')), default=0.0)
            down_inv = chain_matrix(chain, ref, drx).inverted_safe()
            mats = []
            for i in range(N_SAMPLES):
                M = chain_matrix(chain, i / (N_SAMPLES - 1), drx) @ down_inv
                mats.append([round(M[r][c], 5) for c in range(4) for r in range(4)])  # column-major
            if not any(abs(a - b) > 1e-4 for m in mats for a, b in zip(m, mats[-1])): mats = None
        ent = {'node': None, 'gear': g['key'], 'm': mats}
        sp, st = g['spin'], g['steer']
        if sp:  # axle through the hub, pointing left (+y), so a positive angle rolls the wheel forward
            v = Vector(sp['v']); v = -v if v.y < 0 else v
            c = Vector(sp['c'])
            r = max((((ve.co - c) - (ve.co - c).dot(v) * v).length for o in g['objs'] for ve in o.data.vertices), default=0)
            if 0.12 < r < 2.5: ent['spin'] = {'c': [round(x, 4) for x in c], 'v': [round(x, 4) for x in v], 'r': round(r, 3)}
        if st:  # steering axis pointing up (+z): a right turn is a negative angle
            v = Vector(st['v']); v = -v if v.z < 0 else v
            if abs(v.z) > 0.7: ent['steer'] = {'c': [round(x, 4) for x in st['c']], 'v': [round(x, 4) for x in v]}
        if mats is None and 'spin' not in ent and 'steer' not in ent: continue
        name = {'reverser': f'rev_a{n}', 'sweep': f'sweep_a{n}', 'nozzle': f'noz_a{n}'}.get(dname) or f"{g['key'] or 'door'}_{'a' if mats else 'w'}{n}"
        ent['node'] = name
        if dname != 'gear': ent['driver'] = dname
        if dname == 'nozzle':
            m = next((re.search(r'engine\[(\d+)\]', r['prop']) for r in chain if NOZZLE.search(r['prop'])), None)
            ent['eng'] = int(m.group(1)) if m else 0
        if g.get('flex'): ent['flexKey'] = g['flex']
        out_g.append((name, g['objs'], ent))
    out_f = []
    for n, g in enumerate(fans.values()):
        r = g['rec']; v = Vector(r['v']); v = -v if v.x < 0 else v  # axis pointing forward
        if abs(v.x) < 0.8: continue
        ent = {'node': f'fanspin_{n}', 'c': [round(x, 4) for x in r['c']], 'v': [round(x, 4) for x in v]}
        if g.get('flex'): ent['flexKey'] = g['flex']
        out_f.append((f'fanspin_{n}', g['objs'], ent))
    # wing flex: plain wing sections become nodes; every set is baked at lift fractions FLEX_F, scaled so that in level
    # flight (lift = weight) the tip of the outermost section rises flex_k x its distance from the centre line
    out_x, sets_meta = [], []
    used = [k for k in fsets if fsets[k]['objs']]
    if used:
        tip = max(((abs(v.co.y), k, v.co.copy()) for k in used for o in fsets[k]['objs'] for v in o.data.vertices), key=lambda t: t[0])
        ymax, tk, tp = tip
        ch = fsets[tk]['chain']
        slope = (chain_matrix(ch, 1.0, FLEX) @ tp).z - (chain_matrix(ch, 0.0, FLEX) @ tp).z
        x1g = flex_k * ymax / slope if abs(slope) > 1e-12 else 0.0
        idx = {}
        for k in used:
            idx[k] = len(sets_meta)
            mats = []
            for f in FLEX_F:
                M = chain_matrix(fsets[k]['chain'], f * x1g, FLEX)
                mats.append([round(M[r][c], 5) for c in range(4) for r in range(4)])
            sets_meta.append({'m': mats})
        for _, _, e in out_s + out_g + out_f:
            if 'flexKey' in e: e['flex'] = idx[e.pop('flexKey')]
        for n, (k, L) in enumerate(flexes.items()):
            out_x.append((f'flex_{n}', L, {'node': f'flex_{n}', 'flex': idx[k]}))
        print('wing flex: %d sets, tip y %.1f m, 1 g input %.4g' % (len(sets_meta), ymax, x1g))
    else:
        for _, _, e in out_s + out_g + out_f: e.pop('flexKey', None)
    return out_s, out_g, out_f, out_x, sets_meta
