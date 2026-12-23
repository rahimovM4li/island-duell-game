"""Render the selected Sketchfab soldier safely for mesh and pose inspection."""
from pathlib import Path
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'art/source/low-poly-soldiers-rigged-free'
adapted = 'player_rig' in bpy.data.objects
rig = bpy.data.objects['player_rig' if adapted else 'Armature.001']
keep = {rig, *(obj for obj in bpy.data.objects if obj.parent == rig and obj.name != 'fn Scar.001')}
if adapted:
    keep.add(bpy.data.objects['player_survivor'])
for obj in bpy.data.objects:
    obj.hide_render = obj not in keep
if adapted:
    bpy.data.objects['player_helmet'].hide_render = True

scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 900
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
scene.render.film_transparent = False
world = bpy.data.worlds.new('preview world')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (.4,.45,.48,1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = .7
scene.world = world

def light(pos, energy, size):
    bpy.ops.object.light_add(type='AREA', location=pos)
    obj = bpy.context.object
    obj.hide_render = False
    obj.data.energy = energy
    obj.data.shape = 'DISK'
    obj.data.size = size
    obj.rotation_euler = (Vector((rig.location.x,0,1)) - obj.location).to_track_quat('-Z','Y').to_euler()

light((rig.location.x-2,-3,4),800,3)
light((rig.location.x+2,1,3),600,3)
bpy.ops.object.camera_add()
camera = bpy.context.object
camera.hide_render = False
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 2.25
scene.camera = camera
front = 4 if adapted else -4
for name, pos in [('front',(rig.location.x,front,2.1)), ('back',(rig.location.x,-front,2.1)),
                  ('side',(rig.location.x+4,0,2.1))]:
    camera.location = pos
    camera.rotation_euler = (Vector((rig.location.x,0,1))-camera.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = str((ROOT/'art/concepts/player-soldier-sketchfab' if adapted else OUT)
        / f'{"player-soldier" if adapted else "source"}-{name}.png')
    bpy.ops.render.render(write_still=True)
