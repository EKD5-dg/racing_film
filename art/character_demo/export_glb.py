import bpy, os
OUT = os.path.dirname(os.path.abspath(__file__))
arm = bpy.data.objects.get('RivalRig')
body = bpy.data.objects.get('RacerBody')
for ob in bpy.context.view_layer.objects:
    ob.select_set(False)
body.select_set(True); arm.select_set(True)
bpy.context.view_layer.objects.active = arm
glb = os.path.join(OUT, 'racer_demo.glb')
bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_animations=True)
print('GLB_EXPORTED', glb, os.path.getsize(glb))
