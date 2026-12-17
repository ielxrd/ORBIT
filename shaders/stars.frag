#version 300 es
precision highp float;
in vec4 tint;
in float flare;
flat in vec3 sprite;
out vec4 color;
void main(){
 vec2 p=(gl_FragCoord.xy-sprite.xy)*sprite.z;
 float r=length(p);
 float h;
 if(flare<.1)h=exp(-r*r*5.7);
 else {
   h=1.27*exp(-r*r*97.)+.37*exp(-6.3*r);
   h+=.17*(1.-r)*exp(-min(abs(p.x),abs(p.y))*54.)*flare;
 }
 color=vec4(tint.rgb*h*tint.a,0.);
}