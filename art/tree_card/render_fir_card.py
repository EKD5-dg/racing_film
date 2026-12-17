# Render the CC0 PolyHaven fir_sapling (1k gltf) as a front orthographic alpha card PNG.
# Run: blender --background --python render_fir_card.py
import bpy, math, os
from mathutils import Vector

SRC = 'C:/Users/macan/AppData/Local/Temp/assets_fir/fir_sapling_1k.gltf'
OUT = 'C:/Users/macan/Desktop/ai-projects/racing_film/web/assets/trees/fir_card.png'
os.makedirs(os.path.dirname(OUT), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)

meshes = [o for o in sc.objects if o.type == 'MESH']
print('IMPORTED', [(o.name, len(o.data.polygons)) for o in meshes])
mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
for o in meshes:
    for corner in o.bound_box:
        w = o.matrix_world @ Vector(corner)
        mn = Vector((min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)))
        mx = Vector((max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)))
print('BBOX', tuple(round(v, 3) for v in mn), tuple(round(v, 3) for v in mx))
cx = (mn.x + mx.x) / 2; cy = (mn.y + mx.y) / 2; cz = (mn.z + mx.z) / 2
h = mx.z - mn.z; w = max(mx.x - mn.x, mx.y - mn.y)
print('SIZE w', round(w, 3), 'h', round(h, 3))

# camera: orthographic, portrait 640x1024, looking along +Y
cam_data = bpy.data.cameras.new('CardCam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = h * 1.04
cam = bpy.data.objects.new('CardCam', cam_data)
sc.collection.objects.link(cam)
cam.location = (cx, cy - 30, cz)
cam.rotation_euler = (math.radians(90), 0, 0)
sc.camera = cam

# lights: soft warm key from front-left-top + neutral sky fill so the card looks natural in the dusk scene
sun_d = bpy.data.lights.new('Key', 'SUN'); sun_d.energy = 2.6; sun_d.color = (1.0, 0.93, 0.84)
sun = bpy.data.objects.new('Key', sun_d); sc.collection.objects.link(sun)
sun.rotation_euler = (math.radians(52), math.radians(-18), math.radians(28))
ww = bpy.data.worlds.new('W'); sc.world = ww; ww.use_nodes = True
ww.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.78, 0.85, 1.0)
ww.node_tree.nodes['Background'].inputs[1].default_value = 0.75

sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 640; sc.render.resolution_y = 1024; sc.render.resolution_percentage = 100
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
try:
    sc.view_settings.view_transform = 'Standard'
except Exception:
    pass
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('CARD_RENDERED', OUT, os.path.getsize(OUT))
