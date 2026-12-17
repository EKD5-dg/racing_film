# Rival racer — low-poly character with rigid armature + hand-keyed Idle / Wave actions.
# Run:  blender --python create_racer.py     (foreground GUI; saves .blend, renders previews, writes done.txt)
import bpy, bmesh, math, os, traceback
from mathutils import Vector, Quaternion, Matrix, Euler

OUT = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(OUT, 'run.log')
DONE = os.path.join(OUT, 'done.txt')

def log(*a):
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(' '.join(str(x) for x in a) + '\n')

def srgb(hexstr):
    h = hexstr.lstrip('#')
    r, g, b = (int(h[i:i+2], 16) / 255.0 for i in (0, 2, 4))
    def lin(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), 1.0)

def mat(name, hexcol, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = srgb(hexcol)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    return m

# ---------- single-bmesh geometry builder (no bpy.ops, so it works in any context)
GROUP_NAMES = []
MATS = []

def gi_of(bone):
    if bone not in GROUP_NAMES:
        GROUP_NAMES.append(bone)
    return GROUP_NAMES.index(bone)

def mi_of(m):
    if m not in MATS:
        MATS.append(m)
    return MATS.index(m)

_PID = [0]
def _register(bm, material, bone):
    # Vertices created since the last call still carry pid == 0 (bevel can reorder ranks, so never
    # trust index ranges). Mark them with a unique id; assign material + bone weight.
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    dvert = bm.verts.layers.deform.verify()
    pid_lay = bm.verts.layers.int.get('pid') or bm.verts.layers.int.new('pid')
    gi = gi_of(bone)
    mi = mi_of(material)
    _PID[0] += 1
    pid = _PID[0]
    for v in bm.verts:
        if v[pid_lay] == 0:
            v[pid_lay] = pid
            v[dvert][gi] = 1.0
            for f in v.link_faces:
                f.material_index = mi

def add_box(bm, size, loc, material, bone, bevel=0.0, rot=(0, 0, 0)):
    M = Matrix.Translation(Vector(loc)) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=M)
    if bevel > 0:
        es = set()
        for v in res['verts']:
            for e in v.link_edges:
                es.add(e)
        bmesh.ops.bevel(bm, geom=list(es), offset=bevel, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
    _register(bm, material, bone)

def add_cyl(bm, r, depth, loc, material, bone, segments=16, rot=(0, 0, 0), bevel=0.0):
    M = Matrix.Translation(Vector(loc)) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    try:
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r, radius2=r, depth=depth, matrix=M)
    except TypeError:
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, diameter1=r * 2, diameter2=r * 2, depth=depth, matrix=M)
    if bevel > 0:
        es = set()
        for v in res['verts']:
            for e in v.link_edges:
                es.add(e)
        bmesh.ops.bevel(bm, geom=list(es), offset=bevel, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
    _register(bm, material, bone)

def build_character():
    M = {
        'suit':   mat('SuitNavy',   '#22386e', 0.62),
        'suit_d': mat('SuitDark',   '#16233f', 0.66),
        'accent': mat('AccentYellow', '#ffc21e', 0.42),
        'white':  mat('TrimWhite',  '#ecebe2', 0.55),
        'skin':   mat('Skin',       '#e6ae85', 0.72),
        'hair':   mat('Hair',       '#221a17', 0.85),
        'dark':   mat('DarkGear',   '#15171d', 0.5),
        'sole':   mat('Sole',       '#d9d5c9', 0.8),
        'eye':    mat('Eye',        '#121317', 0.35),
        'mouth':  mat('Mouth',      '#7a3a30', 0.7),
    }
    bm = bmesh.new()

    # ---- torso / pelvis
    add_box(bm, (0.40, 0.215, 0.36), (0, 0, 1.27), M['suit'], 'chest', bevel=0.035)
    add_box(bm, (0.058, 0.02, 0.33), (0, -0.108, 1.27), M['accent'], 'chest', bevel=0.006)
    add_box(bm, (0.17, 0.13, 0.05), (0, 0.005, 1.462), M['white'], 'chest', bevel=0.015)
    add_box(bm, (0.41, 0.222, 0.05), (0, 0, 1.09), M['dark'], 'hips', bevel=0.01)
    add_box(bm, (0.07, 0.02, 0.05), (0, -0.112, 1.09), M['accent'], 'hips', bevel=0.006)
    add_box(bm, (0.33, 0.20, 0.15), (0, 0, 1.02), M['suit_d'], 'hips', bevel=0.03)

    # ---- head
    add_box(bm, (0.21, 0.205, 0.23), (0, 0, 1.63), M['skin'], 'head', bevel=0.055)
    add_cyl(bm, 0.052, 0.10, (0, 0, 1.49), M['skin'], 'neck', segments=10)
    add_box(bm, (0.212, 0.07, 0.15), (0, 0.085, 1.62), M['hair'], 'head', bevel=0.02)
    add_cyl(bm, 0.124, 0.075, (0, 0.004, 1.752), M['accent'], 'head', segments=14, bevel=0.012)
    add_box(bm, (0.19, 0.125, 0.022), (0, -0.135, 1.727), M['suit_d'], 'head', bevel=0.008, rot=(math.radians(-9), 0, 0))
    add_box(bm, (0.03, 0.014, 0.038), (0.048, -0.104, 1.638), M['eye'], 'head', bevel=0.005)
    add_box(bm, (0.03, 0.014, 0.038), (-0.048, -0.104, 1.638), M['eye'], 'head', bevel=0.005)
    add_box(bm, (0.05, 0.012, 0.013), (0.048, -0.107, 1.678), M['hair'], 'head', bevel=0.003, rot=(0, math.radians(-6), 0))
    add_box(bm, (0.05, 0.012, 0.013), (-0.048, -0.107, 1.678), M['hair'], 'head', bevel=0.003, rot=(0, math.radians(6), 0))
    add_box(bm, (0.052, 0.012, 0.012), (0.0, -0.105, 1.565), M['mouth'], 'head', bevel=0.003)

    # ---- arms (L = +X, R = -X)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        x = 0.255 * sx
        add_box(bm, (0.105, 0.155, 0.095), (0.245 * sx, 0, 1.415), M['suit'], 'chest', bevel=0.025)
        add_box(bm, (0.09, 0.13, 0.028), (0.245 * sx, 0, 1.468), M['accent'], 'chest', bevel=0.008)
        add_box(bm, (0.095, 0.105, 0.30), (x, 0, 1.22), M['suit'], 'upper_arm.' + side, bevel=0.022)
        add_box(bm, (0.086, 0.095, 0.26), (x, 0, 0.945), M['suit'], 'forearm.' + side, bevel=0.02)
        add_box(bm, (0.094, 0.103, 0.038), (x, 0, 0.995), M['white'], 'forearm.' + side, bevel=0.008)
        add_box(bm, (0.078, 0.10, 0.115), (x, 0, 0.757), M['dark'], 'hand.' + side, bevel=0.02)

    # ---- legs
    for side, sx in (('L', 1.0), ('R', -1.0)):
        x = 0.098 * sx
        add_box(bm, (0.125, 0.15, 0.42), (x, 0, 0.71), M['suit_d'], 'thigh.' + side, bevel=0.028)
        add_box(bm, (0.105, 0.125, 0.42), (x, 0, 0.29), M['suit_d'], 'shin.' + side, bevel=0.022)
        add_box(bm, (0.12, 0.265, 0.085), (x, -0.055, 0.075), M['white'], 'foot.' + side, bevel=0.022)
        add_box(bm, (0.125, 0.275, 0.032), (x, -0.058, 0.02), M['sole'], 'foot.' + side, bevel=0.01)
        add_box(bm, (0.105, 0.04, 0.03), (x, -0.145, 0.108), M['accent'], 'foot.' + side, bevel=0.008)

    bm.verts.layers.deform.verify()
    pid_lay = bm.verts.layers.int.get('pid')
    if pid_lay is not None:
        bm.verts.layers.int.remove(pid_lay)
    me = bpy.data.meshes.new('RacerBodyMesh')
    bm.to_mesh(me)
    bm.free()
    for m in MATS:
        me.materials.append(m)
    body = bpy.data.objects.new('RacerBody', me)
    bpy.context.scene.collection.objects.link(body)
    for gn in GROUP_NAMES:
        body.vertex_groups.new(name=gn)
    return body

def build_rig():
    ad = bpy.data.armatures.new('RivalRigData')
    arm = bpy.data.objects.new('RivalRig', ad)
    bpy.context.scene.collection.objects.link(arm)
    for ob in bpy.context.view_layer.objects:
        ob.select_set(False)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    with bpy.context.temp_override(active_object=arm, object=arm, selected_objects=[arm], selected_editable_objects=[arm]):
        bpy.ops.object.mode_set(mode='EDIT')
    eb = ad.edit_bones
    def B(name, head, tail, parent=None):
        b = eb.new(name); b.head = head; b.tail = tail
        if parent: b.parent = eb[parent]
        return b
    B('hips',  (0, 0, 0.95), (0, 0, 1.08))
    B('spine', (0, 0, 1.08), (0, 0, 1.26), 'hips')
    B('chest', (0, 0, 1.26), (0, 0, 1.46), 'spine')
    B('neck',  (0, 0, 1.46), (0, 0, 1.54), 'chest')
    B('head',  (0, 0, 1.54), (0, 0, 1.78), 'neck')
    for side, sx in (('L', 1.0), ('R', -1.0)):
        x = 0.255 * sx
        B('upper_arm.' + side, (x, 0, 1.37), (x, 0, 1.07), 'chest')
        B('forearm.' + side,   (x, 0, 1.07), (x, 0, 0.815), 'upper_arm.' + side)
        B('hand.' + side,      (x, 0, 0.815), (x, 0, 0.70), 'forearm.' + side)
        B('thigh.' + side, (0.098 * sx, 0, 0.92), (0.098 * sx, 0, 0.50), 'hips')
        B('shin.' + side,  (0.098 * sx, 0, 0.50), (0.098 * sx, 0, 0.08), 'thigh.' + side)
        B('foot.' + side,  (0.098 * sx, 0, 0.08), (0.098 * sx, -0.20, 0.04), 'shin.' + side)
    with bpy.context.temp_override(active_object=arm, object=arm, selected_objects=[arm], selected_editable_objects=[arm]):
        bpy.ops.object.mode_set(mode='OBJECT')
    return arm

def bind(body, arm):
    body.parent = arm
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm

# ---------------- hand-keyed animation helpers
AX = {'x': Vector((1, 0, 0)), 'y': Vector((0, 1, 0)), 'z': Vector((0, 0, 1))}
REST = {}
ANIM_BONES = ['hips', 'spine', 'chest', 'neck', 'head',
              'upper_arm.L', 'upper_arm.R', 'forearm.L', 'forearm.R', 'hand.L', 'hand.R',
              'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R']
_prevq = {}

def local_quat(bone, rots):
    q = Quaternion()
    for ax, deg in rots:
        q = Quaternion(AX[ax], math.radians(deg)) @ q
    M = REST[bone]
    return (M.inverted() @ q.to_matrix() @ M).to_quaternion()

def set_pose(arm, frame, spec):
    for bn in ANIM_BONES:
        pb = arm.pose.bones[bn]
        q = local_quat(bn, spec.get(bn, []))
        pq = _prevq.get(bn)
        if pq is not None and q.dot(pq) < 0:
            q.negate()
        _prevq[bn] = q.copy()
        pb.rotation_quaternion = q
        pb.keyframe_insert('rotation_quaternion', frame=frame)

def make_action(arm, name, keys):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    ad = arm.animation_data or arm.animation_data_create()
    ad.action = act
    _prevq.clear()
    for fr, spec in keys:
        set_pose(arm, fr, spec)
    if hasattr(ad, 'action_slot') and ad.action_slot is None and len(act.slots) > 0:
        ad.action_slot = act.slots[0]
    log('action', name, 'slots', len(act.slots) if hasattr(act, 'slots') else '?', 'range', tuple(act.frame_range))
    return act

def use_action(arm, act):
    ad = arm.animation_data
    ad.action = act
    if hasattr(ad, 'action_slot') and len(act.slots) > 0:
        ad.action_slot = act.slots[0]

def build_animations(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    for b in arm.data.bones:
        REST[b.name] = b.matrix_local.to_3x3()

    # --- Idle: 96 frames @24fps = 4 s loop. subtle breathing / weight shift.
    idle_keys = [
        (1,  {'hips': [('y', 0.6)], 'chest': [('x', -0.3)], 'head': [('x', 0.2)]}),
        (25, {'hips': [('y', 0.9)], 'spine': [('x', -0.8)], 'chest': [('x', -1.5)],
              'neck': [('x', 0.8)], 'head': [('x', 1.3)],
              'upper_arm.L': [('x', -1.6)], 'upper_arm.R': [('x', -1.6)]}),
        (49, {'hips': [('y', -0.6)], 'chest': [('x', 0.4)], 'head': [('x', -0.8)],
              'upper_arm.L': [('x', 1.0)], 'upper_arm.R': [('x', 1.0)]}),
        (73, {'hips': [('y', -0.3)], 'spine': [('x', -0.4)], 'chest': [('x', -0.8)],
              'head': [('x', 0.5)], 'upper_arm.L': [('x', -0.8)], 'upper_arm.R': [('x', -0.8)]}),
        (97, {'hips': [('y', 0.6)], 'chest': [('x', -0.3)], 'head': [('x', 0.2)]}),
    ]
    idle = make_action(arm, 'Idle', idle_keys)

    # --- Wave: 73 frames (3 s). raise left arm, wave hand, lower, back to rest.
    raise_pose = {
        'upper_arm.L': [('y', -112)], 'forearm.L': [('y', -28)],
        'chest': [('y', 4)], 'spine': [('y', 2)], 'hips': [('y', 1.5)],
        'head': [('y', 4), ('z', 6)], 'upper_arm.R': [('y', 2)],
    }
    def w(hand_deg):
        d = dict(raise_pose); d['hand.L'] = [('y', hand_deg)]; return d
    wave_keys = [
        (1,  {}),
        (8,  w(0)),
        (16, w(28)),
        (24, w(-32)),
        (32, w(28)),
        (40, w(-32)),
        (48, w(18)),
        (56, w(0)),
        (64, {}),
        (73, {}),
    ]
    wave = make_action(arm, 'Wave', wave_keys)
    return idle, wave

# ---------------- scene / camera / lights / render (data API only, no operators)
def build_stage():
    sc = bpy.context.scene
    world = bpy.data.worlds.new('World')
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    bg.inputs[0].default_value = (0.012, 0.02, 0.045, 1.0)
    bg.inputs[1].default_value = 1.0

    # ground plane + stage disk (bmesh, no ops)
    gm = mat('Asphalt', '#23262d', 0.82)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=20.0)
    gme = bpy.data.meshes.new('GroundMesh'); bm.to_mesh(gme); bm.free()
    gme.materials.append(gm)
    ground = bpy.data.objects.new('Ground', gme); sc.collection.objects.link(ground)

    dm = mat('Disk', '#2e323b', 0.6)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=40, radius1=0.55, radius2=0.55, depth=0.012, matrix=Matrix.Translation((0, 0, 0.006)))
    dme = bpy.data.meshes.new('StageDiskMesh'); bm.to_mesh(dme); bm.free()
    dme.materials.append(dm)
    disk = bpy.data.objects.new('StageDisk', dme); sc.collection.objects.link(disk)

    # lights
    def area(name, loc, energy, color, size):
        ld = bpy.data.lights.new(name, 'AREA'); ld.energy = energy; ld.color = color; ld.size = size
        lo = bpy.data.objects.new(name, ld); sc.collection.objects.link(lo)
        lo.location = loc
        direction = Vector((0.1, 0, 1.1)) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        return lo
    area('Key',  (2.6, -3.4, 3.3), 520, (1.0, 0.92, 0.82), 2.4)
    area('Rim',  (-2.6, 2.8, 2.8), 460, (0.5, 0.68, 1.0), 2.2)
    area('Fill', (-2.8, -2.0, 1.6), 90, (0.9, 0.78, 0.72), 2.5)

    # camera
    cd = bpy.data.cameras.new('Cam'); cd.lens = 58
    cam = bpy.data.objects.new('Cam', cd); sc.collection.objects.link(cam)
    cam.location = (2.35, -4.7, 1.68)
    target = Vector((0.05, 0, 1.03))
    cam.rotation_euler = (target - Vector(cam.location)).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam

    rd = sc.render
    rd.engine = 'BLENDER_EEVEE'
    rd.resolution_x = 900; rd.resolution_y = 1120; rd.resolution_percentage = 100
    rd.image_settings.file_format = 'PNG'
    rd.film_transparent = False
    try:
        sc.view_settings.view_transform = 'Standard'
    except Exception as e:
        log('view_transform warn', e)
    try:
        sc.eevee.taa_render_samples = 32
    except Exception as e:
        log('eevee samples warn', e)
    return sc, cam

def render_frames(sc, arm, act, frames, prefix):
    use_action(arm, act)
    for fr in frames:
        sc.frame_set(fr)
        sc.render.filepath = os.path.join(OUT, '%s_%02d.png' % (prefix, fr))
        bpy.ops.render.render(write_still=True)
        log('rendered', sc.render.filepath)

def main():
    with open(LOG, 'w', encoding='utf-8') as f:
        f.write('start\n')
    if os.path.exists(DONE):
        os.remove(DONE)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene

    body = build_character()
    arm = build_rig()
    bind(body, arm)
    idle, wave = build_animations(arm)
    sc, cam = build_stage()

    log('built: verts', len(body.data.vertices), 'polys', len(body.data.polygons), 'bones', len(arm.data.bones),
        'groups', [g.name for g in body.vertex_groups])

    render_frames(sc, arm, idle, [25], 'preview_idle')
    render_frames(sc, arm, wave, [16, 24, 32], 'preview_wave')

    # final state: idle action, frame 1, frame range 1..96
    use_action(arm, idle)
    sc.frame_set(1)
    sc.frame_start = 1; sc.frame_end = 96

    blend = os.path.join(OUT, 'racer_demo.blend')
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    log('saved', blend)

    # glTF export (character + rig + actions) for a future three.js integration
    try:
        for ob in bpy.context.view_layer.objects:
            ob.select_set(False)
        body.select_set(True); arm.select_set(True)
        bpy.context.view_layer.objects.active = arm
        glb = os.path.join(OUT, 'racer_demo.glb')
        bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_animations=True)
        log('glb exported', glb, os.path.getsize(glb) if os.path.exists(glb) else 'missing')
    except Exception as e:
        log('gltf export failed:', repr(e))

    log('stats: actions', [a.name for a in bpy.data.actions])
    with open(DONE, 'w', encoding='utf-8') as f:
        f.write('OK\n')

try:
    main()
except Exception:
    log('EXCEPTION\n' + traceback.format_exc())
    raise
