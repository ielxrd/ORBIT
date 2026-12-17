#version 300 es
layout(location=0)in vec4 point;
layout(location=1)in vec4 pigment;
layout(location=2)in float z;
uniform vec2 viewport;
uniform float scale;
uniform vec2 raster;
flat out vec3 sprite;
out vec4 tint;
out float flare;
void main(){
 gl_Position=vec4(point.xy/viewport*vec2(2.,-2.)+vec2(-1.,1.),(z-1.)/(z+1.),1.);
 gl_PointSize=max(1.,point.z*scale);
 sprite=vec3((gl_Position.xy*.5+.5)*raster,2./gl_PointSize);
 tint=pigment;flare=point.w;
}