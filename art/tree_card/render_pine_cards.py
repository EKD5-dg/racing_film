# Render each tree of PolyHaven pine_sapling_small (1k gltf, CC0) as an orthographic alpha card PNG.
# Run: blender --background --python render_pine_cards.py
import bpy, math, os
from mathutils import Vector

SRC = 'C:/Users/macan/AppData/Local/Temp/assets_pine/pine_sapling_small_1k.gltf'
OUTDIR = 'C:/Users/macan/Desktop/ai-projects/racing_film/web/assets/trees'
os.makedirs(OUTDIR, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in sc.objects if o.type == 'MESH']
print('IMPORTED', [(o.name, len(o.data.polygons)) for o in meshes])

# lights + world
sun_d = bpy.data.lights.new('Key', 'SUN'); sun_d.energy = 2.6; sun_d.color = (1.0, 0.93, 0.84)
sun = bpy.data.objects.new('Key', sun_d); sc.collection.objects.link(sun)
sun.rotation_euler = (math.radians(52), math.radians(-18), math.radians(28))
ww = bpy.data.worlds.new('W'); sc.world = ww; ww.use_nodes = True
ww.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.78, 0.85, 1.0)
ww.node_tree.nodes['Background'].inputs[1].default_value = 0.75

cam_data = bpy.data.cameras.new('CardCam'); cam_data.type = 'ORTHO'
cam = bpy.data.objects.new('CardCam', cam_data); sc.collection.objects.link(cam)
sc.camera = cam

sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 640; sc.render.resolution_y = 1024; sc.render.resolution_percentage = 100
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
try: sc.view_settings.view_transform = 'Standard'
except Exception: pass

for i, o in enumerate(meshes):
    for m in meshes: m.hide_render = (m is not o)
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mn = Vector((min(mn.x, w.x), min(mn.y, w.y), min(mn.z, w.z)))
        mx = Vector((max(mx.x, w.x), max(mx.y, w.y), max(mx.z, w.z)))
    cx = (mn.x + mx.x) / 2; cy = (mn.y + mx.y) / 2; cz = (mn.z + mx.z) / 2
    h = mx.z - mn.z; w = max(mx.x - mn.x, mx.y - mn.y)
    S = max(h * 1.04, w * 1.04 * (1024.0 / 640.0))
    cam_data.ortho_scale = S
    cam.location = (cx, cy - 30, cz)
    cam.rotation_euler = (math.radians(90), 0, 0)
    out = os.path.join(OUTDIR, 'pine_card_%d.png' % i)
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print('CARD', i, o.name, 'w', round(w, 2), 'h', round(h, 2), '->', out)
print('DONE_CARDS')
