"""Preview renders of the exported GLBs. blender --background --python render.py -- jobs.json
A job: {out, night, eye, look, fov, size, items:[{file, at, yaw, tint}], ground}. Coordinates are y up as in the map."""
import bpy, json, math, os, sys
from mathutils import Vector
OUT = sys.argv[sys.argv.index('--')+1:]
jobs = json.load(open(OUT[0]))
MODELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models')
W = lambda p: Vector((p[0], -p[2], p[1]))

def material(night, tint):
    m = bpy.data.materials.new('v'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; N.clear()
    def math_(op, a, b):
        n = N.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L.new(v, n.inputs[i])
        return n.outputs[0]
    def mix(f, a, b):
        n = N.new('ShaderNodeMix'); n.data_type = 'RGBA'; L.new(f, n.inputs[0])
        for s, v in ((n.inputs[6], a), (n.inputs[7], b)):
            if isinstance(v, tuple): s.default_value = (*v, 1)
            else: L.new(v, s)
        return n.outputs[2]
    c = N.new('ShaderNodeAttribute'); c.attribute_name = COLOR; p = N.new('ShaderNodeAttribute'); p.attribute_name = '_PART'; pt = p.outputs['Fac']
    is_ = lambda k: math_('COMPARE', pt, float(k)) if False else math_('LESS_THAN', math_('ABSOLUTE', math_('SUBTRACT', pt, float(k)), 0), .4)
    tn = N.new('ShaderNodeMix'); tn.data_type = 'RGBA'; tn.blend_type = 'MULTIPLY'; L.new(is_(1), tn.inputs[0]); L.new(c.outputs['Color'], tn.inputs[6]); tn.inputs[7].default_value = (*tint, 1)
    base = tn.outputs[2]
    glow = mix(math_('MULTIPLY', is_(2), math_('MAXIMUM', math_('SUBTRACT', 1.0, c.outputs['Alpha']), .45)), (0,0,0), (1.0,.74,.42) if night else (0,0,0))
    glow = mix(is_(6), glow, mix(is_(6), (0,0,0), c.outputs['Color'])) if night else glow
    glow = mix(is_(3), glow, (6,5.6,4.6) if night else (1.6,1.6,1.5)); glow = mix(is_(4), glow, (5,.12,.06) if night else (.9,.03,.02))
    glow = mix(is_(5), glow, (3.2,1.25,.2) if night else (1.8,.7,.1)); glow = mix(is_(7), glow, (.95,.66,.34) if night else (0,0,0))
    b = N.new('ShaderNodeBsdfPrincipled'); L.new(base, b.inputs['Base Color']); L.new(glow, b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1
    g = math_('MAXIMUM', is_(2), is_(7)); r = math_('SUBTRACT', .5, math_('MULTIPLY', g, .38)); L.new(r, b.inputs['Roughness'])
    L.new(c.outputs['Alpha'], b.inputs['Alpha'])
    o = N.new('ShaderNodeOutputMaterial'); L.new(b.outputs[0], o.inputs[0]); m.use_backface_culling = True
    return m
COLOR = 'Color'
def flat(col, rough=.9):
    m = bpy.data.materials.new('g'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; return m
def hexlin(h): return tuple(((int(h[i:i+2],16)/255+.055)/1.055)**2.4 for i in (1,3,5))

for J in jobs:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    S = bpy.context.scene; night = J.get('night', False)
    S.render.engine = 'BLENDER_EEVEE'; S.eevee.taa_render_samples = 24
    S.render.resolution_x, S.render.resolution_y = J.get('size', [1280, 720]); S.view_settings.view_transform = 'AgX' if False else 'Standard'
    w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.02,.03,.06,1) if night else (.55,.68,.85,1); w.node_tree.nodes['Background'].inputs[1].default_value = .8 if night else .75
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); S.collection.objects.link(sun); sun.data.energy = .12 if night else 3.0; sun.data.angle = .02
    sun.data.color = (.6,.7,1) if night else (1,.95,.86); sun.rotation_euler = W(J.get('sun', [-.5,-1,-.45])).to_track_quat('-Z', 'Y').to_euler()
    for it in J['items']:
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, it['file']))
        new = [o for o in bpy.data.objects if o not in before]
        for o in new:
            if o.type == 'MESH':
                COLOR = o.data.color_attributes[0].name
                o.data.materials.clear(); o.data.materials.append(material(night, hexlin(it.get('tint', '#ffffff'))))
            if o.parent is None:
                o.rotation_mode = 'XYZ'; o.rotation_euler = (o.rotation_euler[0], o.rotation_euler[1], it.get('yaw', 0)) if o.type != 'MESH' else (0, 0, it.get('yaw', 0)); o.location = W(it.get('at', [0,0,0]))
    if J.get('ground', True):
        bpy.ops.mesh.primitive_plane_add(size=6000); bpy.context.object.data.materials.append(flat((.16,.165,.18) if not night else (.10,.10,.12)))
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(cam); S.camera = cam
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(J.get('fov', 35)); cam.data.clip_end = 20000
    e, l = W(J['eye']), W(J['look']); cam.location = e; cam.rotation_euler = (l-e).to_track_quat('-Z', 'Y').to_euler()
    S.render.filepath = J['out']; S.render.image_settings.file_format = 'JPEG'; S.render.image_settings.quality = 90
    bpy.ops.render.render(write_still=True); print('RENDERED', J['out'])
