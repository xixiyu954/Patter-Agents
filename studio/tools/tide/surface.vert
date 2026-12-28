uniform ivec2 grid;
out vec3 ocean;
out vec2 wpos;
out vec4 wall;
out vec3 face;
vec2 ridge(vec2 p,float off,float seed){
    float a=TAU*phase;
    float y=p.y+seed;
    float bend=1.13*sin(.29*y+a+seed*.1)+.47*sin(.71*y-a)+.22*sin(1.15*y+a);
    float d=mod(p.x-.33*p.y+45.*phase-off+22.5-bend,45.)-22.5;
    float v=.78+.145*sin(seed*.61)+.24*sin(.52*y+a)+.11*sin(1.38*y-a);
    return vec2(d,v);
}
void main(){
    ivec2 ij=ivec2(gl_VertexID%(grid.x+1),gl_VertexID/(grid.x+1));
    vec2 fr=(vec2(ij)/vec2(grid)-.5)*vec2(.94,.615);
    float y=fr.y*viewDist/(ct-st*fr.y);
    vec2 p=vec2(fr.x*(viewDist+st*y),y);
    vec3 fft=wind(p);
    vec3 chop=wind(spin*p*3.23+12.5);
    vec2 r=ridge(p,-13.8,76.);
    vec2 b=ridge(p,0.6,19.);
    vec2 c=ridge(p,16.9,45.);
    if(abs(b.x)<abs(r.x)) r=b;
    if(abs(c.x)<abs(r.x)) r=c;
    float d=r.x+.24*fft.x+.19*chop.z;
    float strength=r.y+.15*fft.z;
    float q=d/(d<0.?.98:2.08);
    float h=exp(-q*q);
    float ramp=exp(-.30*pow(abs(d+1.82),2.));
    float level=h*(.56+.68*strength)-.32*ramp;
    vec2 noise=fbm(p*1.7+.48*orbit(2.));
    vec3 pos=vec3(p,level)+.49*fft+.106*chop;
    pos.z+=h*(noise.x*.092+noise.y*.047);
    pos.x-=.41*h*strength;
    float zview=viewDist+st*pos.y-ct*pos.z;
    gl_Position=vec4(pos.x/.43,-(ct*pos.y+st*pos.z)/.241875,.5*zview-26.,zview);
    wpos=p;
    ocean=pos;
    wall=vec4(d,h,strength,ramp);
    face=vec3(fft.z,chop.z,abs(d));
}
