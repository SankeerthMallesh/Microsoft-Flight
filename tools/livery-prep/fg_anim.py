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
# baked drivers: name, property regex, reference value (the modelled pose: gear down, reversers stowed)
DRIVERS = [('gear', GEAR, 1.0), ('reverser', REV, 0.0)]
N_SAMPLES = 21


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


def build(objs, A, S, xcg, plugs, group_of, level_dz, centroid):
    """Returns (surface_groups, gear_groups): lists of (node_name, [objects], meta_entry)."""
    surfaces, gears = {}, {}
    for o in objs:
        raw = json.loads(o.get('fg_anim', '[]')) if o.get('fg_anim') else []
        if not raw: continue
        key = group_of.get(o.name)
        chain = [to_model(r, A, S, xcg, plugs, level_dz.get(key, 0.0)) for r in raw if r['type'] in ('rotate', 'translate')]
        drv = next((d for d in DRIVERS if any(d[1].search(r['prop']) for r in chain)), None)
        if drv:
            sig = drv[0] + json.dumps([[r['type'], r['prop'], [round(x, 3) for x in r['c']], [round(x, 4) for x in r['v']], r.get('table'), r.get('factor'), r.get('offset')] for r in chain])
            gears.setdefault((key, sig), {'objs': [], 'chain': chain, 'key': key, 'drv': drv})['objs'].append(o)
            continue
        if key: continue  # other gear-group animations (steering, compression) stay with the static leg
        # surface type by priority (a roll spoiler is a spoiler, a flaperon a flap), hinge = its first rotate animation
        typ, rec = None, None
        for t in PRIORITY:
            rx = dict((tt, r) for r, tt in SURF)[t]
            # the control name says what it is; for generic multiplayer channels (A320: sim/multiplay/generic/float[6]) use
            # the animation's name ("Left aileron") or its object names ("AileronL", "Rudder") instead
            label = lambda r: r['prop'] if not GENERIC.search(r['prop']) else ' '.join([r.get('name') or ''] + (r.get('objs') or []))
            rot = [r for r in chain if r['type'] == 'rotate' and not TRIM.search(r['prop']) and rx.search(label(r))]
            if rot: typ, rec = t, rot[0]; break
        if not typ: continue
        sig = (typ, tuple(round(x, 2) for x in rec['c']), tuple(round(x, 3) for x in rec['v']))
        g = surfaces.setdefault(sig, {'objs': [], 'rec': rec, 'typ': typ, 'chain': chain})
        g['objs'].append(o)

    out_s = []
    for n, g in enumerate(surfaces.values()):
        typ, rec = g['typ'], g['rec']
        cs = [centroid(o) for o in g['objs']]
        cy = sum(c.y for c in cs) / len(cs)
        side = 0 if typ == 'rudder' else (1 if cy >= 0 else -1)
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
        out_s.append((ent['node'], g['objs'], ent))

    out_g = []
    for n, g in enumerate(gears.values()):
        chain = g['chain']; dname, drx, ref = g['drv']
        down_inv = chain_matrix(chain, ref, drx).inverted_safe()
        mats = []
        for i in range(N_SAMPLES):
            M = chain_matrix(chain, i / (N_SAMPLES - 1), drx) @ down_inv
            mats.append([round(M[r][c], 5) for c in range(4) for r in range(4)])  # column-major
        moving = any(abs(a - b) > 1e-4 for m in mats for a, b in zip(m, mats[-1]))
        if not moving: continue
        name = f"rev_a{n}" if dname == 'reverser' else f"{g['key'] or 'door'}_a{n}"
        ent = {'node': name, 'gear': g['key'], 'm': mats}
        if dname != 'gear': ent['driver'] = dname
        out_g.append((name, g['objs'], ent))
    return out_s, out_g
