# Export a FlightGear aircraft exterior into OpenSkies model space as a `detailed:` GLB + meta (bbox, gear contacts).
# Usage: python bl_fg_exterior.py -- in.blend out.glb ext.json
# Uses the same alignment as bl_fg_cockpit.py (exterior / extNames / xcg / groundFG+groundZ keys), so the exterior and
# the 3D cockpit exported from the same .blend line up exactly.
import bpy, sys, re, json, os
from mathutils import Matrix, Vector
argv = sys.argv[sys.argv.index('--') + 1:]
blend, out, cfgp = argv[0], argv[1], argv[2]
cfg = json.load(open(cfgp))
bpy.ops.wm.open_mainfile(filepath=blend)
objs = [o for o in bpy.data.objects if o.type == 'MESH']
full = lambda o: o.get('src', '') + ':' + o.get('path', '') + '/' + o.name
ext = [o for o in objs if o.get('src') == cfg['exterior'] and re.search(cfg.get('extNames', ''), o.name)]
W = lambda o: [o.matrix_world @ v.co for v in o.data.vertices]
xs = [p.x for o in ext for p in W(o)]
noseFG = cfg.get('noseFG', min(xs))
zall = [p.z for o in ext for p in W(o)]
czFG = (min(zall) + max(zall)) / 2
if 'groundFG' in cfg and 'groundZ' in cfg: czFG = cfg['groundFG'] - cfg['groundZ']
xcg = cfg['xcg']
A = Matrix(((-1, 0, 0, xcg + noseFG), (0, -1, 0, 0), (0, 0, 1, -czFG), (0, 0, 0, 1)))
print('FG nose', noseFG, 'centre z', czFG)
keep = re.compile(cfg['keep']); drop = re.compile(cfg.get('drop', '^$'))
for o in list(objs):
    if not keep.search(o.get('src', '')) or drop.search(full(o)): bpy.data.objects.remove(o, do_unlink=True)
objs = [o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.polygons)]
for o in [o for o in bpy.data.objects if o.type == 'MESH' and not len(o.data.polygons)]: bpy.data.objects.remove(o, do_unlink=True)
# per-part decimation {regex on src:path/name: ratio}
for rx, ratio in cfg.get('decimate', {}).items():
    r = re.compile(rx); nd = 0
    for o in objs:
        if not r.search(full(o)): continue
        n = len(o.data.polygons)
        if o.data.users > 1: o.data = o.data.copy()
        md = o.modifiers.new('dec', 'DECIMATE'); md.ratio = ratio
        with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier='dec')
        nd += n - len(o.data.polygons)
    print('decimated', rx, nd)
for o in objs:
    if o.data.users > 1: o.data = o.data.copy()
    o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
    o.data.transform(A); o.data.update()
# glass: plain tinted transparent material (BLEND, untextured so the web step keeps it blended)
if cfg.get('glass'):
    g = bpy.data.materials.new('GLASS'); g.use_nodes = True
    b = g.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*cfg.get('glassColor', [0.06, 0.07, 0.08]), 1)
    b.inputs['Alpha'].default_value = cfg.get('glassAlpha', 0.28); b.inputs['Roughness'].default_value = 0.05; b.inputs['Metallic'].default_value = 0.0
    g.blend_method = 'BLEND' if hasattr(g, 'blend_method') else None
    try: g.surface_render_method = 'BLENDED'
    except Exception: pass
    gr = re.compile(cfg['glass'])
    for o in objs:
        if gr.search(full(o)): o.data.materials.clear(); o.data.materials.append(g)
# untextured pure-white placeholder faces -> neutral grey
for m in bpy.data.materials:
    bn = m.node_tree.nodes.get('Principled BSDF') if m.node_tree else None
    if not bn: continue
    bn.inputs['Emission Strength'].default_value = 0.0
    if not any(n.type == 'TEX_IMAGE' for n in m.node_tree.nodes) and m.name != 'GLASS' and min(bn.inputs['Base Color'].default_value[:3]) > 0.95:
        bn.inputs['Base Color'].default_value = (0.5, 0.52, 0.55, 1)
    bn.inputs['Metallic'].default_value = cfg.get('metallic', 0.15)
# gear groups + wheel contact points (model space)
contacts = {}
groups = {}
for key, rx in cfg.get('gear', {}).items():
    r = re.compile(rx); groups[key] = [o for o in objs if r.search(full(o))]
    tr = re.compile(cfg.get('tires', {}).get(key, rx))
    pts = [v.co for o in groups[key] if tr.search(full(o)) for v in o.data.vertices]
    if not pts: print('no gear for', key); continue
    zmin = min(p.z for p in pts); low = [p for p in pts if p.z < zmin + 0.03]
    contacts[key] = [sum(p.x for p in low) / len(low), sum(p.y for p in low) / len(low), zmin]
# put every wheel on the same contact plane (FlightGear models often sit the nose leg slightly higher)
level_dz = {}
if contacts and cfg.get('levelGear', True):
    zl = min(c[2] for c in contacts.values())
    for key, c in contacts.items():
        dz = zl - c[2]; level_dz[key] = dz
        if abs(dz) > 1e-4:
            for o in groups[key]: o.data.transform(Matrix.Translation((0, 0, dz)))
            c[2] = zl
def join(lst, name):
    if not lst: return None
    for o in bpy.data.objects: o.select_set(o in lst)
    bpy.context.view_layer.objects.active = lst[0]
    if len(lst) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name
    return ob
# moving parts from FlightGear's animations (tools/livery-prep/fg_anim.py): surfaces, gear sequence, wing sweep, nozzles
anim_s, anim_g, anim_f, anim_x, flex_sets = [], [], [], [], []
if cfg.get('anim', True):
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'livery-prep'))
    import fg_anim
    # `propAlias`: generic multiplayer channels -> meaning, e.g. F-14 sim/multiplay/generic/float[0] = wing sweep
    for rx, to in cfg.get('propAlias', {}).items():
        r = re.compile(rx)
        for o in objs:
            if o.get('fg_anim'):
                L = json.loads(o['fg_anim'])
                for rec in L:
                    if r.search(rec['prop']): rec['prop'] = to
                o['fg_anim'] = json.dumps(L)
    group_of = {o.name: k for k, l in groups.items() for o in l}
    centroid = lambda o: sum((v.co for v in o.data.vertices), Vector()) / max(1, len(o.data.vertices))
    live = [o for o in objs if o.name in bpy.data.objects and o.get('fg_anim')]
    anim_s, anim_g, anim_f, anim_x, flex_sets = fg_anim.build(live, A, 1.0, xcg, [], group_of, level_dz, centroid)
    moved = {o for _, l, _ in anim_s + anim_g + anim_f + anim_x for o in l}
    for k in groups: groups[k] = [o for o in groups[k] if o not in moved]
    print('moving parts:', len(anim_s), 'surfaces', sorted({e['type'] for _, _, e in anim_s}), '·', len(anim_g), 'gear/sweep/nozzle nodes', sorted({e.get('driver', 'gear') for _, _, e in anim_g}))
animobs = [join(l, name) for name, l, _ in anim_s + anim_g + anim_f + anim_x]
ingear = {o.name for l in groups.values() for o in l}
for key, l in groups.items(): join(l, key)
body = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in ingear and o not in animobs and o.name not in groups]
join(body, 'body')
# texture budget
mx = cfg.get('maxTex', 2048)
caps = [(re.compile(k), v) for k, v in cfg.get('maxTexBy', {}).items()]  # e.g. small cockpit panels seen through the canopy
for im in bpy.data.images:
    mx = next((v for r, v in caps if r.search(im.name)), cfg.get('maxTex', 2048))
    if im.size[0] > mx or im.size[1] > mx:
        f = mx / max(im.size); im.scale(max(1, int(im.size[0] * f)), max(1, int(im.size[1] * f)))
allp = [o.matrix_world @ v.co for o in bpy.data.objects if o.type == 'MESH' for v in o.data.vertices]
bbox = [[min(p[k] for p in allp) for k in range(3)], [max(p[k] for p in allp) for k in range(3)]]
meta = {'bbox': bbox, 'contacts': contacts, 'faces': sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')}
if anim_s: meta['surfaces'] = [e for _, _, e in anim_s]
if anim_g: meta['gearAnim'] = [e for _, _, e in anim_g]
if anim_f: meta['fans'] = [e for _, _, e in anim_f]
if flex_sets: meta['flexSets'] = flex_sets; meta['flex'] = [e for _, _, e in anim_x]
json.dump(meta, open(out.replace('.glb', '.meta.json'), 'w'), indent=1)
print('META', json.dumps(meta))
# `jpeg`: store textures as JPEG (much smaller; only for models whose textures need no alpha)
if cfg.get('jpeg'):  # Blender keeps PNG for any texture whose alpha is wired: unwire (glass has its own material)
    for m in bpy.data.materials:
        bn = m.node_tree.nodes.get('Principled BSDF') if m.node_tree else None
        if bn and m.name != 'GLASS':
            for l in list(bn.inputs['Alpha'].links): m.node_tree.links.remove(l)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=False, export_apply=True, export_image_format='JPEG' if cfg.get('jpeg') else 'AUTO', export_jpeg_quality=88)
