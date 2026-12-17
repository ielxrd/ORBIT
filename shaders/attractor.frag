#version 300 es
precision highp float;
in vec3 flux;
flat in vec3 sprite;
out vec4 color;
void main(){
 vec2 uv=(gl_FragCoord.xy-sprite.xy)*sprite.z;
 float r=dot(uv,uv);
 color=vec4(flux*exp(-r*4.2),0.);
}
