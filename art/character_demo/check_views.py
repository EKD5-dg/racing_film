import bpy, os
from mathutils import Vector
OUT = os.path.dirname(os.path.abspath(__file__))
sc = bpy.context.scene
arm = bpy.data.objects['RivalRig']
cam = sc.camera

def look(loc, target):
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

def use(actname):
    act = bpy.data.actions[actname]
    ad = arm.animation_data
    ad.action = act
    if hasattr(ad, 'action_slot') and len(act.slots) > 0:
        ad.action_slot = act.slots[0]

def render(name):
    sc.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)

use('Idle'); sc.frame_set(25)
look((-2.4, 4.4, 1.7), (0, 0, 1.02)); render('check_back.png')
look((4.6, 0.9, 1.5), (0, 0, 1.02)); render('check_side.png')

use('Wave'); sc.frame_set(8)
look((2.35, -4.7, 1.68), (0.05, 0, 1.03)); render('check_wave_08.png')

use('Wave'); sc.frame_set(60)
render('check_wave_60.png')

print('CHECK_RENDERS_DONE')
