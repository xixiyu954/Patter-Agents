"""Offline 3D breaker pass. Requires the 720 wind sea samples from swell.py.
Use 'python tools/tide/render.py --preview 0' or '--movie --ffmpeg ...'.
No assets or GPU software are needed in the final app except the bundled video."""
import argparse, subprocess, time
from pathlib import Path
import moderngl as gl
import numpy as np
from PIL import Image
here=Path(__file__).resolve().parent
out=here.parents[1]/"build"/"tide"
args=argparse.ArgumentParser()
args.add_argument('--preview',type=int,nargs='+',default=[0])
args.add_argument('--movie',action='store_true')
args.add_argument('--ffmpeg',default='ffmpeg')
args.add_argument('--frames',type=int,default=720)
args.add_argument('--file',default='tide.mp4')
args.add_argument('--samples',type=int,choices=(1,2),default=2)
args.add_argument('--test-width',type=int,default=0)
opt=args.parse_args()
ctx=gl.create_standalone_context(require=430)
print(ctx.info['GL_RENDERER'],flush=True)
library=(here/'sea.glsl').read_text(encoding='utf8')
def source(filename): return '#version 430\n'+library+(here/filename).read_text(encoding='utf8')
program=ctx.program(vertex_shader=source('surface.vert'),fragment_shader=source('foam.frag'))
# A real subdivided surface. Perspective, self-occlusion and displacement precede shading.
nx,ny=1800,1050
i=(np.arange(ny,dtype='u4')*(nx+1))[:,None]+np.arange(nx,dtype='u4')
indices=(i[:,:,None]+np.array([0,1,nx+1,nx+1,1,nx+2],dtype='u4')).ravel()
mesh=ctx.vertex_array(program,[],ctx.buffer(indices))
program['grid'].value=(nx,ny)
rng=np.random.default_rng(18403)
white=ctx.texture((1024,1024),4,rng.integers(0,256,size=(1024,1024,4),dtype='u1').tobytes())
white.build_mipmaps()
white.filter=(gl.LINEAR_MIPMAP_LINEAR,gl.LINEAR)
wind=ctx.texture((400,400),3,dtype='f2')
wind.filter=(gl.LINEAR,gl.LINEAR)
white.use(0)
wind.use(1)
program['randmap'].value=0
program['swell'].value=1
width=3840 if opt.movie or not opt.test_width else opt.test_width
height=width*9//16
# 2x2 supersampling protects the fine glints and scattered foam from temporal aliasing.
size=(width*opt.samples,height*opt.samples)
resolved=ctx.simple_framebuffer((width,height),components=4)
resolve=ctx.program(vertex_shader="""#version 430
out vec2 tc;
void main(){
    tc=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(tc*2.-1.,0,1);
}""",fragment_shader="""#version 430
in vec2 tc; out vec4 frag; uniform sampler2D frame;
void main(){ frag=texture(frame,tc); }""")
quad=ctx.vertex_array(resolve,[])
resolve['frame'].value=2
# Use a sampleable color surface for the resolve pass.
image=ctx.texture(size,4)
image.filter=(gl.LINEAR,gl.LINEAR)
fbo=ctx.framebuffer([image],ctx.depth_renderbuffer(size))
fbo.use()
ctx.enable(gl.DEPTH_TEST)
def sample(frame):
    program['phase'].value=frame/720.
    wind.write((out/('swell%03d.f16'%(frame%720))).read_bytes())
    fbo.use()
    ctx.enable(gl.DEPTH_TEST)
    fbo.clear(1,0,1)
    mesh.render()
    resolved.use()
    ctx.disable(gl.DEPTH_TEST)
    image.use(2)
    quad.render(vertices=3)
    return resolved.read(components=4,alignment=4)
start=time.perf_counter()
if not opt.movie:
    for frame in opt.preview:
        im=Image.frombytes('RGBA',(width,height),sample(frame)).convert('RGB')
        im.save(out/('proof%03d.png'%frame))
        im.resize((1280,720),Image.Resampling.LANCZOS).save(out/('screen%03d.jpg'%frame),quality=95)
        print(frame,time.perf_counter()-start,flush=True)
else:
    dest=out/opt.file
    cmd=[opt.ffmpeg,'-nostdin','-hide_banner','-loglevel','warning','-y',
         '-f','rawvideo','-pix_fmt','rgba','-s','3840x2160','-r','60','-i','pipe:0',
         '-an','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
         '-color_primaries','bt709','-colorspace','bt709','-color_trc','bt709',
         '-c:v','h264_nvenc','-profile:v','high','-level:v','5.2','-preset','p6','-tune','hq',
         '-rc','vbr','-cq','15','-b:v','106M','-maxrate','150M','-bufsize','186M',
         '-spatial-aq','1','-aq-strength','7','-g','120','-bf','3','-movflags','+faststart',str(dest)]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as video:
        try:
            for f in range(opt.frames):
                video.stdin.write(sample(f))
                if f%30==0: print(f, time.perf_counter()-start,flush=True)
        finally: video.stdin.close()
        if video.wait(): raise RuntimeError('encoding failed')
    print(dest,dest.stat().st_size, time.perf_counter()-start,flush=True)
