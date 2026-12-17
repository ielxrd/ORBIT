#version 300 es
precision highp float;
uniform sampler2D scene;
uniform vec2 size,principal;
uniform float lensCount,focus;
uniform vec4 shadows[26];
out vec4 color;
vec3 linearLight(vec2 p,float l){vec3 a=textureLod(scene,p,l).rgb;return a*a*7.;}
vec3 haze(vec2 p,float l){
 vec2 h=exp2(l-1.)/vec2(textureSize(scene,0));
 return .25*(linearLight(p+h,l)+linearLight(p-h,l)+linearLight(p+vec2(h.x,-h.y),l)+linearLight(p-vec2(h.x,-h.y),l));
}
void main(){
 // Match the exact impact-parameter test used by the lens, even off axis.
 vec3 ray=normalize(vec3((vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)-principal)/focus,1.));
 float z=1.,bloom=1.;
 for(int i=0;i<26;i++){
   if(float(i)>=lensCount)break;
   vec4 h=shadows[i];
   float t=dot(h.xyz,ray);
   float b=length(cross(h.xyz,ray));
   if(t>0.&&b<h.w){
     float front=max(.00001,(t-sqrt(max(0.,h.w*h.w-b*b)))*ray.z);
     z=min(z,front/(1.+front));
     bloom=min(bloom,smoothstep(.48,1.,b/h.w));
   }
 }
 gl_FragDepth=z;
 vec2 p=gl_FragCoord.xy/size;
 vec3 rgb=linearLight(p,0.);
 vec3 glow=.18*haze(p,2.)+.23*haze(p,3.8)+.22*haze(p,5.6)+.19*haze(p,7.);
 rgb+=mix(bloom,1.,smoothstep(.06,.8,max(rgb.r,max(rgb.g,rgb.b))))*max(vec3(0.),glow-.055)*vec3(.94,.88,.79);
 float g=fract(52.982*fract(dot(vec2(.06711056,.00583715),gl_FragCoord.xy)));
 color=vec4(1.-exp(-rgb*1.1)+.012*(g-.5),1.);
}