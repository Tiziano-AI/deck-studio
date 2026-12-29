import bpy,sys,math,os,random
from mathutils import Vector,Matrix
W=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
argv=sys.argv[sys.argv.index('--')+1:]
def reset(w=1920,h=1080,samples=128,view='AgX',look='None',film=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.render.engine='CYCLES'
    p=bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type='METAL'; p.refresh_devices()
    for d in p.devices: d.use=(d.type=='METAL')
    c=s.cycles; c.device='GPU'; c.samples=samples; c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'
    try: c.denoising_use_gpu=True
    except Exception: pass
    c.use_adaptive_sampling=True; c.adaptive_threshold=0.01
    s.render.resolution_x=w; s.render.resolution_y=h; s.render.resolution_percentage=100
    s.view_settings.view_transform=view; s.view_settings.look=look
    s.render.film_transparent=film
    wd=bpy.data.worlds.new('w'); s.world=wd; wd.use_nodes=True
    return s
def bg(color,strength=1):
    n=bpy.context.scene.world.node_tree.nodes; b=n.get('Background') or n.new('ShaderNodeBackground')
    out=n.get('World Output') or n.new('ShaderNodeOutputWorld')
    bpy.context.scene.world.node_tree.links.new(b.outputs[0],out.inputs[0])
    b.inputs[0].default_value=(*color,1); b.inputs[1].default_value=strength
def ortho(scale,loc=(0,0,10),rot=(0,0,0)):
    c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.ortho_scale=scale; c.clip_end=1000
    o=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(o); o.location=loc; o.rotation_euler=rot
    bpy.context.scene.camera=o; return o
def persp(loc,target,lens=50):
    c=bpy.data.cameras.new('c'); c.lens=lens; c.clip_end=2000
    o=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(o); o.location=loc
    o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    bpy.context.scene.camera=o; return o
def sun(rot,energy=3,angle=0.01,color=(1,1,1)):
    l=bpy.data.lights.new('s','SUN'); l.energy=energy; l.angle=angle; l.color=color
    o=bpy.data.objects.new('s',l); bpy.context.collection.objects.link(o); o.rotation_euler=rot; return o
def area(loc,target,size,energy,color=(1,1,1),sy=None):
    l=bpy.data.lights.new('a','AREA'); l.energy=energy; l.size=size; l.color=color
    if sy: l.shape='RECTANGLE'; l.size_y=sy
    o=bpy.data.objects.new('a',l); bpy.context.collection.objects.link(o); o.location=loc
    o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); return o
def link(o,mat=None):
    bpy.context.collection.objects.link(o)
    if mat: o.data.materials.append(mat)
    return o
def mesh(name,v,f,mat=None,smooth=False):
    m=bpy.data.meshes.new(name); m.from_pydata(v,[],f); m.update()
    if smooth: m.polygons.foreach_set('use_smooth',[True]*len(m.polygons))
    return link(bpy.data.objects.new(name,m),mat)
class N:
    """tiny node helper"""
    def __init__(s,name):
        s.m=bpy.data.materials.new(name); s.m.use_nodes=True; s.t=s.m.node_tree; s.t.nodes.clear()
        s.out=s.t.nodes.new('ShaderNodeOutputMaterial')
    def a(s,typ,inp={},**kw):
        n=s.t.nodes.new('ShaderNode'+typ)
        for k,v in kw.items(): setattr(n,k,v)
        for k,v in inp.items():
            if isinstance(v,bpy.types.NodeSocket): s.t.links.new(v,n.inputs[k])
            else: n.inputs[k].default_value=v
        return n
    def l(s,a,b): s.t.links.new(a,b)
    def ramp(s,fac,stops,interp='LINEAR'):
        n=s.t.nodes.new('ShaderNodeValToRGB'); e=n.color_ramp.elements; n.color_ramp.interpolation=interp
        while len(e)<len(stops): e.new(0.5)
        for i,(p,c) in enumerate(stops):
            e[i].position=p; e[i].color=(*c,1) if len(c)==3 else c
        s.l(fac,n.inputs[0]); return n
    def math(s,op,a,b=0.0,clamp=False):
        n=s.t.nodes.new('ShaderNodeMath'); n.operation=op; n.use_clamp=clamp
        for i,v in enumerate((a,b)):
            if isinstance(v,bpy.types.NodeSocket): s.l(v,n.inputs[i])
            else: n.inputs[i].default_value=v
        return n.outputs[0]
    def mix(s,fac,a,b,blend='MIX'):
        n=s.t.nodes.new('ShaderNodeMix'); n.data_type='RGBA'; n.blend_type=blend
        for k,v in ((0,fac),(6,a),(7,b)):
            if isinstance(v,bpy.types.NodeSocket): s.l(v,n.inputs[k])
            elif k==0: n.inputs[0].default_value=v
            else: n.inputs[k].default_value=(*v,1) if len(v)==3 else v
        return n.outputs[2]
def render(path):
    s=bpy.context.scene; s.render.filepath=path
    e=os.path.splitext(path)[1]
    s.render.image_settings.file_format={'.png':'PNG','.exr':'OPEN_EXR'}[e]
    if e=='.png': s.render.image_settings.color_mode='RGBA' if s.render.film_transparent else 'RGB'
    bpy.ops.render.render(write_still=True)
def sunv(vec,energy=3,angle=0.01,color=(1,1,1)):
    """sun shining from direction vec"""
    o=sun((0,0,0),energy,angle,color); o.rotation_euler=Vector(vec).to_track_quat('Z','Y').to_euler(); return o
def viewcam(dist,cx,cz,front=0.0,width=19.2):
    """view camera: plane y=front stays rectilinear and to scale (width units across), eye at (cx,cz)"""
    c=bpy.data.cameras.new('c'); c.clip_end=5000; c.sensor_width=36; c.lens=36*dist/width
    o=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(o); o.location=(cx,front-dist,cz); o.rotation_euler=(math.pi/2,0,0)
    c.shift_x=-cx/width; c.shift_y=-cz/width; bpy.context.scene.camera=o; return o
