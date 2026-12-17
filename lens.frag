#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D fields,orbitLUT,bendLUT;
uniform vec3 n,R,D,B;
uniform float multiple,spirals;
uniform vec4 systems[26], palettes[7];
// Colour only emitted light. The lens, shadow and other disks retain
// their own transmittance and the sky remains in its original spectrum.
vec3 emission(vec3 rgb,float preset){
 if(preset<.5||max(rgb.r,max(rgb.g,rgb.b))<.0011)return rgb;
 float lum=dot(rgb,vec3(.30,.59,.11));
 vec3 tone=preset<1.5?vec3(.24,.69,1.52):preset<2.5?vec3(1.54,.20,.085):vec3(.95,.97,1.08);
 vec3 core=preset<1.5?vec3(.60,.90,1.26):preset<2.5?vec3(1.40,.61,.34):vec3(1.04,1.01,1.);
 return lum*mix(tone,core,smoothstep(.35,2.7,lum));
}
uniform vec2 size,center;
uniform float time,radius,focal;
out vec4 image;
const float PI=3.14159265359, TAU=6.28318530718, bc=5.196152423;
float sq(float x){return x*x;}
precision highp sampler3D;
uniform sampler3D cloud;
uniform sampler2D milkyWay, gasCache;
uniform float quick,brightSky,showAttractor;
uniform sampler2D streamMap;
uniform vec3 deepAxis,deepX,deepY;
uniform vec3 deepEye;
uniform vec4 mapOffset;
// Integrate translucent dust along the view ray in the same 3-D space
// as the projected streams. Only rays in the object's cone reach the loop.
vec3 attractor(vec3 dir){
 float f=dot(dir,deepAxis);
 if(showAttractor<.5||f<.89)return vec3(0.);
 // Enlarge projected streams and their dust together in angular space.
 vec2 r=vec2(dot(dir,deepX),dot(dir,deepY))/(1.20*f);
 vec2 sampleRay=mapOffset.w>0.?(mapOffset.xy+r*mapOffset.z)/mapOffset.w:r;
 vec2 uv=sampleRay/vec2(.65,.42)+.5;
 if(any(greaterThan(abs(uv-.5),vec2(.5))))return vec3(0.);
 float l=clamp(log2(832./(.78*focal))-.72,0.,4.);
 vec3 strands=textureLod(streamMap,uv,l).rgb;
 vec3 mist=textureLod(streamMap,uv,3.7).rgb;
 float gasLight=0.,trans=1.;
 float pulse=TAU*fract(time/(192.*5.5));
 vec3 offset=.026*vec3(sin(pulse),cos(pulse),sin(2.*pulse));
 for(int i=0;i<10;i++){
   float z=(float(i)-4.5)*.047;
   vec3 p=vec3(deepEye.xy+r*(1.+z-deepEye.z),z);
   p.y-=.052+.155*p.x;
   float ridge=exp(-dot(p*p,vec3(89.,1740.,73.)));
   float bulb=exp(-dot(p*p,vec3(900.,620.,109.)));
   float fog=textureLod(cloud,p*2.7+offset+.44,0.).g;
   float density=(ridge+.53*bulb)*fog*fog;
   gasLight+=trans*density*(.63+.37*sin(32.*z+pulse));
   trans*=1.-min(.3,density*.15);
 }
 vec2 fade=1.-smoothstep(vec2(.41),vec2(.5),abs(uv-.5));
 return fade.x*fade.y*(.46*strands*strands+.08*strands+.13*mist+
        vec3(1.,.62,.21)*(.059*gasLight));
}

vec4 field(vec3 p){return textureLod(cloud,p,0.);}
// Blend three periodic planes by projected area. This has no pole,
// longitude cut or hard edge between faces, even looking straight up.
vec3 starsOnSphere(vec3 v){
 vec3 w=v*v;
 w=w*w*w; w/=dot(w,vec3(1.));
 vec3 p=v*.64;
 return w.x*textureLod(milkyWay,p.yz+.215,.05).rgb+
        w.y*textureLod(milkyWay,p.zx+.462,.05).rgb+
        w.z*textureLod(milkyWay,p.xy+.082,.05).rgb;
}
vec3 universe(vec3 v,vec3 initial){
 // Integrate emission and absorption through a turbulent layer. Use exact
 // distances to concentric shells so the gas is world-locked during flight.
 vec3 eye=n*radius*(.184/bc);
 // Keep the correct impact offset when following the outgoing asymptote.
 vec3 orbitAxis=cross(initial,n);
 vec3 offset=cross(orbitAxis,v)*length(eye);
 float perp2=dot(offset,offset);
 vec3 light=vec3(0.);
 float through=1.;
 vec3 back=v;
 for(int i=0;i<7;i++){
   if(quick>0.&&i>=3)break;
   float index=quick>0.?1.+float(i)*2.:float(i);
   float z=10.+index*1.48;
   vec3 p=(offset+v*sqrt(max(.001,z*z-perp2)))/z;
   vec3 pos=p*vec3(1.,1.24,1.)+vec3(.025,.013,-.012)*index;
   vec4 warp=field(pos*.73+.143);
   vec3 f=pos+(warp.xyz-.5)*.117;
   vec4 fine=field(f*2.23);
   vec4 grit=field(f*6.8+fine.xyz*.082);
   vec3 q=p+(warp.xyz-.5)*.073+(fine.xyz-.5)*.038+(grit.xyz-.5)*.012;
   float lat=dot(q,vec3(.426,.842,.33))+.056*sin(q.x*9.+q.z*3.)+.115+.045*sin(q.z*7.+q.y*11.);
   float region=exp(-sq(lat*5.3))+.29*exp(-sq((lat-.22)*8.));
   float blue=exp(-sq((lat-.045)*9.));
   float h=dot(vec3(warp.z,fine.z,grit.w)-.5,vec3(.56,.39,.24));
   float mass=clamp(.34+h*1.6,0.,1.);
   float cloudLight=(.029+mass*mass)*(.125+region);
   float dark=smoothstep(.57,.84,.59*warp.w+.33*fine.y+.19*grit.y);
   float flame=exp(-abs(lat-.088-.18*h)*42.);
   vec3 cold=mix(vec3(.114,.162,.42),vec3(.44,.69,1.),smoothstep(.18,.83,fine.r));
   vec3 warm=mix(vec3(.48,.108,.073),vec3(.93,.51,.19),warp.y);
   vec3 hue=mix(warm,cold,smoothstep(.15,.83,blue+.68*(warp.g-.5)));
   vec3 e=hue*cloudLight+vec3(.47,.165,.053)*flame*mass;
   light+=(quick>0.?2.333:1.)*through*(.134*e+.002*vec3(1.,.72,.94))*(1.-dark*.81);
   through*=1.-(quick>0.?.86:.56)*dark;
   if(index==3.)back=p;
 }
 // Finer folds in the ionisation front, lit by nearby knots of hot stars.
 // The fine layers are sampled in continuous 3D coordinates too.
 vec3 a=field(back*1.52+.16).rgb;
 vec3 q=back+(a-.5)*.084;
 vec3 b=field(q*4.85+.22).rgb;
 vec3 d=field(q*11.4+(b-.5)*.207).rgb;
 float wisps=dot(a-.5,vec3(.53,.32,-.12))+.38*(b.g-.5)+.19*(d.r-.5);
 float lane=dot(back,vec3(.426,.842,.33))+.056*sin(back.x*9.+back.z*3.)+.115+.045*sin(back.z*7.+back.y*11.);
 float river=exp(-sq((lane+.15*wisps)*4.4));
 vec3 region=back-normalize(vec3(.319,-.151,-1.));
 region.x+=.66*region.y;
 float knot=length(region+(.19*a+.074*b-.132))+.094*wisps;
 float nursery=exp(-sq(knot*5.8));
 light+=vec3(.116,.195,.303)*nursery*(.20+.82*b.g);
 light+=vec3(.124,.068,.035)*exp(-sq((knot-.127)*21.))*(.21+d.g);
 float fog=smoothstep(-.26,.36,wisps);
 float dust=exp(-24.*abs(wisps+.08*(d.b-.5)))*smoothstep(.24,.74,a.g);
 light*=(.19+1.17*fog+.22*d.g)*(1.-.7*dust);
 // Lower exposure and chroma of the brightest gas while preserving its depth.
 light=mix(light,vec3(dot(light,vec3(.22,.7,.08))),.30);
 light=.485*light/(1.+.88*light);
 // A closer veil of cold dust scatters light around the systems. It
 // follows the observer's true ray before the distant gravitational bend.
 vec3 veil=vec3(0.);
 float extinction=1.;
 for(int i=0;i<5;i++){
   float t=(float(i)+.5)*.82;
   vec3 s=eye+t*initial;
   vec3 u=s*vec3(.229,.349,.251);
   vec4 vapor=field(u+.367);
   vec4 fold=field(u*2.7+.13*vapor.yzw);
   float depth=dot(s,vec3(-.25,.84,.16))+.62*(vapor.x-.5)+.29*(fold.y-.5);
   float sheet=exp(-sq(depth*1.75))+.54*exp(-sq((depth-.67)*3.9));
   float density=(.4+1.23*fold.w)*sheet*smoothstep(.22,.78,.62*vapor.z+.38*fold.z)*exp(-dot(s,s)*.25);
   float tau=1.-exp(-density*.61);
   vec3 scatter=mix(vec3(.061,.108,.179),vec3(.179,.14,.101),smoothstep(.19,.89,vapor.a));
   veil+=extinction*tau*scatter;
   extinction*=1.-tau;
 }
 vec3 stars=starsOnSphere(v)*(.24+.73*river)*(.51+.47*through)*(.71+fog*.51);
 if(brightSky>.5){
   // A second sky-fixed population follows the lensed ray and the same
   // dust lanes. Never apply the extra exposure to the foreground.
   vec3 grains=starsOnSphere(vec3(v.z,-v.x,v.y));
   stars=stars*vec3(2.35,2.52,2.85)+grains*(.54+1.27*river)*(.3+.7*through);
   light*=vec3(1.61,1.79,2.12)+river*vec3(.62,.67,.91);
   veil*=1.24;
 }
 vec3 total=(light+stars)*(.32+.68*extinction)+veil;
 total*=.3+.7*smoothstep(.045,.375,length(initial+n));
 return vec3(.002,.003,.006)+total;
}
vec4 gas(vec3 v,float r,float mu,float pass){
 float logR=log(r/4.55);
 float a=atan(v.x,v.z)/TAU;
 float w=.94/(pow(r,1.5)+.52);
 float phase=fract(time/92.), phase2=fract(phase+.5);
 vec2 p=vec2(a*3.+.16*logR,logR*.72);
 vec3 b=textureLod(fields,p+vec2(-w*43.93*(phase-.5),0.),0.).rgb;
 vec3 c=textureLod(fields,p+vec2(-w*43.93*(phase2-.5),0.),0.).rgb;
 vec3 f=mix(b,c,smoothstep(.22,.49,abs(phase-.5)));
 vec3 e=textureLod(fields,vec2(a*5.-w*time*.45,logR*1.76+.05*f.g),.3).rgb;
 float ribbon=textureLod(fields,vec2(a+.007*time,logR*6.+.15*f.r),0.).g;
 float streams=exp((f.r*.97+f.g*.56+e.g*.58-.52*f.b-.36*e.b+.4*ribbon-.84)*1.96);
 float inner=smoothstep(4.5,6.45,r);
 float fade=1.-smoothstep(16.,28.,r);
 float heat=inner*fade*pow(6.6/r,2.52)*exp(-r*.036);
 float speed=inversesqrt(max(r-2.,1.));
 float boost=sqrt(max(.0,1.-2./r))*sqrt(1.-speed*speed)/(1.-speed*mu);
 float l=.85*heat*streams*(.55+1.6*pow(boost,2.15))*pass;
 vec3 rgb=vec3(1.,.626,.338)*l+vec3(1.,.97,.856)*l*l*1.08;
 return vec4(rgb,min(.99,inner*fade*sqrt(heat*streams)*1.45));
}
// Original 2.0 Schwarzschild transfer function, evaluated separately for
// each emitter. The fourth component carries remaining transmittance.
vec4 traceDisk(vec3 dir,vec3 axis,float distanceM,float rot){
 mat2 spin=mat2(cos(rot),sin(rot),-sin(rot),cos(rot));
 axis.xy=spin*axis.xy;
 dir.xy=spin*dir.xy;
 #define n axis
 #define radius distanceM
 float ca=dot(-dir,n);
 vec3 v=dir+n*ca;
 float sa=max(length(v),1e-7);
 vec3 e=v/sa;
 float b=max(.00001,radius*sa*inversesqrt(1.-2./radius));
 float db=b-bc;
 float tx=.5+.5*sign(db)*sqrt(abs(db)/max(b,bc));
 // Use a single continuous angle at tangency. At ca=0 the observer
 // sits exactly at closest approach, halfway along the scattering arc.
 float scatterAngle=PI+textureLod(bendLUT,vec2(tx,.5),0.).r;
 float obs=acos(clamp(abs(ca),0.,1.));
 float weak=2.*sa/(radius*(1.+abs(ca)));
 float a0=obs+weak;
 float tangent=.5*scatterAngle-asin(clamp(abs(ca),0.,1.))*sqrt(1.-2./radius)/(1.-3./radius);
 a0=mix(tangent,a0,smoothstep(.025,.25,abs(ca)));
 float turn=scatterAngle-a0;
 bool captured=ca>0.&&b<bc;
 float angle=ca>0.?turn:a0;
 vec3 outDir=normalize(cos(angle)*n+sin(angle)*e);
#ifdef CLOUD_PASS
 vec3 base=captured?vec3(.001):universe(outDir,dir);
 return vec4(sqrt(clamp(base*.5,0.,1.)),1.);
#else
 vec3 light=vec3(0.);
 float trans=1.;
 float angular=dot(e,vec3(n.z,0.,-n.x));
 if((ca>0.&&b<30.)||radius<30.){
  float phi=atan(-n.y,e.y);
  if(phi<0.)phi+=PI;
  for(int k=0;k<3;k++){
   float theta=phi+float(k)*PI;
   if(!captured&&theta>(ca<0.?a0:turn))break;
   float t=(ca<0.?a0-theta:a0+theta);
   float y=textureLod(orbitLUT,vec2(tx,(t*575./(3.*PI)+.5)/576.),0.).r;
   float r=b/max(y,.00001);
   if(r<2.)break;
   if(r<4.5||r>28.)continue;
   vec3 pos=cos(theta)*n+sin(theta)*e;
   vec4 hit=gas(pos,r,clamp(-angular*b/r,-1.,1.),k==0?1.:.65);
   light+=hit.rgb*trans;
   trans*=1.-hit.a;
  }
 }
 if(ca>0.){
   float px=max(.022,radius/focal*.68),gap=abs(db);
   float bright=(1.-.52*angular)*smoothstep(0.,.17,ca);
   vec3 ring=vec3(2.4,1.82,.94)*exp(-sq(gap/px))*min(1.7,.078/px);
   ring+=vec3(.72,.42,.18)*(.95*exp(-gap*9.)+.36*exp(-gap*2.7));
   float r=b/bc;
   float h=abs(dot(dir,vec3(0.,1.,0.)))*radius/bc;
   float halo=(.28*exp(-gap*.54)+.075*exp(-gap*.23))*smoothstep(.38,1.04,r);
   light+=(ring+vec3(1.,.72,.44)*halo)*bright;
 }
 return vec4(light+(captured?vec3(.001)*trans:vec3(0.)),captured?0.:trans);
#endif
}
#undef n
#undef radius
// Extra viewing mode only. A tilted dust layer with two trailing arms.
vec4 spiral(vec3 ray,vec3 o,float phase){
 vec3 normal=normalize(vec3(.18+.45*sin(phase*6.),1.,.51+.65*abs(sin(phase*4.))));
 vec3 x=normalize(cross(normal,vec3(0,0,1))), y=cross(normal,x);
 float cosI=dot(ray,normal);
 float d=-dot(o,ray);
 if(d<0.)return vec4(0.,0.,0.,1.);
 vec3 p=o+d*ray;
 float dist=length(p);
 if(dist>1.8)return vec4(0.,0.,0.,1.);
 vec3 v=p-ray*dot(p,normal)*cosI/(cosI*cosI+.018);
 vec2 uv=vec2(dot(v,x),dot(v,y));
 float r=length(uv);
 float a=atan(uv.y,uv.x)+3.62*log(.105+r)-time*.005+phase*6.;
 vec3 f=textureLod(fields,uv*.62+phase,.4).rgb;
 float h=textureLod(fields,uv*2.7+.1*f.xy,0.).g;
 float arm=.5+.5*cos(2.*a+2.55*(f.x-.5)+.73*(h-.5));
 float dust=smoothstep(.35,.68,.72*f.r+.28*h)*pow(arm,2.);
 float density=exp(-r*r*1.6-sq(dot(v,normal)*9.))*(1.-smoothstep(1.1,1.56,r));
 vec3 young=vec3(.23,.48,1.)*pow(arm,3.)*pow(max(.01,f.g+.49*h),3.)*1.22;
 vec3 stars=(young+vec3(.066,.093,.173)*(.4+f.r))*density*(.6+h);
 vec3 core=vec3(1.,.62,.3)*(2.2*exp(-dist*11.)+.24*exp(-dist*4.6))+vec3(2.6,2.4,2.2)*exp(-dist*28.);
 return vec4((core+stars)*(1.-vec3(.6,.81,.95)*dust),exp(-.58*density));
}
// A compact thin-lens approximation for the distant sky. Project each
// deflector onto the SAME tangent plane, then add the offsets before
// normalizing. This avoids a switch of lens at a pair's bisector.
// Coordinates are in units of M. The soft core bounds the deflection
// near alignment; a C1 taper confines it to six apparent shadow radii.
vec3 skyRay(vec3 dir){
 if(spirals>.5)return dir;
 vec3 bend=vec3(0.);
 for(int i=0;i<26;i++){
   if(float(i)>multiple)break;
   vec3 o=systems[i].xyz;
   float forward=-dot(o,dir);
   if(forward<=0.)continue;
   vec3 impact=o+dir*forward;
   float u2=dot(impact,impact)/(bc*bc);
   if(u2>=36.)continue;
   float weight=(1.-smoothstep(6.25,36.,u2))*smoothstep(0.,6.,forward);
   bend-=impact*(5.2*weight/((1.6+u2)*max(length(o),6.6)));
 }
 return normalize(dir+bend);
}
void main(){
 vec2 uv=(vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)-center)/focal;
 vec3 dir=normalize(R*uv.x+D*uv.y-B);
 #ifdef CLOUD_PASS
 if(multiple>.5||spirals>.5){
   image=vec4(sqrt(clamp(universe(skyRay(dir),dir)*.5,0.,1.)),1.);
   return;
 }
 // Keep the full Schwarzschild sky transfer in the single-hole view.
 image=traceDisk(dir,n,radius,0.);
 #else
 vec3 cached=textureLod(gasCache,gl_FragCoord.xy/size,0.).rgb;
 vec3 base=2.*cached*cached;
 if(showAttractor>.5)base+=attractor(skyRay(dir));
 vec3 light=vec3(0.); float trans=1.;
 if(multiple<.5&&spirals<.5){
   vec4 layer=traceDisk(dir,n,radius,0.);
   light=emission(layer.rgb,palettes[0].x);trans=layer.a;
 }else{
   // Near-to-far composition, without cutting the sky into nearest-lens cells.
   for(int i=0;i<26;i++){
     if(float(i)>multiple||trans<.0001)break;
     vec4 emitter=systems[i];
     vec3 o=emitter.xyz;
     float rad=max(length(o),6.6);
     vec4 layer;
     if(spirals>.5)layer=spiral(dir,o*(.184/bc),emitter.w);
     else{
       if(rad>42.&&(dot(o,dir)>0.||length(cross(o,dir))>42.))continue;
       layer=traceDisk(dir,normalize(o),rad,emitter.w);
     }
     light+=trans*(spirals>.5?layer.rgb:emission(layer.rgb,palettes[i/4][i%4]));
     trans*=layer.a;
   }
 }
 image=vec4(sqrt(clamp((light+base*trans)/7.,0.,1.)),1.);
 #endif
}
