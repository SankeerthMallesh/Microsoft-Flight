# Export a FlightGear airliner exterior as a livery-mappable OpenSkies `detailed:` GLB + meta.
# Usage: bl/bin/python -I bl_fg_airliner.py -- in.blend out.glb cfg.json layout.json
#   in.blend    from tools/fg-cockpit/bl_fg.py (exterior .ac files only)
#   layout.json from `node tools/livery-prep/dump_layout.mjs <id>` (builder nose x, length, fin layout)
# What it does:
#  - same alignment as bl_fg_cockpit.py / bl_fg_exterior.py (exterior/extNames/xcg/groundFG/groundZ), so an existing
#    3D cockpit exported from the same FlightGear model lines up; optional `scale`, fuselage `plugs` (stretch variants)
#  - fuselage objects -> LIVERY material with UVs in the painter's atlas layout (sides: u = x / L, v from the angle
#    around the measured cross-section; fin: chord/height fractions mapped onto the builder fin), so any livery paints on
#  - `decal`: windows / doors / markings cut out of a blank FlightGear livery by a high-pass filter, put on a thin
#    alpha-masked shell over the fuselage (DECAL material) so the real model's doors and windows show over every livery
#  - engine cowls -> ENGINE_PAINT, gear legs grouped into hideable gearN/gearL/gearR nodes with wheel contacts
import bpy, bmesh, sys, re, json, math, os
from mathutils import Matrix, Vector
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

argv = sys.argv[sys.argv.index('--') + 1:]
blend, out, cfgp, layp = argv[:4]
cfg = json.load(open(cfgp)); lay = json.load(open(layp))
cfgdir = os.path.dirname(os.path.abspath(cfgp))
bpy.ops.wm.open_mainfile(filepath=blend)
objs = [o for o in bpy.data.objects if o.type == 'MESH']
full = lambda o: o.get('src', '') + ':' + o.name
rx = lambda k, d='^$': re.compile(cfg.get(k, d))

# ---------------------------------------------------------------- alignment (FG: x aft, y right, z up)
ext = [o for o in objs if o.get('src') == cfg['exterior'] and re.search(cfg.get('extNames', ''), o.name)]
xs = [(o.matrix_world @ v.co).x for o in ext for v in o.data.vertices]
noseFG = cfg.get('noseFG', min(xs))
czFG = cfg['groundFG'] - cfg['groundZ']
xcg = cfg['xcg']; S = cfg.get('scale', 1.0)
# model = (-(x - nose) * S + xcg, -y * S, (z - czFG) scaled about the ground plane)
gF, gZ = cfg['groundFG'], cfg['groundZ']
A = Matrix(((-S, 0, 0, xcg + noseFG * S), (0, -S, 0, 0), (0, 0, S, gZ - gF * S), (0, 0, 0, 1)))
keep = rx('keep', '.'); drop = rx('drop')
for o in list(objs):
    if not keep.search(o.get('src', '')) or drop.search(full(o)) or not len(o.data.polygons): bpy.data.objects.remove(o, do_unlink=True)
objs = [o for o in bpy.data.objects if o.type == 'MESH']
for o in objs:
    if o.data.users > 1: o.data = o.data.copy()
    o.data.transform(A @ o.matrix_world); o.matrix_world = Matrix.Identity(4); o.data.update()
# fuselage plugs for stretched variants: [[xn_cut, dL], ...] (distance from the nose, metres); everything aft moves back
for cut, dL in cfg.get('plugs', []):
    for o in objs:
        for v in o.data.vertices:
            if xcg - v.co.x > cut: v.co.x -= dL
        o.data.update()
print('nose FG', noseFG, 'objects', len(objs))
# optional `props`: regex of propeller objects. Their hub centres (bbox centres, model space) go into meta.props and
# the objects are removed: the game spins its own procedural propellers at those hubs (static FG blades would freeze)
prop_hubs = []
if cfg.get('props'):
    prx = re.compile(cfg['props'])
    for o in [o for o in objs if prx.search(full(o))]:
        vs = [v.co for v in o.data.vertices]
        prop_hubs.append([(min(v[k] for v in vs) + max(v[k] for v in vs)) / 2 for k in range(3)])
        bpy.data.objects.remove(o, do_unlink=True)
    objs = [o for o in bpy.data.objects if o.type == 'MESH']
    prop_hubs.sort(key=lambda h: -h[1])
    print('prop hubs', prop_hubs)

L = lay['length']
match = lambda k: [o for o in objs if re.search(cfg[k], full(o))] if cfg.get(k) else []
fus, fin = match('fuselage'), match('fin')
fus_set, fin_set = set(fus), set(fin)

# ---------------------------------------------------------------- materials: blank livery texture, glass, dark parts
for name, path in cfg.get('baseTex', {}).items():
    for im in bpy.data.images:
        if name in (im.filepath or im.name):
            p = os.path.join(cfgdir, path) if not os.path.isabs(path) else path
            q = os.path.splitext(out)[0] + '-base-' + re.sub(r'\W', '', name) + '.png'
            Image.open(p).convert('RGB').save(q)
            im2 = bpy.data.images.load(q); im2.pack(); im.user_remap(im2); print('base texture', name, '->', p)
def flat(name, rgb, rough=0.5, metal=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Alpha'].default_value = alpha
    if alpha < 1:
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    return m
def setmat(o, m):
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.material_index = 0
for key, mname, rgb, rough, metal in (('glass', 'GLASS', (0.035, 0.045, 0.06), 0.06, 0.3), ('dark', 'DARK', (0.08, 0.08, 0.09), 0.6, 0.0),
                                       ('grey', 'GREY', (0.55, 0.57, 0.6), 0.45, 0.2)):
    for o in match(key): setmat(o, flat(mname, rgb, rough, metal))
# engine cowls: livery engine colour; faces aft of `engineAft` (distance from the nose, or list per engine y band
# [[|y|min, |y|max, xn], ...]) are exhaust plugs / nozzles and get bare metal
eaft = cfg.get('engineAft')
for o in match('engine'):
    m = flat('ENGINE_PAINT', (0.85, 0.86, 0.88), 0.35, 0.1); setmat(o, m)
    if eaft is None: continue
    o.data.materials.append(flat('METAL', (0.42, 0.43, 0.45), 0.35, 0.6))
    for p in o.data.polygons:
        c = p.center; xn = xcg - c.x
        lim = eaft if not isinstance(eaft, list) else next((b[2] for b in eaft if b[0] <= abs(c.y) < b[1]), 1e9)
        if xn > lim: p.material_index = 1
for o in match('wingPaint'):
    setmat(o, flat('WING_PAINT', (0.76, 0.78, 0.81), 0.45, 0.1))

# ---------------------------------------------------------------- fuselage: subdivide long edges (UVs are re-derived per vertex)
maxe = cfg.get('maxEdge', 1.2)
for o in fus:
    bm = bmesh.new(); bm.from_mesh(o.data)
    for _ in range(4):
        long = [e for e in bm.edges if e.calc_length() > maxe]
        if not long: break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=False)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(o.data); bm.free(); o.data.update()

# measured cross-section along the fuselage: crown/keel z near the centre line, half width
pts = np.array([[v.co.x, v.co.y, v.co.z] for o in fus for v in o.data.vertices])
xn_all = xcg - pts[:, 0]
NB = 400; edges = np.linspace(0, L, NB + 1); prof = []
for i in range(NB):
    sel = pts[(xn_all >= edges[i] - 0.4) & (xn_all < edges[i + 1] + 0.4)]
    if len(sel) < 4: prof.append(None); continue
    hw = np.abs(sel[:, 1]).max()
    c = sel[np.abs(sel[:, 1]) < max(0.25 * hw, 0.08)]
    if len(c) < 2: c = sel
    prof.append([c[:, 2].max(), c[:, 2].min(), hw])
# fill gaps, then smooth; the keel is limited to the builder's relative depth so a wing-body fairing does not drag
# the cheat lines down (the builder profile has its own, smaller, fairing bump)
last = next(p for p in prof if p)
for i in range(NB):
    if prof[i] is None: prof[i] = last
    last = prof[i]
P = np.array(prof)
k = cfg.get('profSmooth', 5); ker = np.ones(2 * k + 1) / (2 * k + 1)  # `profSmooth`: half-width in bins (L / 400 each)
Ps = np.stack([np.convolve(np.pad(P[:, j], k, mode='edge'), ker, mode='valid') for j in range(3)], 1)
top, bot, HW = Ps[:, 0], Ps[:, 1], Ps[:, 2]
H0 = (np.percentile(top, 50) - np.percentile(bot, 50)) / 2
bpro = np.array(lay['profile'])  # [xn, cz, ht, hw]
xc = (edges[:-1] + edges[1:]) / 2
b_ht = np.interp(xc, bpro[:, 0], bpro[:, 2]); b_H = np.percentile(bpro[:, 2], 60)
bot = np.maximum(bot, top - 2 * b_ht / b_H * H0 * cfg.get('keelK', 1.0))
# `robustProfile`: in the constant section (15-75 % of the length) a belly measured shallower than the median depth is
# a gap in the mesh (wing join, gear bay), not the real keel: hold the median depth there
if cfg.get('robustProfile'):
    mid = (xc_all := (edges[:-1] + edges[1:]) / 2) > 0.15 * L
    mid &= xc_all < 0.75 * L
    D = np.median((top - bot)[mid]); top_m = np.median(top[mid])
    bad = mid & (((top - bot) < 0.93 * D) | (np.abs(top - top_m) > 0.08 * D))
    top = np.where(bad, top_m, top); bot = np.where(bad, top_m - D, bot)
# `capTop`: 747-style upper-deck hump. The livery is laid out on the main-deck section, so the measured top is capped at the
# crown height of the constant section; the hump then maps as crown and the belly line stays below the lower-deck windows
if cfg.get('capTop'):
    xm = (edges[:-1] + edges[1:]) / 2
    crown = np.median(top[(xm > 0.45 * L) & (xm < 0.75 * L)])
    top = np.minimum(top, crown)
    bot = np.minimum(bot, top - 0.1)
CZ, HT = (top + bot) / 2, np.maximum((top - bot) / 2, 0.05)
# `builderProfile`: map against the builder's own section (the one the painter lays its stripes out on) instead of the measured
# one; for shapes far from it (747 nose + upper deck) the measured section moves the belly line up into the windows
if cfg.get('builderProfile'):
    CZ = np.interp(xc, bpro[:, 0], bpro[:, 1]); HT = np.maximum(np.interp(xc, bpro[:, 0], bpro[:, 2]), 0.05)
# half width for the angle around the section: the builder's width / height ratio at that station (the measured width is
# inflated by wing-body fairings)
RW = np.interp(xc, bpro[:, 0], bpro[:, 3]) / np.maximum(b_ht, 1e-3)
def section(xn):
    return np.interp(xn, xc, CZ), np.interp(xn, xc, HT)

liv_img = bpy.data.images.new('LIVERY_TEX', 4, 4)
liv = bpy.data.materials.new('LIVERY'); liv.use_nodes = True
bs = liv.node_tree.nodes['Principled BSDF']
tn = liv.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = liv_img
liv.node_tree.links.new(tn.outputs['Color'], bs.inputs['Base Color'])
bs.inputs['Roughness'].default_value = 0.32; bs.inputs['Metallic'].default_value = 0.05

# ---------------------------------------------------------------- decal shell (before the fuselage UVs are replaced)
dec = cfg.get('decal')
decal_objs = []
if dec:
    srcp = os.path.join(cfgdir, dec['tex']) if not os.path.isabs(dec['tex']) else dec['tex']
    im = Image.open(srcp).convert('RGB'); W, Hh = im.size
    dobjs = [o for o in fus if re.search(dec.get('objects', '.'), full(o))]
    # island mask: rasterise the decal faces' UVs (only faces using the livery texture)
    tex_ok = re.compile(dec.get('mats', '.'))
    mask = Image.new('L', (W, Hh), 0); dr = ImageDraw.Draw(mask)
    for o in dobjs:
        uvl = o.data.uv_layers.active.data
        for p in o.data.polygons:
            m = o.data.materials[p.material_index] if p.material_index < len(o.data.materials) else None
            if not m or not tex_ok.search(m.name): continue
            dr.polygon([((uvl[li].uv[0] % 1) * W, (1 - uvl[li].uv[1] % 1) * Hh) for li in p.loop_indices], fill=255)
    er = dec.get('erode', 5)
    mask = mask.filter(ImageFilter.MinFilter(2 * er + 1))
    a = np.asarray(im).astype(np.float32) / 255; mk = np.asarray(mask).astype(np.float32) / 255
    r = dec.get('radius', 14)
    def box1(x, ax):
        c = np.cumsum(np.pad(x, [(r + 1, r) if a == ax else (0, 0) for a in range(2)], mode='edge'), axis=ax, dtype=np.float64)
        sl = lambda s, e: tuple(slice(s, e) if a == ax else slice(None) for a in range(2))
        n = x.shape[ax]
        return ((c[sl(2 * r + 1, 2 * r + 1 + n)] - c[sl(0, n)]) / (2 * r + 1)).astype(np.float32)
    def blur(x): return box1(box1(box1(box1(x, 0), 1), 0), 1)
    nm = blur(mk) + 1e-4
    lum = a @ np.array([0.3, 0.55, 0.15], np.float32)
    bg = blur(lum * mk) / nm
    chroma = a.max(2) - a.min(2)
    diff = np.maximum(bg - lum, chroma * 0.6) * mk  # darker than the surrounding paint, or coloured (placards)
    t0, t1 = dec.get('thresh', [0.04, 0.14])
    al = np.clip((diff - t0) / (t1 - t0), 0, 1) * mk
    rgba = np.dstack([a, al]); rgba = (rgba * 255).astype(np.uint8)
    # crop to the used area
    ys, xs_ = np.nonzero(al > 0.02)
    x0, x1, y0, y1 = max(0, xs_.min() - 4), min(W, xs_.max() + 5), max(0, ys.min() - 4), min(Hh, ys.max() + 5)
    crop = Image.fromarray(rgba[y0:y1, x0:x1], 'RGBA')
    mxd = dec.get('maxTex', 4096)
    if max(crop.size) > mxd:
        f = mxd / max(crop.size); crop = crop.resize((int(crop.size[0] * f), int(crop.size[1] * f)), Image.LANCZOS)
    dpath = os.path.splitext(out)[0] + '-decal.png'; crop.save(dpath)
    alc = al[y0:y1, x0:x1]
    # integral image for a fast "any decal pixel inside this UV box" test
    ii = np.pad((alc > 0.06).astype(np.int32).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    def anyin(u0, u1, v0, v1):
        X0 = int(np.clip(math.floor(u0 * W) - x0, 0, x1 - x0)); X1 = int(np.clip(math.ceil(u1 * W) - x0 + 1, 0, x1 - x0))
        Y0 = int(np.clip(math.floor((1 - v1) * Hh) - y0, 0, y1 - y0)); Y1 = int(np.clip(math.ceil((1 - v0) * Hh) - y0 + 1, 0, y1 - y0))
        if X1 <= X0 or Y1 <= Y0: return False
        return ii[Y1, X1] - ii[Y0, X1] - ii[Y1, X0] + ii[Y0, X0] > 0
    dimg = bpy.data.images.load(dpath); dimg.pack()
    dm = bpy.data.materials.new('DECAL'); dm.use_nodes = True
    b = dm.node_tree.nodes['Principled BSDF']; t = dm.node_tree.nodes.new('ShaderNodeTexImage'); t.image = dimg
    dm.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color']); dm.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 0.3
    try: dm.surface_render_method = 'BLENDED'
    except Exception: pass
    off = dec.get('offset', 0.012)
    for o in dobjs:
        d = o.copy(); d.data = o.data.copy(); d.name = 'decal_' + o.name; bpy.context.scene.collection.objects.link(d)
        bm = bmesh.new(); bm.from_mesh(d.data); uvl = bm.loops.layers.uv.active
        kill = []
        for f in bm.faces:
            m = d.data.materials[f.material_index] if f.material_index < len(d.data.materials) else None
            us = [lp[uvl].uv[0] % 1 for lp in f.loops]; vs = [lp[uvl].uv[1] % 1 for lp in f.loops]
            if not m or not tex_ok.search(m.name) or max(us) - min(us) > 0.5 or not anyin(min(us), max(us), min(vs), max(vs)): kill.append(f)
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        for v in bm.verts:
            cz, _ = section(xcg - v.co.x)
            n = Vector((0, v.co.y, v.co.z - cz))
            if n.length > 1e-4: v.co += n.normalized() * off
        for f in bm.faces:
            f.material_index = 0
            for lp in f.loops:
                u, vv = lp[uvl].uv[0] % 1, lp[uvl].uv[1] % 1
                lp[uvl].uv = ((u * W - x0) / (x1 - x0), 1 - ((1 - vv) * Hh - y0) / (y1 - y0))
        bm.to_mesh(d.data); bm.free()
        d.data.materials.clear(); d.data.materials.append(dm)
        if len(d.data.polygons): decal_objs.append(d)
        else: bpy.data.objects.remove(d, do_unlink=True)
    print('decal faces', sum(len(d.data.polygons) for d in decal_objs), 'tex', crop.size)

# ---------------------------------------------------------------- livery UVs
F = lay['fin']
# optional `finSplit` {"z": model z, "xn": distance from the nose}: fuselage faces above z and aft of xn are fin
# (models whose fin is part of the fuselage mesh, e.g. the MD-11)
fsp = cfg.get('finSplit')
def in_fin(c): return fsp is not None and c.z > fsp['z'] and xcg - c.x > fsp['xn']
fl = [[xcg - v.co.x, v.co.y, v.co.z] for o in fin for v in o.data.vertices]
if fsp:
    for o in fus:
        for p in o.data.polygons:
            if in_fin(p.center): fl += [[xcg - o.data.vertices[i].co.x, o.data.vertices[i].co.y, o.data.vertices[i].co.z] for i in p.vertices]
fpts = np.array(fl) if fl else None
if fpts is not None:
    fin = fin or [None]
    fz0 = cfg.get('finRootZ', fsp['z'] if fsp else fpts[:, 2].min()); fz1 = fpts[:, 2].max(); fh = fz1 - fz0
    hs, les, tes = [], [], []
    for h0 in np.linspace(0.1, 0.92, 10):
        sel = fpts[np.abs((fpts[:, 2] - fz0) / fh - h0) < 0.05]
        if len(sel) < 2: continue
        hs.append(h0); les.append(sel[:, 0].min()); tes.append(sel[:, 0].max())
    leF = np.polyfit(hs, les, 1); teF = np.polyfit(hs, tes, 1)
    print('real fin root z', fz0, 'h', fh, 'LE', leF, 'TE', teF)
def lerp(a, b, t): return a + (b - a) * t
# The painter's livery atlas packs its strips edge to edge (fuselage right/left sides, fin sides): keep every UV a few texels
# inside its own strip, or texture filtering / mipmaps bleed the neighbouring strip in (red fin paint under a Delta nose,
# blue keel paint along the crown). 4096 x 2048 atlas: 6 texels.
EU, EV = 6 / 4096, 6 / 2048
def inset(u, b0, f, umax):
    return max(EU, min(umax - EU, u)), b0 + EV + max(0.0, min(1.0, f)) * (0.25 - 2 * EV)
def uv_fus(p, side):
    xn = xcg - p.x
    cz, ht = section(xn)
    # angle around the section (0 crown, pi keel) from height AND width: the same as acos(z / ht) for points on the
    # section, but points below a capped keel line (chin, fairings) no longer all clamp to the keel (ragged belly edge)
    hw = ht * float(np.interp(xn, xc, RW))
    th = math.atan2(abs(p.y) / max(hw, 1e-3), (p.z - cz) / ht)
    u = xn / L if side > 0 else 1 - xn / L
    return inset(u, (0.25 if side > 0 else 0), th / math.pi, 1.0)
def uv_fin(p, side):
    xn = xcg - p.x
    hf = (p.z - fz0) / fh
    le, te = np.polyval(leF, hf), np.polyval(teF, hf)
    a = (xn - le) / max(0.05, te - le)
    hc = max(0.0, min(1.0, hf))
    xb = lerp(lerp(F['rootLE'], F['tipLE'], hc), lerp(F['rootTE'], F['tipTE'], hc), a)
    uf = (xb - F['xMin']) / (F['xMax'] - F['xMin'])
    u = 0.5 * uf if side > 0 else 0.5 * (1 - uf)
    return inset(u, (0.5 if side > 0 else 0.75), 1 - hc, 0.5)
paint_mats = re.compile(cfg.get('paintMats', '.'))
nf = 0
for o in fus + [o for o in fin if o is not None]:
    kind = 'fin' if o in fin_set else 'fus'
    mats = [m.name if m else '' for m in o.data.materials]
    o.data.materials.append(liv); li = len(o.data.materials) - 1
    wi = None
    if kind == 'fus' and cfg.get('fusMaxY'):
        o.data.materials.append(flat('WING_PAINT', (0.76, 0.78, 0.81), 0.45, 0.1)); wi = len(o.data.materials) - 1
    bm = bmesh.new(); bm.from_mesh(o.data)
    uvl = bm.loops.layers.uv.verify()
    for f in bm.faces:
        if f.material_index < len(mats) and not paint_mats.search(mats[f.material_index]): continue
        c = f.calc_center_median(); side = 1 if c.y >= 0 else -1
        # optional `fusMaxY`: fuselage-object faces farther out than this (|y|, m) are wings merged into the fuselage
        # mesh; they keep their own material instead of the livery
        if kind == 'fus' and cfg.get('fusMaxY') and abs(c.y) > cfg['fusMaxY'] and not in_fin(c):
            f.material_index = wi; continue
        f.material_index = li; nf += 1
        fk = kind == 'fin' or (kind == 'fus' and in_fin(c))
        for lp in f.loops:
            u, v = (uv_fin if fk else uv_fus)(lp.vert.co, side)
            lp[uvl].uv = (max(0.001, min(0.999, u)), 1 - max(0.001, min(0.999, v)))
    bm.to_mesh(o.data); bm.free()
print('livery faces', nf)

# ---------------------------------------------------------------- gear groups + contacts
contacts, groups, level_dz = {}, {}, {}
for key, r in cfg.get('gear', {}).items():
    rr = re.compile(r); groups[key] = [o for o in objs if o.name in bpy.data.objects and rr.search(full(o))]
    tr = re.compile(cfg.get('tires', {}).get(key, r))
    pp = [v.co for o in groups[key] if tr.search(full(o)) for v in o.data.vertices]
    if not pp: print('no gear for', key); continue
    zmin = min(p.z for p in pp); low = [p for p in pp if p.z < zmin + 0.03]
    contacts[key] = [sum(p.x for p in low) / len(low), sum(p.y for p in low) / len(low), zmin]
if contacts and cfg.get('levelGear', True):
    # default: every leg down to the lowest wheel; `levelTo: "mains"` instead moves the other legs to the main gear
    # (FG models whose nose strut is modelled fully extended would otherwise lower the whole main gear)
    zl = contacts['gearL'][2] if cfg.get('levelTo') == 'mains' and 'gearL' in contacts else min(c[2] for c in contacts.values())
    for key, c in contacts.items():
        dz = zl - c[2]; level_dz[key] = dz
        if abs(dz) > 1e-4:
            for o in groups[key]: o.data.transform(Matrix.Translation((0, 0, dz)))
            c[2] = zl
print('contacts', contacts)
tr_ok = rx('transparent', 'transparent')
for m in bpy.data.materials:
    bn = m.node_tree.nodes.get('Principled BSDF') if m.node_tree else None
    if not bn: continue
    bn.inputs['Emission Strength'].default_value = 0.0
    texs = [n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE']
    if m.name != 'DECAL' and not any(t.image and tr_ok.search(t.image.name) for t in texs):
        for l in list(bn.inputs['Alpha'].links): m.node_tree.links.remove(l)
        bn.inputs['Alpha'].default_value = 1.0
        try: m.surface_render_method = 'DITHERED'
        except Exception: pass
def join(lst, name):
    lst = [o for o in lst if o.name in bpy.data.objects]
    if not lst: return None
    for o in bpy.data.objects: o.select_set(o in lst)
    bpy.context.view_layer.objects.active = lst[0]
    if len(lst) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name
    return ob
# moving parts from the FlightGear animations (control surfaces, gear retraction): separate nodes + meta (fg_anim.py)
anim_s, anim_g, anim_f, anim_x, flex_sets = [], [], [], [], []
if cfg.get('anim', True):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import fg_anim
    group_of = {o.name: k for k, l in groups.items() for o in l}
    def centroid(o):
        n = max(1, len(o.data.vertices)); return sum((v.co for v in o.data.vertices), Vector()) / n
    live = [o for o in bpy.data.objects if o.type == 'MESH' and o not in decal_objs and o.get('fg_anim')]
    anim_s, anim_g, anim_f, anim_x, flex_sets = fg_anim.build(live, A, S, xcg, cfg.get('plugs', []), group_of, level_dz, centroid, cfg.get('flexK', 0.04))
    moved = {o for _, l, _ in anim_s + anim_g + anim_f + anim_x for o in l}
    for k in groups: groups[k] = [o for o in groups[k] if o not in moved]
    print('moving parts:', len(anim_s), 'surfaces', sorted({e['type'] for _, _, e in anim_s}), '·', len(anim_g), 'gear/door nodes ·', len(anim_f), 'fans')
animobs = [join(l, name) for name, l, _ in anim_s + anim_g + anim_f + anim_x]
gearobs = [join(l, key) for key, l in groups.items()]
join([o for o in bpy.data.objects if o.type == 'MESH' and o not in gearobs and o not in animobs and o not in decal_objs], 'body')
if decal_objs: join(decal_objs, 'decals')
mx = cfg.get('maxTex', 2048)
for im in bpy.data.images:
    if im.name != 'LIVERY_TEX' and (im.size[0] > mx or im.size[1] > mx):
        f = mx / max(im.size); im.scale(max(1, int(im.size[0] * f)), max(1, int(im.size[1] * f)))
allp = [v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.data.vertices]
bbox = [[min(p[k] for p in allp) for k in range(3)], [max(p[k] for p in allp) for k in range(3)]]
meta = {'bbox': bbox, 'contacts': contacts, 'faces': sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')}
if prop_hubs: meta['props'] = prop_hubs
if anim_s: meta['surfaces'] = [e for _, _, e in anim_s]
if anim_g: meta['gearAnim'] = [e for _, _, e in anim_g]
if anim_f: meta['fans'] = [e for _, _, e in anim_f]
if flex_sets: meta['flexSets'] = flex_sets; meta['flex'] = [e for _, _, e in anim_x]
json.dump(meta, open(out.replace('.glb', '.meta.json'), 'w'), indent=1)
print('META', json.dumps(meta))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=False, export_apply=True, export_image_format='AUTO')
