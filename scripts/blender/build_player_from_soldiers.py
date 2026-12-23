"""Adapt MadTrollStudio's Sketchfab soldier into the Island Duell rig.

Open the CC BY 4.0 source blend with --disable-autoexec before running this
script. The source's second soldier, firearm, and Rigify controls are omitted.
"""
import bpy
import math
import sys
import numpy as np
from pathlib import Path
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[2]
CONCEPT = ROOT / 'art/concepts/player-soldier-sketchfab'
CONCEPT.mkdir(parents=True, exist_ok=True)
PRODUCTION = '--game' in sys.argv
SOURCE_NAMES = {
    'Beard_01.001': 'player_beard',
    'Boots_01.001': 'player_boots',
    'Hands_01.001': 'player_hands',
    'Head_01.001': 'player_head',
    'Helmet_01.001': 'player_helmet',
    'Legs_01.001': 'player_legs',
    'Torso_01.001': 'player_body',
}
source_rig = bpy.data.objects['Armature.001']
source_world = source_rig.matrix_world.copy()
source_bones = [b for b in source_rig.data.bones if b.use_deform and b.name.startswith('DEF-')]
selected = [bpy.data.objects[name] for name in SOURCE_NAMES]

# Keep exactly one source soldier. The original control rig contains broken
# drivers in recent Blender versions, so recreate only its deformation bones.
for obj in list(bpy.data.objects):
    if obj not in selected and obj != source_rig:
        bpy.data.objects.remove(obj, do_unlink=True)

armature_data = bpy.data.armatures.new('IslandScoutSkeleton')
rig = bpy.data.objects.new('player_rig', armature_data)
bpy.context.scene.collection.objects.link(rig)
rig.matrix_world = source_world
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for source in source_bones:
    bone = armature_data.edit_bones.new(source.name)
    bone.head = source.head_local
    bone.tail = source.tail_local
    bone.matrix = source.matrix_local

parents = {
    'DEF-spine': 'DEF-pelvis', 'DEF-Chest': 'DEF-spine',
    'DEF-neck': 'DEF-Chest', 'DEF-head': 'DEF-neck',
}
for side in ('L', 'R'):
    parents.update({
        f'DEF-shoulder.{side}': 'DEF-Chest',
        f'DEF-arm.{side}': f'DEF-shoulder.{side}',
        f'DEF-lowerarm.{side}': f'DEF-arm.{side}',
        f'DEF-hand.{side}': f'DEF-lowerarm.{side}',
        f'DEF-leg.{side}': 'DEF-pelvis',
        f'DEF-shin-{side}': f'DEF-leg.{side}',
        f'DEF-foot.{side}': f'DEF-shin-{side}',
        f'DEF-toes.{side}': f'DEF-foot.{side}',
    })
    for start in (1,4,7,10,13):
        names = [f'DEF-finger0{start+i}.{side}' for i in range(3)]
        parents[names[0]] = f'DEF-hand.{side}'
        parents[names[1]] = names[0]
        parents[names[2]] = names[1]
for name, parent in parents.items():
    armature_data.edit_bones[name].parent = armature_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
rig.select_set(False)

for obj in selected:
    world = obj.matrix_world.copy()
    obj.parent = rig
    obj.matrix_world = world
    obj.name = SOURCE_NAMES[obj.name]
    for modifier in list(obj.modifiers):
        if modifier.type == 'ARMATURE':
            modifier.object = rig
        elif modifier.type == 'NODES':
            obj.modifiers.remove(modifier)

# The helmet-free soldier needs a complete, close-cropped scalp. Reuse the
# source head's own facets so the crown, sides and nape follow its silhouette;
# the previous ellipsoid covered only the forehead and left a bald rear patch.
hair_material = bpy.data.materials.new('Scout dark hair')
hair_material.diffuse_color = (0.025, 0.017, 0.012, 1)
hair_material.use_nodes = True
hair_material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = hair_material.diffuse_color
hair_material.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = 1
head_source = bpy.data.objects['player_head']
vertices = []
faces = []
vertex_map = {}
scalp_polygons = set()
for polygon in head_source.data.polygons:
    center = polygon.center
    # Front hairline sits above the brow. It descends around the temples and
    # down the back of the skull, leaving the face and neck uncovered.
    hairline = 1.677 - 0.32 * center.y
    # Some source quads span the crown and forehead in one facet. Their
    # centroid sits below the hairline even though the upper half is scalp.
    if max(head_source.data.vertices[index].co.z for index in polygon.vertices) < hairline:
        continue
    scalp_polygons.add(polygon.index)
# Tint the underlying head using vertex colours, retaining its single
# material/skin primitive. This closes any tiny gaps between animated facets.
hair_tint = head_source.data.color_attributes.new(name='HairTint', type='BYTE_COLOR', domain='CORNER')
head_source.data.color_attributes.active_color = hair_tint
head_source.data.color_attributes.render_color_index = len(head_source.data.color_attributes) - 1
for polygon in head_source.data.polygons:
    tint = (0.035, 0.028, 0.023, 1) if polygon.index in scalp_polygons else (1, 1, 1, 1)
    for loop_index in polygon.loop_indices:
        hair_tint.data[loop_index].color = tint
head_material = head_source.data.materials[0].copy()
head_material.name = 'Scout head with hair tint'
head_source.data.materials[0] = head_material
nodes = head_material.node_tree.nodes
links = head_material.node_tree.links
texture = nodes.get('Image Texture')
shader = nodes.get('Principled BSDF')
vertex_color = nodes.new('ShaderNodeVertexColor')
vertex_color.layer_name = hair_tint.name
multiply = nodes.new('ShaderNodeMixRGB')
multiply.blend_type = 'MULTIPLY'
multiply.inputs[0].default_value = 1
links.new(texture.outputs['Color'], multiply.inputs[1])
links.new(vertex_color.outputs['Color'], multiply.inputs[2])
links.new(multiply.outputs['Color'], shader.inputs['Base Color'])
head_source.data.calc_loop_triangles()
for triangle in head_source.data.loop_triangles:
    if triangle.polygon_index not in scalp_polygons:
        continue
    face = []
    for source_index in triangle.vertices:
        if source_index not in vertex_map:
            source_vertex = head_source.data.vertices[source_index]
            vertex_map[source_index] = len(vertices)
            # The source's smoothed vertex normals can point beneath another
            # low-poly facet. A radial offset keeps the whole shell outside.
            offset = Vector((source_vertex.co.x, source_vertex.co.y + 0.05,
                             max(0, source_vertex.co.z - 1.67) * 0.65))
            offset.normalize()
            position = source_vertex.co + offset * 0.014
            position.z = min(position.z, 1.7891)
            vertices.append(tuple(position))
        face.append(vertex_map[source_index])
    faces.append(tuple(face))
print(f'Fitted scalp: {len(faces)} head facets, {len(vertices)} vertices')
hair_mesh = bpy.data.meshes.new('Scout hair mesh')
hair_mesh.from_pydata(vertices, [], faces)
hair_mesh.materials.append(hair_material)
hair = bpy.data.objects.new('player_hair', hair_mesh)
bpy.context.scene.collection.objects.link(hair)
head_bone = hair.vertex_groups.new(name='DEF-head')
head_bone.add(list(range(len(vertices))), 1, 'REPLACE')
hair.parent = rig
hair.modifiers.new('Head skin', 'ARMATURE').object = rig

bpy.data.objects.remove(source_rig, do_unlink=True)
rig.location = (0,0,0)
# Bake the stronger silhouette into mesh AND bind skeleton. Keeping runtime
# transforms uniform preserves the analytic limb solver and imported bone roll.
bpy.context.view_layer.update()
proportions = Matrix.Diagonal((1.18, 1.12, 1, 1))
for part in rig.children:
    if part.type == 'MESH':
        local = part.matrix_local.copy()
        part.data.transform(local.inverted() @ proportions @ local)
rig.data.transform(proportions)
root = bpy.data.objects.new('player_survivor', None)
bpy.context.scene.collection.objects.link(root)
rig.parent = root
# The source soldier faces -Y in Blender. Turn the complete imported rig so
# its face points toward the game's -Z forward axis after glTF conversion.
root.rotation_euler.z = math.pi
# The previous playable avatar spans -0.005..1.9623 m at rest. Match both its
# sole and crown so lobby/game placement remains identical while the existing
# 1.8 m x 0.4 m gameplay capsule stays unchanged. Source soldier bounds are
# -0.0171..1.7891 m (helmet hidden), measured from the exported GLB.
old_min_z, old_max_z = -0.005, 1.9623
soldier_min_z, soldier_max_z = -0.0171, 1.7891
visual_scale = (old_max_z - old_min_z) / (soldier_max_z - soldier_min_z)
ground_offset = old_min_z - soldier_min_z * visual_scale
root.scale = (visual_scale,) * 3
root.location.z = ground_offset
root['legacy_visual_scale'] = visual_scale
root['legacy_ground_offset'] = ground_offset
root['silhouette_width'] = 1.18
root['silhouette_depth'] = 1.12
root['source_model'] = 'Low Poly Soldiers Rigged Free by MadTrollStudio'
root['license'] = 'CC BY 4.0'
root['changes'] = 'one soldier selected; firearm and original control rig removed; compact deformation rig added'

# Keep the palette local to the new editable Blender file.
for image in bpy.data.images:
    if image.name == 'texture.png':
        image.filepath = str(ROOT / 'art/source/low-poly-soldiers-rigged-free/texture.png')
        colors = np.empty(len(image.pixels), dtype=np.float32)
        image.pixels.foreach_get(colors)
        colors = colors.reshape((-1, 4))
        skin = np.all(np.rint(colors[:, :3] * 255).astype(np.uint8) == (232, 190, 172), axis=1)
        colors[skin, :3] = np.array((199, 161, 142), dtype=np.float32) / 255
        image.pixels.foreach_set(colors.ravel())
        image.update()
        image.pack()

# The downloaded blend contains an obsolete embedded rig UI script. The
# editable adaptation has no use for source scripts or orphaned control data.
for source_text in list(bpy.data.texts):
    bpy.data.texts.remove(source_text)
bpy.ops.outliner.orphans_purge(do_recursive=True)

bpy.ops.wm.save_as_mainfile(filepath=str(CONCEPT/'player-soldier.blend'))
bpy.ops.object.select_all(action='DESELECT')
root.select_set(True)
for obj in root.children_recursive:
    obj.select_set(True)
output = ROOT/'client/public/assets/character.glb' if PRODUCTION else CONCEPT/'player-soldier.glb'
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
    export_yup=True, export_apply=False, export_animations=False,
    export_cameras=False, export_lights=False, export_extras=True)
print(f'Created {output}')
