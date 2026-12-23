"""Extract BURNER's CC BY 4.0 balisong; retain the game's existing hands.

blender --background --factory-startup --disable-autoexec --python scripts/blender/build_butterfly.py
Optional source path follows --. Default: ~/Downloads/fps_butterfly_knife.glb.
"""
from pathlib import Path
import sys, json, hashlib
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else Path.home() / 'Downloads/fps_butterfly_knife.glb'
OUT = ROOT / 'client/public/assets/butterfly.glb'
REVIEW = ROOT / 'art/reviews/butterfly'
REVIEW.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(SOURCE))
source = bpy.data.objects['Object_79']
rig = source.find_armature()
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
evaluated = source.evaluated_get(bpy.context.evaluated_depsgraph_get())
data = evaluated.to_mesh()
to_rig = rig.matrix_world.inverted() @ evaluated.matrix_world
# Original: X across thickness, Y across handles, Z along blade.
# Exported glTF: X across handles, Y along blade, Z across thickness.
def canonical(v):
    # The palm sits on -X in the game's existing hand pose. Put the safe
    # hinge on +X so the closed blade/free handle lie OUTSIDE that palm.
    return Vector((-v.y, v.x, v.z)) * 3.2
positions = [canonical(to_rig @ v.co) for v in data.vertices]
owner = [max(v.groups, key=lambda g: g.weight).group for v in source.data.vertices]
material = source.data.materials[0].copy()
material.name = 'Balisong brushed steel and charcoal inlays'
shader = material.node_tree.nodes.get('Principled BSDF')
shader.inputs['Metallic'].default_value = .68
shader.inputs['Roughness'].default_value = .32
material.use_backface_culling = True
blade_material = bpy.data.materials.new('Satin titanium blade')
blade_material.use_nodes = True
bs = blade_material.node_tree.nodes.get('Principled BSDF')
bs.inputs['Base Color'].default_value = (.28, .34, .42, 1)
bs.inputs['Metallic'].default_value = .62
bs.inputs['Roughness'].default_value = .3
edge_material = blade_material.copy()
edge_material.name = 'Honed steel bevel'
edge_material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.55, .62, .7, 1)
edge_material.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = .23
for node in material.node_tree.nodes:
    if node.type == 'TEX_IMAGE' and node.image:
        node.image.scale(512, 512)

def empty(name, parent=None, location=(0,0,0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    return obj

root = empty('butterfly-knife')
root['source'] = 'https://sketchfab.com/3d-models/fps-butterfly-knife-fc1dcc17f9434540a7165255dfa7f66a'
root['author'] = 'BURNER (Alexander_Ovelar)'
root['license'] = 'CC BY 4.0'
root['adaptation'] = 'Knife isolated, rigid pivots reconstructed, resized, materials adjusted, textures reduced; original hands and animation omitted.'
safe_origin = canonical(rig.data.bones['Mango2_047'].head_local)
bite_origin = canonical(rig.data.bones['Mango1_045'].head_local)
latch_origin = canonical(rig.data.bones['Seguro_046'].head_local)
safe = empty('knife-safe-handle', root, safe_origin)
grip = empty('knife-safe-grip', safe, (0, 0, -.20))
grip['socket'] = True
blade = empty('knife-blade-pivot', root, safe_origin)
bite = empty('knife-bite-pivot', blade, bite_origin - safe_origin)
latch = empty('knife-latch-pivot', bite, latch_origin - bite_origin)
parts = [('Navaja_044', 'knife-blade', blade, safe_origin),
         ('Mango2_047', 'knife-safe-mesh', safe, safe_origin),
         ('Mango1_045', 'knife-bite-mesh', bite, bite_origin),
         ('Seguro_046', 'knife-latch', latch, latch_origin)]
objects = [root, safe, blade, bite, latch, grip]
for bone, name, parent, origin in parts:
    group = source.vertex_groups[bone].index
    faces = [p for p in data.polygons if owner[p.vertices[0]] == group]
    assert all(all(owner[v] == group for v in p.vertices) for p in faces), 'Non-rigid source triangle'
    ids = sorted({v for p in faces for v in p.vertices})
    indices = {v:i for i,v in enumerate(ids)}
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([positions[v] - origin for v in ids], [], [[indices[v] for v in p.vertices] for p in faces])
    mesh.materials.append(material)
    if name == 'knife-blade':
        mesh.materials.append(blade_material)
        mesh.materials.append(edge_material)
    uv = mesh.uv_layers.new(name='UVMap')
    for old, new in zip(faces, mesh.polygons):
        new.use_smooth = True
        if name == 'knife-blade' and sum((to_rig @ data.vertices[v].co).z for v in old.vertices) / len(old.vertices) > .008:
            normal = to_rig.to_3x3() @ old.normal
            new.material_index = 2 if abs(normal.x) < .94 else 1
        for ol, nl in zip(old.loop_indices, new.loop_indices):
            uv.data[nl].uv = data.uv_layers.active.data[ol].uv
    # Preserve authored hard edges and smooth cylindrical screws.
    data.calc_loop_triangles()
    normals = []
    normal_matrix = to_rig.to_3x3().inverted().transposed()
    for old in faces:
        for li in old.loop_indices:
            n = normal_matrix @ data.corner_normals[li].vector
            normals.append(canonical(n).normalized())
    mesh.normals_split_custom_set(normals)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    objects.append(obj)
evaluated.to_mesh_clear()
for obj in list(bpy.data.objects):
    if obj not in objects:
        bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
for obj in objects:
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', use_selection=True,
    export_animations=False, export_cameras=False, export_lights=False, export_yup=True, export_extras=True)
report = {'source':str(SOURCE), 'sha256':hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
    'author':'BURNER (Alexander_Ovelar)', 'license':'CC BY 4.0',
    'triangles':sum(len(o.data.polygons) for o in objects if o.type == 'MESH'),
    'meshes':4, 'textureSize':512, 'safePivot':list(safe_origin), 'bitePivot':list(bite_origin)}
(REVIEW / 'source-inspection.json').write_text(json.dumps(report, indent=2))
print(json.dumps(report))
