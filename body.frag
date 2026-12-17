#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D fields;
uniform vec3 C,R,D,B,light,tone;
uniform vec2 size,center;
uniform float bodyRadius,time,focal,seed,kind,alpha;
out vec4 image;
const float PI=3.14159265359;
float sq(float d){return d*d;}
float sat(float v){return clamp(v,0.,1.);}
vec3 spin(vec3 p,vec3 axis,float t){return p*cos(t)+cross(axis,p)*sin(t)+axis*dot(p,axis)*(1.-cos(t));}
vec3 grain(vec3 p){
 vec3 w=p*p+.001;w/=dot(w,vec3(1.));
 p+=.237*seed;
 return w.x*textureLod(fields,p.zy,0.).rgb+w.y*textureLod(fields,p.xz,0.).rgb+w.z*textureLod(fields,p.xy,0.).rgb;
}
void main(){
 vec2 uv=(vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)-center)/focal;
 vec3 rd=normalize(R*uv.x+D*uv.y-B);
 float z=dot(C,rd);
 if(z<0.)discard;
 vec3 off=rd*z-C;
 float r=length(off);
 float pix=clamp(length(C)*.68/focal,.0007,.18);
 float hit=1.-smoothstep(1.-pix,1.+pix,r);
 float depth=sqrt(max(0.,1.-r*r));
 float nearest=z-depth;
 vec3 n=normalize(off-rd*depth);
 float family=fract(seed*7.79);
 vec3 axis=normalize(vec3(.74*cos(seed),1.,.13+.56*sin(seed*1.73)));
 vec3 p=spin(n,axis,-time*(.008+.017*family)-.47*seed);
 vec3 l=normalize(light);
 float d=dot(l,n);
 vec3 rgb=vec3(0.);
 float cover=hit;
 if(kind==0.){
   if(r>5.)discard;
   float gap=max(0.,r-1.);
   if(r<1.+pix){
     vec3 a=grain(p*.72),b=grain(p*2.35+.073*a),f=grain(p*5.31);
     float flakes=.45*a.r+.23*b.g+.52*(1.-b.b)+.59*f.b-.46*a.b;
     float sunspot=smoothstep(.23,.41,a.r+.5*b.g-.16*f.r);
     vec3 tint=tone*tone;
     vec3 col=mix(tint*tint,vec3(1.,.99,.96),sat(.09+.33*flakes+.29*depth));
     float cells=sat(.49+1.52*(flakes-.52)+.62*(f.g-.45));
     float limb=.61+.37*pow(depth,.53);
     float lightness=limb*(.76+.41*cells)*(.6+.4*sunspot);
     rgb=col*lightness*hit;
   }
   vec2 st=vec2(atan(off.y,off.x)/PI,gap*.16);
   vec3 loop=textureLod(fields,st*vec2(3.,1.)+time*.003,0.).rgb;
   float corona=(.22*exp(-gap*1.6)+.19*exp(-gap*5.2)+.55*exp(-gap*13.))*(.52+1.25*loop.r);
   rgb+=(tone*tone*corona+vec3(1.,.89,.61)*.28*exp(-gap*37.))*(1.-hit+.04*hit);
 }else{
   if(r<1.+pix){
    vec3 a=grain(p*.92),b=grain(p*1.89+.067*a.r),c=grain(p*4.53+.056*b.g);
    vec3 base,emission=vec3(0.);
    float lat=dot(p,axis);
    float longi=dot(p,normalize(cross(axis,vec3(.3,0.,1.))));
    float h=.41*a.r+.29*b.r+.19*c.g+.11*b.g;
    if(kind==2.){
      float y=lat+.038*(a.r-.5)+.026*(b.g-.5)+.013*(c.b-.44);
      float band=sin(y*(24.+17.*family)+seed)*.24+sin(y*62.)*.13+.038*sin(y*263.);
      float stripe=textureLod(fields,vec2(.34+p.x*.03,y*.81),0.).g;
      base=mix(tone*vec3(.39,.29,.21),mix(tone,vec3(.98,.94,.87),.65),sat(.42+band+.88*(stripe-.47)+.56*(h-.43)));
      base*=.98-.43*pow(abs(lat),6.);
    }else if(kind==1.){
      float coast=smoothstep(.47,.505,h+.085*(family-.42));
      base=mix(vec3(.008,.04,.108)+.52*tone*h,vec3(.28,.296,.24)+.57*(b.r-.36),coast);
      float glint=pow(sat(dot(reflect(-l,n),-rd)),70.);
      base+=vec3(.86,.95,1.)*glint*(1.-coast);
      vec3 vap=spin(p,axis,.004*time+.6*lat+.053*sin(lat*14.));
      vec3 clouds=grain(vap*1.08+.042*a.r);
      base=mix(base,vec3(.91,.935,.96),smoothstep(.55,.79,clouds.r*.58+clouds.g*.41+.14*c.r));
      base=mix(base,vec3(.87,.9,.98),smoothstep(.86,.96,abs(lat)+.13*(b.g-.56)));
    }else if(kind==4.){
      // Iron oxide deserts with eroded mesas and wind-blown stratification.
      float level=lat+.64*(a.r-.5)+.22*(b.g-.5)+.13*(c.r-.5);
      float beds=.062*sin(65.*level)+.035*sin(172.*level);
      float scar=exp(-abs(level+.17+.115*sin(longi*8.))*68.);
      base=mix(tone*.55,vec3(.96,.761,.499),sat(.17+1.12*(h-.33)+beds))*(.92-.47*scar+.38*(c.g-.46));
      base=mix(base,vec3(.96,.915,.84),smoothstep(.92,.983,abs(lat)+.13*(b.g-.44)));
    }else if(kind==5.){
      // Broken glacial shell. The deeper fissures absorb more red light.
      vec3 ice=grain(p*.47+.06*a.g);
      float fault=abs(ice.r+.18*(b.g-.47)+.094*(c.r-.5)-.49);
      float cracks=exp(-fault*61.)+.32*exp(-abs(b.r-.47)*87.);
      base=mix(tone*.48,vec3(.906,.983,1.),smoothstep(.16,.71,h+.17*abs(lat)));
      base*=vec3(1.)-vec3(.82,.59,.39)*cracks;
      base+=.085*sin((lat+.48*ice.g)*26.);
    }else if(kind==6.){
      // Incandescent lava is visible on the unlit hemisphere as well.
      float fold=abs(.69*a.r+.2*b.r+.11*c.g-.477);
      float fissure=exp(-fold*93.)*smoothstep(.22,.74,b.g+.15*c.r);
      float core=pow(fissure,2.4);
      base=vec3(.18,.127,.106)*(.48+1.48*h-.47*c.b);
      emission=tone*tone*(1.9*fissure+.27*exp(-fold*21.))+vec3(1.,.77,.25)*core;
    }else if(kind==7.){
      // A vortex twists otherwise zonal clouds on the outer ice giants.
      vec2 uv=vec2(longi,lat)-vec2(.31,-.23);
      float eddy=exp(-dot(uv,uv)*24.);
      float phi=3.92*eddy;
      float zonal=lat+uv.x*sin(phi)+uv.y*(cos(phi)-1.)+.043*(a.g-.51)+.018*(b.g-.48);
      float storm=textureLod(fields,vec2(.23+longi*.067,zonal*.36),.0).r;
      base=mix(tone*tone*.71,tone*1.31,sat(.22+.39*abs(lat)+.75*(storm-.31)+.071*sin(zonal*65.)));
      base+=vec3(.35,.47,.52)*smoothstep(.7,.95,storm+.4*eddy);
    }else{
      base=tone*(.13+.92*h+.31*(b.r-.48)-.57*c.b+.3*c.g);
      base*=.68+.46*smoothstep(.22,.62,a.g);
    }
    float lambert=pow(sat((d+.074)/1.074),.74);
    float rim=pow(1.-depth,3.);
    vec3 air=kind==1.?vec3(.25,.55,1.):tone*(kind==3.?.19:.68);
    vec3 fill=vec3(.101,.143,.209)*(.46+.54*dot(n,normalize(vec3(.46,-.77,.32))));
    rgb=(base*(.086+fill+lambert*1.13)+air*(rim*(.28+sat(d+.21)*1.16)+lambert*.054)+emission)*hit;
    if(kind==2.){
      float dist=-dot(n,axis)/dot(l,axis);
      float shadow=length(n+l*dist);
      if(dist>0.&&shadow>1.31&&shadow<2.1)rgb*=.49;
    }
   }
   rgb+=tone*(1.-hit)*.5*sat(d+.34)*exp(-abs(r-1.)*44.);
   if(kind==2.){
     float t=dot(C,axis)/dot(rd,axis);
     vec3 pos=rd*t-C;
     float rad=length(pos);
     if(t>0.&&rad>1.24&&rad<2.14&&(r>1.||t<z-depth)){
       nearest=t;
       float dust=textureLod(fields,vec2(.18+family*.6,rad*2.82),0.).g;
       float a=smoothstep(1.24,1.42,rad)*(1.-smoothstep(2.07,2.14,rad))*(.81-.72*exp(-sq((rad-1.72-.16*family)*51.))-.36*exp(-sq((rad-1.59)*71.)));
       float lit=dot(pos,l)<0.?smoothstep(.87,1.1,length(cross(pos,l))):1.;
       vec3 ring=mix(tone,vec3(1.),.43)*(.52+.3*dust+.12*sin((75.+56.*family)*rad)+.045*sin(217.*rad))*(.12+.88*lit);
       rgb=mix(rgb,ring,a);cover=mix(cover,1.,a);
     }
   }
 }
 float viewZ=max(.00001,-dot(rd,B)*nearest*bodyRadius);
 gl_FragDepth=viewZ/(1.+viewZ);
 image=vec4(rgb*alpha,cover*alpha);
}
