"""Create the physical small-scale sea used by the offline breaker renderer.
Run in Blender 4.2+ from studio. The .blend is the water simulation pass."""
from pathlib import Path
import bpy, numpy as np, math, time, sys
from mathutils import Vector
out=Path(__file__).resolve().parents[2]/"build"/"tide"
out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.name="Patter | Wind sea - simulation pass"
scene.render.resolution_x, scene.render.resolution_y = 3840,2160
scene.render.fps=60
scene.frame_start=1
scene.frame_end=720
bpy.ops.mesh.primitive_plane_add(size=2)
water=bpy.context.object
water.name="Short wind waves | 24m"
m=water.modifiers.new('Wind sea','OCEAN')
m.geometry_mode='GENERATE'
m.viewport_resolution=m.resolution=20
m.spatial_size=24
m.wave_scale=.68
m.wind_velocity=6
m.wave_scale_min=.022
m.wave_alignment=.45
m.wave_direction=math.pi-.22
m.damping=.91
m.choppiness=.9
m.random_seed=849
m.spectrum="PHILLIPS"
m.use_normals=True
for frame,t in ((1,14),(721,26)):
    m.time=t
    m.keyframe_insert(data_path='time',frame=frame)
for curve in water.animation_data.action.fcurves:
    for key in curve.keyframe_points:
        key.interpolation='LINEAR'
scene.frame_set(1)
m.filepath="//cache"
bpy.ops.object.camera_add(location=(0,-11,14))
cam=bpy.context.object
cam.rotation_euler=(Vector((0,0,0))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.lens=45
scene.camera=cam
bpy.ops.wm.save_as_mainfile(filepath=str(out/'WindSea.blend'))
def sample(t):
    m.time=t
    mesh=water.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    side=round(len(mesh.vertices)**.5)
    xyz=np.empty((side,side,3),dtype=np.float32)
    mesh.vertices.foreach_get("co",xyz.ravel())
    if xyz[0,-1,0] < xyz[0,-1,1]:
        xyz=xyz.transpose((1,0,2))
    xyz=xyz[:size,:size].copy()
    # Only displacement (never rest position) participates in the phase mix.
    axis=np.linspace(-12,12,size,endpoint=False,dtype=np.float32)
    xyz[...,0]-=axis[None,:]
    xyz[...,1]-=axis[:,None]
    return xyz
start=time.time()
size=m.resolution**2
a=sample(14)
print("GRID",a.shape,a[0,0],a[-1,0],a[0,-1],a[...,2].std(),a[...,2].min(),a[...,2].max(),flush=True)
assert a.shape==(size,size,3)
# Blend two phase-offset FFT surfaces at equal energy, with zero end
# derivatives on the weights. At t=12 the input is the exact t=0 surface.
def bake(frame):
    t=frame/60
    raw=sample(14+t)
    if frame:
        w=math.pi/4*(1-math.cos(math.pi*frame/720))
        raw=math.cos(w)*raw+math.sin(w)*sample(2+t)
    if frame==0: print("Displacement min/max",raw.min((0,1)),raw.max((0,1)),flush=True)
    raw.astype('<f2').tofile(out/('swell%03d.f16'%frame))
frames=720 if '--bake' in sys.argv else 3
for frame in range(frames):
    bake(frame)
    if frame%60==0: print(frame, time.time()-start,flush=True)
print("Done",frames,time.time()-start,flush=True)
