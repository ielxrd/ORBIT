const quad = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;
const lensShader = `/*shader*/`,
  bodyShader = `/*surface*/`;
const combine = `#version 300 es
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
}`;
const dataVertex = `#version 300 es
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
}`;
const sparkle = `#version 300 es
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
}`;
const edges = `#version 300 es
precision highp float;
in vec4 tint;
out vec4 color;
void main(){color=vec4(tint.rgb*tint.a,0.);}`;

const flowVertex=`/*attractor_vs*/`, flowFragment=`/*attractor_fs*/`;
function makeRenderer() {
  const gl = surface.getContext('webgl2', {
    alpha: false,
    antialias: false,
    powerPreference: 'high-performance',
    depth: true,
  });
  if (!gl) throw Error(tr("Для объёмной карты нужен WebGL 2. Проверьте аппаратное ускорение браузера."));
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const cpu = debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  const linear = gl.getExtension('OES_texture_float_linear');
  function program(v, f) {
    const prog = gl.createProgram();
    for (let [type, src] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(prog, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
    const map = new Map();
    gl.useProgram(prog);
    for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
      const k = gl.getActiveUniform(prog, i).name,
        loc = gl.getUniformLocation(prog, k);
      const tex = ['fields', 'orbitLUT', 'bendLUT', 'scene', 'cloud', 'milkyWay', 'gasCache','streamMap'].indexOf(k);
      if (tex !== -1) gl.uniform1i(loc, tex);
      else map.set(k, loc);
    }
    return (obj) => {
      gl.useProgram(prog);
      for (const [k, v] of Object.entries(obj)) {
        const loc = map.get(k);
        if (!loc) continue;
        if (typeof v === 'number') gl.uniform1f(loc, v);
        else if (k==='systems[0]' || k==='shadows[0]' || k==='palettes[0]' || k==='mapOffset') gl.uniform4fv(loc, v);
        else if (v.length === 2) gl.uniform2fv(loc, v);
        else gl.uniform3fv(loc, v);
      }
    };
  }
  const nebulaPass = program(
      quad,
      lensShader.replace('#version 300 es', '#version 300 es\n#define CLOUD_PASS')
    ),
    lens = program(quad, lensShader),
    film = program(
      quad,
      cpu
        ? combine.replace(
            /vec3 glow=.*;/,
            'vec3 glow=.24*linearLight(p,2.)+.31*linearLight(p,4.)+.18*linearLight(p,6.);'
          )
        : combine
    ),
    body = program(quad, bodyShader);
  const dotShader = program(dataVertex, sparkle),
    lineShader = program(dataVertex, edges);
  const tex = gl.TEXTURE_2D;
  function texture(i, w, h, data, float = false) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(tex, t);
    gl.texImage2D(
      tex,
      0,
      float ? (linear ? gl.R32F : gl.R16F) : gl.RGBA8,
      w,
      h,
      0,
      float ? gl.RED : gl.RGBA,
      float ? gl.FLOAT : gl.UNSIGNED_BYTE,
      data
    );
    for (let mode of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(tex, mode, i === 0 || i === 5 ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(tex, gl.TEXTURE_MIN_FILTER, float ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    if (!float) gl.generateMipmap(tex);
    return t;
  }
  const filament=program(flowVertex,flowFragment);
  const threads=texture(7,832,464,null),skyStreams=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,skyStreams);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tex,threads,0);
  let streamTick=-1,streamEye=[0,0,0];
  const maps = geodesics();
  texture(0, 512, 512, turbulence());
  texture(1, BW, BH, maps.radial, true);
  texture(2, BW, 1, maps.bend, true);
  const nebula = gl.createTexture(),
    cube = gl.TEXTURE_3D;
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(cube, nebula);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
    gl.texParameteri(cube, axis, gl.REPEAT);
  gl.texImage3D(cube, 0, gl.RGBA8, 64, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, interstellar(64));
  gl.texParameteri(cube, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  texture(5, 2048, 2048, stellarGrains(2048));
  const skyTexture = texture(6, 1, 1, null),
    skyBuffer = gl.createFramebuffer();
  gl.texParameteri(tex, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, skyBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, skyTexture, 0);
  let skyKey = '';
  const target = texture(3, 1, 1, null),
    fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, target, 0);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (let i = 0; i < 2; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 36, i * 16);
  }
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 36, 32);
  gl.bindVertexArray(null);
  gl.disable(gl.DITHER);
  let w = 0,
    h = 0,
    quality = 1,
    avg = 0.017,
    batch = 0;
  const triangle = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  function draw(cam, moving, dt) {
    const scale = (cpu ? min(dpr, sqrt((moving ? 380000 : 1500000) / (W * H))) : dpr) * settings.resolution;
    const width = Math.round(W * scale),
      height = Math.round(H * scale);
    if (surface.width !== width || surface.height !== height) {
      surface.width = width;
      surface.height = height;
    }
    if (!cpu && playing && dt > 0) {
      avg = avg * 0.93 + dt * 0.07;
      if (++batch >= 48) {
        quality = clamp(quality * (avg > 1.86/settings.fps ? 0.86 : avg < 1.08/settings.fps ? 1.09 : 1), 0.59, 1);
        batch = 0;
      }
    }
    const ratio = cpu ? min(1, sqrt((moving ? 77000 : 575000) / (width * height))) : quality;
    const tw = Math.round(width * ratio),
      th = Math.round(height * ratio);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    if (w !== tw || h !== th) {
      w = tw;
      h = th;
      gl.texImage2D(tex, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    const norm = unit([-0.148, 1, -0.058]),
      side = unit([1, 0.148, 0]),
      up = cross(side, norm);
    const local = (v) => [dot(v, side), dot(v, norm), dot(v, up)];
    const n = local(unit(cam.eye));
    if (abs(n[1]) < 0.0002) n[1] = 0.0002;
    gl.viewport(0, 0, w, h);
    const lensView = {
      size: [w, h],
      center: [(cx * w) / W, (cy * h) / H],
      focal: (cam.focal * h) / H,
      n,
      R: local(cam.right),
      D: local(cam.down),
      B: local(cam.back),
      radius: max(6.6, (length3(cam.eye) * BC) / 0.184),
      time: clock * 5.5,
      brightSky: +settings.brightSky,
      showAttractor: +settings.attractor,
    };
    const systems = [], shadows = [];
    const frames = atlas.frames.length ? atlas.frames : [{...locate(root),node:root}];
    const sorted = frames.map((f,i)=>{
      const v = sub(f.at, cam.origin);
      return {f,v,i,d:length3(v)};
    }).sort((a,b)=>a.d-b.d);
    for(const {f,v,i,d} of sorted) {
      const o=mul(local(v),-BC/(.184*f.scale));
      const radius=.184*f.scale*sqrt(max(0,1-2/max(6.6,length3(o))));
      shadows.push(dot(v,cam.right),dot(v,cam.down),-dot(v,cam.back),radius);
      systems.push(...o,i===0?0:.48+.37*(i-1));
      if(f.node===root && atlas.active){
        lensView.n=unit(o);
        lensView.radius=max(6.6,length3(o));
      }
    }
    lensView.multiple=sorted.length-1;
    lensView.spirals=+settings.spiral;
    lensView['systems[0]']=systems;
    const palette=new Float32Array(28);
    sorted.forEach(({f},j)=>palette[j]=diskColor(f.node));
    lensView['palettes[0]']=palette;
    // This pass depends on observer and lens geometry only. Disk rotation,
    // UI hovering and stellar motion do not invalidate the integrated nebula.
    const nextKey = [
      w,
      h,
      cx,
      cy,
      cam.focal,
      ...cam.eye,
      ...cam.back,
      ...cam.right,
      moving,
      atlas.active,
      sorted.length,settings.spiral,settings.brightSky,
      ...systems,
    ].join(',');
    if (skyKey !== nextKey) {
      skyKey = nextKey;
      gl.bindFramebuffer(gl.FRAMEBUFFER, skyBuffer);
      gl.activeTexture(gl.TEXTURE6);
      if (draw.skyWidth !== w || draw.skyHeight !== h) {
        draw.skyWidth = w;
        draw.skyHeight = h;
        gl.texImage2D(tex, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.activeTexture(gl.TEXTURE3);
      nebulaPass({ ...lensView, quick: cpu && moving ? 1 : 0 });
      triangle();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    }
    const axis=unit([-.363,-.209,-1]),east=unit(cross(axis,[0,1,0])),north=cross(axis,east);
    lensView.deepAxis=local(axis);
    lensView.deepX=local(east);
    lensView.deepY=local(north);
    const tick=Math.floor(clock*15);
    const delta=sub(cam.eye,[0,0,unitDistance]);
    const v=mul(delta,1/(47+15*length3(delta)));
    const deepEye=lensView.deepEye=[dot(v,east),dot(v,north),dot(v,axis)];
    // Software rasterizers spend most of a flight re-projecting 147k
    // particles. Between keyframes, compensate the mean depth in the lens.
    const softFlight=cpu&&moving;
    const stale=softFlight ? abs(tick-streamTick)>=9||length3(sub(deepEye,streamEye))>.011 :
        tick!==streamTick || deepEye.some((x,i)=>x!==streamEye[i]);
    if(settings.attractor && (streamTick<0 || (stale && dot(axis,cam.back)<.3))){
      streamTick=tick;streamEye=deepEye;
      gl.bindFramebuffer(gl.FRAMEBUFFER,skyStreams);
      gl.viewport(0,0,832,464);
      gl.clearColor(0,0,0,0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
      filament({time:tick/15,deepEye,raster:[832,464]});
      gl.drawArrays(gl.POINTS,0,384*384);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE7);
      gl.generateMipmap(tex);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
      gl.viewport(0,0,w,h);
    }
    lensView.mapOffset=[deepEye[0]-streamEye[0],deepEye[1]-streamEye[1],1.-deepEye[2],1.-streamEye[2]];
    lens(lensView);
    triangle();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.generateMipmap(tex);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    film({ size: [width, height], principal:[cx*scale,cy*scale], focus:cam.focal*scale,
      lensCount: settings.spiral?0:sorted.length,'shadows[0]':shadows });
    triangle();
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    const info = { viewport: [W, H], scale, raster:[width,height] };
    function plot(pipe, type, storage, count) {
      pipe(info);
      gl.bufferData(gl.ARRAY_BUFFER, storage.subarray(0, count), gl.STREAM_DRAW);
      gl.drawArrays(type, 0, count / 9);
    }
    plot(lineShader, gl.LINES, lineData, nLines);
    plot(dotShader, gl.POINTS, pointData, nPoints);
    gl.bindVertexArray(null);
    gl.enable(gl.SCISSOR_TEST);
    body({
      size: [width, height],
      center: [cx * scale, cy * scale],
      focal: cam.focal * scale,
      R: cam.right,
      D: cam.down,
      B: cam.back,
      time: clock,
    });
    for (const p of solids.sort((a, b) => b.depth - a.depth)) {
      let ext =
        p.r *
        (p.kind === 0 ? 5.12 : p.kind === 2 ? 2.23 : 1.13) *
        (1 + hypot(p.px - cx, p.py - cy) / cam.focal);
      if (p.r > 0.18 * cam.focal) ext = max(W, H) * 2;
      const left = max(0, Math.floor((p.px - ext) * scale)),
        bottom = max(0, Math.floor((H - p.py - ext) * scale));
      const x = min(width, Math.ceil((p.px + ext) * scale)),
        y = min(height, Math.ceil((H - p.py + ext) * scale));
      if (x <= left || y <= bottom) continue;
      gl.scissor(left, bottom, x - left, y - bottom);
      body({ bodyRadius: p.worldRadius, C: p.C, kind: p.kind, tone: p.tone, seed: p.seed, alpha: p.alpha, light: p.light });
      triangle();
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
  }
  draw.gl = gl;
  draw.cpu = cpu;
  return draw;
}
