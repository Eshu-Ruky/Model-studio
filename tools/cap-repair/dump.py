import bpy, numpy as np, sys
src, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
d = {}
for o in bpy.context.scene.objects:
    if o.type != 'MESH': continue
    me = o.data; mw = np.array(o.matrix_world)
    v = np.zeros(len(me.vertices)*3); me.vertices.foreach_get('co', v); v = v.reshape(-1,3)
    v = (np.c_[v, np.ones(len(v))] @ mw.T)[:, :3]
    me.calc_loop_triangles()
    t = np.zeros(len(me.loop_triangles)*3, int); me.loop_triangles.foreach_get('vertices', t)
    name = me.materials[0].name if me.materials else o.name
    d[name+'__v'] = v; d[name+'__f'] = t.reshape(-1,3)
    print(f'{name:26s} verts {len(v):6d} tris {len(t)//3:6d}  min {v.min(0).round(3)} max {v.max(0).round(3)}')
np.savez(out, **d)
