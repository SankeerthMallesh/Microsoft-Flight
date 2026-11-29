# gearname_a340.py: the FlightGear A340-600 model has anonymous gear meshes; prefix each by position (NG_ nose, LG_/RG_ left/right
# main, CG_ centre; a T after the prefix marks tyres) so tools/livery-prep/fg/a340-600.json can group them.
# Usage: bl/bin/python -I gearname_a340.py -- in.blend out.blend
import bpy,sys
a=sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.open_mainfile(filepath=a[0])
for o in list(bpy.data.objects):
  if o.type!='MESH' or not o.data.vertices: continue
  if not any(m and 'gear.png' in ''.join(n.image.name for n in m.node_tree.nodes if n.type=='TEX_IMAGE' and n.image) for m in o.data.materials if m and m.use_nodes): continue
  vs=[o.matrix_world@v.co for v in o.data.vertices]
  cx=sum(v.x for v in vs)/len(vs); cy=sum(v.y for v in vs)/len(vs); mz=min(v.z for v in vs)
  tyre = o.name.startswith('_Black_') and mz < -4.9
  if cx < -28: p='NG'
  elif cy < -3: p='LG'
  elif cy > 3: p='RG'
  else: p='CG'
  o.name = p + ('T_' if tyre else '_') + o.name
  print(o.name, round(cx,1), round(cy,1), round(mz,2))
bpy.ops.wm.save_mainfile(filepath=a[1])
