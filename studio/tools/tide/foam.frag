in vec3 ocean;
in vec2 wpos;
in vec4 wall;
in vec3 face;
out vec4 color;
vec2 slopes(vec2 p){
    vec2 e=vec2(.06,0.);
    return vec2(wind(p+e).z-wind(p-e).z,wind(p+e.yx).z-wind(p-e.yx).z)/.12;
}
void main(){
    vec2 p=wpos;
    float d=wall.x, h=wall.y, force=wall.z;
    vec3 eye=normalize(vec3(0,-35,42)-ocean);
    vec2 a=orbit(1.), b=orbit(2.);
    vec2 breeze=fbm(.32*p+.22*a);
    vec2 cap=fbm(3.7*p+1.3*breeze+.58*b);
    vec2 sand=fbm(17.*p+1.8*cap+.71*a+23.);
    vec2 dust=rough(p*74.+a).xy;
    vec3 n=normalize(cross(dFdy(ocean),dFdx(ocean)));
    if(n.z<0.) n=-n;
    n=normalize(n+vec3(-.36*slopes(6.*spin*p)+.033*cap+.027*sand+.021*dust,0.));
    float fresnel=.027+.973*pow(1.-clamp(dot(eye,n),0.,1.),5.);
    vec3 reflected=reflect(-eye,n);
    float glint=clamp(dot(reflected,normalize(vec3(-.38,.68,.69))),0.,1.);
    vec3 sky=mix(vec3(.89,.97,1.1),vec3(.156,.44,.74),smoothstep(0.,.98,reflected.z));
    float milk=clamp(.21+.13*breeze.x+.33*face.x+.25*face.y+.3*h-.12*wall.w+.085*cap.x,0.,1.);
    float depth=smoothstep(-.7,.98,breeze.y*.26+sin(.13*p.x+.084*p.y+.19*a.y));
    vec3 sea=mix(vec3(.001,.034,.09),vec3(.005,.218,.255),milk);
    sea+=vec3(.001,.052,.032)*depth;
    sea*=.78+.38*n.z+.5*n.x+.20*cap.y;
    sea+=vec3(.0,.18,.135)*h*(.62+.28*cap.x);
    sea*=1.-.29*exp(-pow(abs(d+1.04+.15*cap.x)*1.55,2.));
    sea=mix(sea,sky,fresnel);
    sea+=(.042*pow(glint,12.)+.24*pow(glint,260.)+1.33*pow(glint,2200.))*vec3(1.,.97,.84);
    // Turbulent foam in the crest and churned water behind it.
    vec2 flow=p+vec2(.3*b.x,.22*a.y)+.28*breeze;
    vec2 churn=fbm(flow*1.65+.50*cap+.26*b);
    vec2 bubbles=fbm(flow*6.8+.97*churn+1.14*cap+.13*sand);
    float u=d+.36*breeze.y+.27*churn.x+.115*bubbles.x+.069*sand.x;
    float width=.34+.78*force+.34*breeze.x+.265*churn.y;
    float age=max(0.,u)/max(.3,width);
    // Suppress any interpolation between unrelated nearest fronts.
    float front=smoothstep(-.64,-.29,u)*(1.-smoothstep(4.9,6.05,face.z));
    float wake=exp(-1.6*age);
    float fragments=abs(bubbles.y+.25*sand.y+.07*dust.y);
    float lace=1.-smoothstep(.012,.21,abs(churn.y+.29*bubbles.x+.09*sand.y));
    float plume=1.-smoothstep(.07,.48,abs(churn.x-.38*bubbles.y+.08*sand.y));
    float bubble=1.-smoothstep(.04,.25,fragments);
    float wash=front*(1.-smoothstep(1.35,3.75,age));
    float froth=(1.01+.38*force)*wake+.25*churn.x+.21*bubbles.x+.17*sand.x+.13*dust.x+.46*bubble+.38*lace*plume;
    float foam=wash*smoothstep(.39,.92,froth);
    float cloud=wash*clamp(.42*wake+.24*churn.y+.07*sand.y+.07+.25*lace,0.,1.);
    foam=mix(foam,foam+.27*plume*lace*wash,smoothstep(.25,1.23,age));
    sea=mix(sea,vec3(.17,.54,.55),cloud);
    vec3 cream=mix(vec3(.34,.59,.655),vec3(1.01,1.035,1.045),
        clamp(.27+.52*wake+.15*churn.y+.14*bubbles.x+.13*sand.y+.12*dust.x,0.,1.));
    sea=mix(sea,cream,min(1.,foam));
    color=vec4(pow(max(vec3(0.),sea),vec3(.455)),1.);
}
