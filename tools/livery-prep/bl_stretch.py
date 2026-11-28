# Stretch / shorten an existing OpenSkies `detailed:` GLB with fuselage plugs, for a sister type.
# Usage: bl/bin/python -I bl_stretch.py -- in.glb in.meta.json out.glb xcgOld xcgNew Lnew '[[cut, dL], ...]'
#   in.glb must be uncompressed first: gltfpack -i models/x.glb -o in.glb -noq -kn -km
#   xcg = model x of the nose (builder layout.xcg) of the source and target types; Lnew = target length;
#   plugs: [distance from the nose, metres added] (negative shortens), applied in order like bl_fg_airliner.py.
# The model is moved so its nose sits on the target's nose, everything aft of each cut moves back by dL, and the
# LIVERY fuselage-side UVs are re-derived from the new x (u = xn / L), so liveries paint at the right stations.
import bpy, sys, json
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
src, metap, out = a[0], a[1], a[2]
x0, x1, L = float(a[3]), float(a[4]), float(a[5]); plugs = json.loads(a[6])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
def newx(x):
    x = x + (x1 - x0)
    for cut, dL in plugs:
        if x1 - x > cut: x -= dL
    return x
# livery texture transform (KHR_texture_transform imported as a Mapping node): actual = raw * S + loc
maps = {}
for m in bpy.data.materials:
    if m.name.startswith('LIVERY') and m.node_tree:
        mp = [n for n in m.node_tree.nodes if n.type == 'MAPPING']
        maps[m.name] = (tuple(mp[0].inputs['Location'].default_value), tuple(mp[0].inputs['Scale'].default_value)) if mp else ((0, 0, 0), (1, 1, 1))
nf = 0
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    M = o.matrix_world.copy(); Mi = M.inverted()
    me = o.data
    for v in me.vertices:
        w = M @ v.co; w.x = newx(w.x); v.co = Mi @ w
    me.update()
    li = {i: maps[m.name] for i, m in enumerate(me.materials) if m and m.name in maps}
    if not li: continue
    uv = me.uv_layers.active.data
    for p in me.polygons:
        if p.material_index not in li: continue
        (lx, ly, _), (sx, sy, _) = li[p.material_index]
        for l in p.loop_indices:
            ru, rv = uv[l].uv
            au, av = ru * sx + lx, rv * sy + ly
            va = 1 - av  # atlas v (0 at the top)
            if va >= 0.5: continue  # fin
            side = 1 if va >= 0.25 else -1
            xn = x1 - (M @ me.vertices[me.loops[l].vertex_index].co).x
            nu = max(0.001, min(0.999, xn / L if side > 0 else 1 - xn / L))
            uv[l].uv = ((nu - lx) / sx, rv); nf += 1
print('uv loops remapped', nf)
meta = json.load(open(metap))
for k, c in meta.get('contacts', {}).items(): c[0] = newx(c[0])
if 'props' in meta: meta['props'] = [[newx(p[0]), p[1], p[2]] for p in meta['props']]
allx = [(o.matrix_world @ v.co).x for o in bpy.data.objects if o.type == 'MESH' for v in o.data.vertices]
meta['bbox'][0][0] = min(allx); meta['bbox'][1][0] = max(allx)
json.dump(meta, open(out.replace('.glb', '.meta.json'), 'w'), indent=1)
print('META', json.dumps(meta)[:300])
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=False, export_image_format='AUTO')
