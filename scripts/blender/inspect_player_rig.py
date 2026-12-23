import bpy
from mathutils import Vector

rig = bpy.data.objects['player_rig']
for name in ['DEF-pelvis', 'DEF-leg.L', 'DEF-shin-L', 'DEF-foot.L', 'DEF-toes.L', 'DEF-leg.R', 'DEF-shin-R', 'DEF-foot.R', 'DEF-toes.R', 'DEF-arm.L', 'DEF-lowerarm.L', 'DEF-hand.L']:
    bone = rig.pose.bones[name]
    head = rig.matrix_world @ bone.head
    tail = rig.matrix_world @ bone.tail
    print('RIG', name, 'head', tuple(round(v, 3) for v in head), 'tail', tuple(round(v, 3) for v in tail), 'local axes', tuple(tuple(round(v, 3) for v in (bone.matrix.to_3x3() @ Vector(axis))) for axis in [(1,0,0),(0,1,0),(0,0,1)]))
for obj in bpy.data.objects:
    if obj.type == 'MESH' and obj.name.startswith('player_'):
        bounds = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        print('MESH', obj.name, 'min', tuple(round(min(v[i] for v in bounds), 3) for i in range(3)), 'max', tuple(round(max(v[i] for v in bounds), 3) for i in range(3)))
