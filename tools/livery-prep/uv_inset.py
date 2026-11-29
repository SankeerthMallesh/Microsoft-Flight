# uv_inset.py: pull LIVERY UVs a few texels inside their atlas strip on an existing detailed GLB.
# The painter's livery atlas packs its strips edge to edge (fuselage right side v 0-0.25, left side 0.25-0.5, fin sides
# 0.5-0.75 / 0.75-1, fin u 0-0.5). UVs exactly on a strip edge pick up the neighbouring strip through texture filtering
# and mipmaps (e.g. red fin paint under a Delta nose). bl_fg_airliner.py now insets its UVs itself; this fixes GLBs made
# by the older pipelines (bl_prepare.py, bl_stretch.py).
# Usage: bl/bin/python -I uv_inset.py -- in.glb out.glb   (in.glb decoded first: gltfpack -noq -kn -km -i x.glb -o in.glb)
import bpy, sys
argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[:2]
EU, EV = 6 / 4096, 6 / 2048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
# livery texture transform (KHR_texture_transform imported as a Mapping node): actual = raw * S + loc
maps = {}
for m in bpy.data.materials:
    if m.name.startswith('LIVERY') and m.node_tree:
        mp = [n for n in m.node_tree.nodes if n.type == 'MAPPING']
        maps[m.name] = (tuple(mp[0].inputs['Location'].default_value), tuple(mp[0].inputs['Scale'].default_value)) if mp else ((0, 0, 0), (1, 1, 1))
nf = 0
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    me = o.data
    li = {i: maps[m.name] for i, m in enumerate(me.materials) if m and m.name in maps}
    if not li or not me.uv_layers.active: continue
    uv = me.uv_layers.active.data
    for p in me.polygons:
        if p.material_index not in li: continue
        (lx, ly, _), (sx, sy, _) = li[p.material_index]
        A = [(uv[l].uv[0] * sx + lx, 1 - (uv[l].uv[1] * sy + ly)) for l in p.loop_indices]  # atlas u, v (v 0 at the top)
        vc = sum(a[1] for a in A) / len(A)
        b = max(0, min(3, int(vc / 0.25)))  # the face's strip
        b0, umax = b * 0.25, (1.0 if b < 2 else 0.5)
        for l, (au, av) in zip(p.loop_indices, A):
            nu = max(EU, min(umax - EU, au))
            nv = b0 + EV + max(0.0, min(0.25, av - b0)) / 0.25 * (0.25 - 2 * EV)
            uv[l].uv = ((nu - lx) / sx, ((1 - nv) - ly) / sy)
        nf += 1
print('livery faces inset', nf)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=False, export_image_format='AUTO')
