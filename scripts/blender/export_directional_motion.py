"""Export CC0 Mesh2Motion source animations with their authored skeleton."""
import bpy
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2]
folder = root / 'art/source/locomotion/directional'
report = {}
for name in ['strafe-left', 'strafe-right', 'walk-backwards']:
    bpy.ops.wm.open_mainfile(filepath=str(folder / (name + '.blend')))
    for library in bpy.data.libraries:
        library.filepath = str(folder / 'rig-human.blend')
        library.reload()
    rigs = [o for o in bpy.data.objects if o.type == 'ARMATURE']
    report[name] = {'rigs': [], 'actions': []}
    for rig in rigs:
        report[name]['rigs'].append({'name': rig.name, 'scale': list(rig.scale),
            'bones': [{'name': b.name, 'parent': b.parent.name if b.parent else None,
                'head': list(rig.matrix_world @ b.head_local),
                'tail': list(rig.matrix_world @ b.tail_local)} for b in rig.data.bones]})
    for action in bpy.data.actions:
        report[name]['actions'].append({'name': action.name, 'frames': list(action.frame_range)})
    bpy.ops.export_scene.gltf(filepath=str(folder / (name + '.glb')),
        export_format='GLB', export_animations=True, export_animation_mode='ACTIONS',
        export_skins=True, export_def_bones=True, export_apply=False)
(folder / 'source-rig-report.json').write_text(json.dumps(report, indent=2))
print('DIRECTIONAL_EXPORT', {n: r['actions'] for n,r in report.items()})
