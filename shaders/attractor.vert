#version 300 es
precision highp float;
precision highp int;
uniform float time;
uniform vec3 deepEye;
out vec3 flux;
uniform vec2 raster;
flat out vec3 sprite;
const float TAU=6.28318530718;
float randf(uint k){
 k^=k>>16;k*=0x7feb352du;k^=k>>15;k*=0x846ca68bu;k^=k>>16;
 return float(k)/4294967296.;
}
// Curves in a distant local 3-D frame. Integer cycle counts, no respawn pop.
void main(){
 uint id=uint(gl_VertexID), strand=id/384u, bundle=strand/12u;
 float s=randf(strand*49u+21u), a=randf(bundle*511u+6u);
 float b=randf(bundle*123u+2u), d=randf(strand*17u+37u), k=randf(id+190721u);
 float salt=randf(id*47u+3u);
 float cycle=fract(time/192.);
 float beat=TAU*cycle;
 float u=float(id%384u)/384.;
 bool mote=randf(id*32u+11u)>.991;
 bool mist=!mote&&randf(id*417u)>.955;
 bool tail=bundle>=20u;
 float t=fract(u+.29*s-(mote?cycle*(s>.73?2.:1.):.009*sin(beat+TAU*s)));
 float phase=TAU*(d+.1*a);
 float pulse=sin(14.*t+TAU*a+beat*2.);
 float f=sin(6.*t+a*7.+.22*sin(beat+d));
 float g=sin(16.*t+7.*b+1.6*f+beat);
 float dir=(bundle%2u==0u)?-1.:1.;
 vec3 p;
 if(!tail){
   float x=dir*pow(t,1.08)*(.49+.46*b);
   float y=.34+.29*x+.072*sin(4.2*x+.6)-.07*abs(x);
   y+=(.045*g+.083*f+(.24*a-.12))*(1.-t)+.017*sin(28.*t+b*18.);
   p=vec3(x,y,(b-.5)*.81+.17*f+.07*sin(8.*t+phase+beat));
 }else{
   float reach=(bundle==20u||bundle==21u)?.75:.22+.55*b;
   float x=dir*(reach*pow(t,1.32)+.054*sin(t*8.+a*4.)+.035*f);
   float y=.39-1.42*t+.11*sin(t*3.6+b*5.)+.047*g;
   p=vec3(x,y,(a-.5)*.96+.26*f);
 }
 float spread=(.006+.064*s*s)*(.68+.32*f);
 p+=spread*vec3(sin(phase+9.*t+f),cos(phase+13.*t+g)*2.,sin(phase+8.*t));
 float jitter=.0016+.026*step(.74,s)+.05*step(.957,s);
 p.xy+=jitter*vec2(k-.5,2.*salt-1.);
 p.xy+=.004*vec2(sin(t*71.+phase+g),cos(56.*t+phase+g));
 if(mote)p+=vec3(.04*sin(beat+phase),.14*(salt-.5),.09*cos(beat+phase));
 // Slow precession exposes the near and far branches. Perspective is
 // evaluated for every particle before additive radiance accumulation.
 float angle=.14*sin(beat);
 p.xz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xz;
 vec3 q=vec3(.23,.135,.32)*p+vec3(0.,0.,1.)-deepEye;
 gl_Position=vec4(q.xy/vec2(.325,.21),0.,q.z);
 float energy=(.24+.76*k)*(.78+.22*pulse)*(.6+.4*d);
 energy*=(1.-smoothstep(.42,1.,t))*(tail?1.26:.84);
 energy*=smoothstep(0.,.04,t)*clamp(1.-.84*p.z,.33,1.48);
 gl_PointSize=clamp((mist?12.+21.*s:(mote?1.8+3.7*k:1.13+1.08*salt))/q.z,1.,60.);
 sprite=vec3((gl_Position.xy/gl_Position.w*.5+.5)*raster,2./gl_PointSize);
 vec3 hue=mix(vec3(1.,.51,.115),vec3(1.,.93,.62),.65*d+.21*(1.-p.z));
 flux=hue*energy*(mist?.021:(mote?1.88:.51));
}
