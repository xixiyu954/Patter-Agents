uniform sampler2D randmap;
uniform sampler2D swell;
uniform float phase;
const float TAU=6.28318530718;
const float viewDist=54.67;
const float ct=0.76822128,st=0.64018440;
vec2 orbit(float cycles){
    float a=phase*TAU*cycles;
    return vec2(cos(a),sin(a));
}
vec4 rough(vec2 p){
    vec2 a=floor(p),b=fract(p);
    return textureLod(randmap,(a+b*b*(3.-2.*b)+.5)/1024.,0.)*2.-1.;
}
const mat2 spin=mat2(.80,-.60,.60,.80);
vec2 fbm(vec2 p){
    vec2 r=rough(p).xy;
    p=2.04*spin*p+323.;
    r+=.55*rough(p).xy;
    p=2.12*spin*p+71.;
    r+=.31*rough(p).xy;
    p=2.06*spin*p+542.;
    r+=.18*rough(p).xy;
    p=2.01*spin*p+72.;
    r+=.098*rough(p).xy;
    return r;
}
vec3 wind(vec2 p) {return textureLod(swell,p/24.+.50125,0.).rgb;}
