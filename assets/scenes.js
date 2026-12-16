// The app's built-in wallpapers are small shaders. These are copied unchanged from src/core/wallpapers.ts (SCENES and
// SCENE_COLORS), so the website shows the very scenes the app draws, with no picture files and no licence questions.
// When a scene changes in the app, copy it here again.

const HEAD = `precision highp float; uniform vec2 r; uniform float t;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float f(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v;}
float star(vec2 p,float k){vec2 i=floor(p*k),q=fract(p*k)-.5;float a=h(i);vec2 o=vec2(h(i+3.1),h(i+7.7))*.6-.3;return step(.93,a)*smoothstep(.12,0.,length(q-o))*(.6+.4*sin(t*(1.+a*2.)+a*90.));}
`;
const wrap = (body) => `${HEAD}void main(){vec2 u=gl_FragCoord.xy/r,p=vec2(u.x*r.x/r.y,u.y);vec3 c;${body}gl_FragColor=vec4(c+(h(gl_FragCoord.xy*.37+1.)-.5)/200.,1.);}`;

export const SCENES = {
  aurora: wrap(`c=mix(vec3(.02,.07,.14),vec3(.01,.02,.07),u.y);c+=star(p,42.)*.8*u.y;
    for(int i=0;i<3;i++){float k=float(i);float y=.5+.12*k+.16*(f(vec2(p.x*1.3+k*4.,t*.04+k))-.5)*2.;float d=u.y-y;float g=smoothstep(-.02,.03,d)*exp(-max(d,0.)*5.5);
    g*=.45+.75*f(vec2(p.x*7.+k*9.,t*.12));c+=g*mix(vec3(.1,.85,.55),vec3(.45,.25,.9),clamp(d*3.+k*.2,0.,1.))*.6;}
    float m=.12+.12*f(vec2(p.x*2.4,3.));c=mix(vec3(.01,.02,.04),c,smoothstep(m-.003,m+.003,u.y));`),
  silk: wrap(`vec2 q=p*1.1;float a=f(q+t*.03),b=f(q*1.2+a*2.2-t*.02);float w=f(q+vec2(b*2.6,a*1.8));
    c=mix(vec3(.07,.06,.25),vec3(.22,.3,.95),smoothstep(.2,.75,w));c=mix(c,vec3(.8,.3,.85),smoothstep(.4,.85,b)*.8);c=mix(c,vec3(.1,.8,.85),smoothstep(.5,.85,a)*.55);c*=.65+.6*w;`),
  dunes: wrap(`c=mix(vec3(.98,.62,.38),vec3(.28,.24,.5),smoothstep(.3,1.,u.y));vec2 s=p-vec2(.68*r.x/r.y,.6);c+=vec3(1.,.8,.5)*(smoothstep(.084,.08,length(s))*.5+.28*exp(-length(s)*5.));
    for(int i=0;i<5;i++){float k=float(i);float y=.5-.1*k+.11*sin(p.x*(1.3+k*.35)+k*2.3+t*.025*(k+1.))+.04*n(vec2(p.x*2.+t*.03*(k+1.),k*7.));
    vec3 d=mix(vec3(.82,.42,.34),vec3(.13,.07,.17),k/4.);d+=.1*smoothstep(.16,0.,y-u.y);c=mix(c,d,smoothstep(.0015,-.0015,u.y-y));}`),
  space: wrap(`vec2 q=p*1.5+vec2(t*.008,0.);float a=f(q),b=f(q*1.7+a*2.+t*.01);c=vec3(.012,.012,.035);c+=vec3(.35,.12,.6)*pow(b,2.4)*1.5;c+=vec3(.08,.32,.6)*pow(a,2.8)*1.6;c+=vec3(.9,.4,.3)*pow(a*b,3.)*5.;
    c+=star(p+t*.002,26.)+star(p+9.+t*.001,55.)*.75+star(p+4.,95.)*.5;`),
  ocean: wrap(`c=mix(vec3(.03,.3,.42),vec3(.01,.05,.13),1.-u.y);float l=0.;for(int i=0;i<3;i++){float k=float(i);vec2 q=p*(3.+k*1.6);q+=vec2(f(q+t*.12),f(q+5.2-t*.1))*1.4;l+=pow(1.-abs(2.*n(q+k*8.)-1.),9.)*(.5-.12*k);}
    c+=vec3(.25,.75,.75)*l*smoothstep(.15,1.,u.y)*.55;float b=f(vec2((p.x+(1.-u.y)*.35)*4.,t*.1));c+=vec3(.2,.6,.65)*smoothstep(.45,.85,b)*u.y*.45;`),
  calm: wrap(`float a=f(p*.7+t*.02),b=f(p*.6-t*.015+7.);c=mix(vec3(.13,.17,.25),vec3(.27,.37,.52),smoothstep(.2,.8,a));c=mix(c,vec3(.47,.40,.56),smoothstep(.4,.85,b)*.6);c*=1.12-.45*length(u-.5);`),
  blackhole: wrap(`vec2 s=p-vec2(.5*r.x/r.y,.52);float d=length(s),R=.12;
    vec2 q=p+s/(d+.001)*.035*R/(d*d+.002);c=vec3(.003,.003,.007)+vec3(.05,.03,.08)*pow(f(q*1.4+t*.002),3.)*1.4;c+=(star(q,40.)*.8+star(q+5.,90.)*.45+star(q+9.,160.)*.3)*smoothstep(R*1.3,R*2.6,d);
    float sh=smoothstep(R*.985,R*1.015,d);c*=sh;
    float an=atan(s.y,s.x),top=smoothstep(-.9,1.,sin(an));float hr=(d-R*1.03)/(R*1.15);
    float hp=step(0.,hr)*smoothstep(0.,.05,hr)*exp(-max(hr,0.)/mix(.22,1.,top)*2.4);
    c+=vec3(1.,.78,.48)*hp*(.55+.45*f(vec2(hr*18.,atan(-s.x,s.y)*2.5-t*.45)))*(1.+.35*cos(an+3.14))*1.7+vec3(1.,.9,.7)*step(0.,hr)*exp(-hr*14.)*top*.8;
    vec2 e=vec2(s.x,s.y*8.);float dr=length(e),da=atan(e.x,-e.y);float x=(dr-R*1.45)/R;
    float pr=smoothstep(-.08,.2,x)*exp(-max(x,0.)*.5);float sp=t*.5/(x+1.3);
    float tx=(.5+.5*f(vec2(dr*24.,da*1.3-sp)))*(.75+.25*n(vec2(dr*110.,da*.6-sp*2.)));
    float fm=s.y<0.?1.:smoothstep(R*1.02,R*1.25,d);c+=vec3(1.,.83,.58)*pr*tx*(1.+.6*clamp(-s.x/(dr+.01),-1.,1.))*fm*1.5;
    c+=vec3(1.,.92,.8)*exp(-abs(d-R*1.015)*320.)*1.4;
    c+=vec3(1.,.6,.3)*(exp(-max(d-R,0.)/R*1.5)*.22*sh+exp(-abs(s.y)*18.)*exp(-abs(s.x)*1.6)*.14);c=1.-exp(-c*1.05);`),
  rain: wrap(`vec2 o=vec2(0.);float m=0.,hl=0.;
    vec2 g=p*vec2(20.,12.);vec2 id=floor(g),qq=fract(g)-.5;vec2 j=(vec2(h(id+1.7),h(id+4.1))-.5)*.5;vec2 dq=(qq-j)*vec2(1.,1.15);float rr=.07+.12*h(id+9.),dd=length(dq);
    float bd=smoothstep(rr,rr*.7,dd)*step(.45,h(id));o-=dq*bd*.35;m=max(m,bd);hl+=bd*smoothstep(rr*.6,0.,length(dq-vec2(-rr*.3,rr*.35)));
    for(int i=0;i<2;i++){float k=float(i),sx=7.+k*5.;float cx=floor(p.x*sx+k*3.),fx=fract(p.x*sx+k*3.)-.5;float on=step(.5,h(vec2(cx,k+9.)));
    float y=1.2-fract(t*.04*(.6+h(vec2(cx,k+1.))*.7)+h(vec2(cx,k+3.)))*1.5;float wob=sin(p.y*30.+cx)*.08;
    vec2 v=vec2((fx+wob)/sx,(p.y-y)*.75);float rd=.016-k*.004,bb=smoothstep(rd,rd*.6,length(v))*on;
    o-=v/rd*bb*.06;m=max(m,bb);hl+=bb*smoothstep(rd*.5,0.,length(v-vec2(-rd*.3,rd*.3)));
    float tr=smoothstep(.08,.0,abs(fx+wob))*step(y,p.y)*smoothstep(y+.3,y,p.y)*on;m=max(m,tr*.5);o.x-=(fx+wob)*tr*.01;}
    vec2 bp=p+o;c=mix(vec3(.12,.08,.15),vec3(.02,.03,.07),smoothstep(0.,1.,u.y));c+=vec3(.18,.1,.07)*pow(f(bp*1.2+t*.008),2.)*(1.-u.y)*1.2;
    for(int i=0;i<3;i++){float k=float(i);vec2 g2=bp*(1.4+k*1.1)+k*7.3+vec2(t*.003*(k+1.),0.);vec2 i2=floor(g2),q2=fract(g2)-.5;float a=h(i2);
    vec3 col=mix(vec3(1.,.62,.28),vec3(1.,.82,.55),h(i2+2.));col=mix(col,vec3(.45,.65,1.),step(.8,h(i2+6.)));col=mix(col,vec3(1.,.32,.3),step(.9,h(i2+7.)));
    float d2=length(q2-(vec2(h(i2+3.),h(i2+5.))-.5)*.4),rad=.2+.16*h(i2+8.);
    c+=col*smoothstep(rad,rad*.15,d2)*step(.48,a)*(.6-.13*k)*(.85+.15*sin(t*.3+a*40.));}
    c=mix(c,c*1.35+vec3(.03,.035,.05),m);c+=hl*.35;c*=1.15-.55*length(u-.5);`),
  city: wrap(`c=mix(vec3(.62,.3,.32),vec3(.05,.05,.15),smoothstep(0.,.7,u.y));c=mix(c,vec3(.01,.015,.05),smoothstep(.6,1.,u.y));
    float cl=f(vec2(p.x*1.2+t*.004,u.y*2.6+3.));c+=vec3(.55,.25,.28)*pow(cl,2.)*smoothstep(.95,.35,u.y)*.9;c+=star(p,70.)*.35*smoothstep(.6,.95,u.y);
    vec2 mo=p-vec2(.78*r.x/r.y,.8);float md=length(mo);c+=vec3(1.,.97,.9)*smoothstep(.03,.027,md)*(.85+.15*f(mo*60.))+vec3(.5,.45,.6)*exp(-md*8.)*.4;
    for(int i=0;i<4;i++){float k=float(i),sc=24.-k*5.5;float x=p.x*sc+k*17.3,b=floor(x),fx=fract(x);float H=(.34-k*.065)+.2*h(vec2(b,k*3.1));
    if(u.y<H&&fx>.04&&fx<.96){float hz=1.-k/3.;vec3 bc=mix(vec3(.012,.012,.03),vec3(.3,.16,.26),hz*hz*.75);
    vec2 w=vec2(fx*9.,u.y*sc*9.);vec2 wi=floor(w)+b*17.+k*91.;float lit=step(.68,h(wi+floor(t*.01+h(wi)*30.)));vec2 wf=fract(w)-.5;
    float win=smoothstep(.3,.12,max(abs(wf.x),abs(wf.y)*.8));vec3 wc=mix(vec3(1.,.74,.42),vec3(.75,.88,1.),step(.85,h(wi+4.)));
    bc+=wc*lit*win*(.55-hz*.3)*step(u.y,H-.012);bc+=vec3(.9,.5,.35)*smoothstep(H-.08,H,u.y)*.04*hz;c=bc;}
    c=mix(c,vec3(.55,.3,.32),smoothstep(.2,0.,u.y-.02*k)*.06);}
    c+=vec3(.55,.3,.22)*smoothstep(.3,0.,u.y)*.22;c*=1.08-.35*length(u-vec2(.5,.6));`),
  embers: wrap(`c=vec3(.014,.006,.008);vec2 q=vec2(p.x*1.6,u.y*1.2-t*.18);float w=f(q+f(q*1.7+t*.05)*1.2);float fl=pow(w,2.2)*smoothstep(.8,0.,u.y);
    c+=mix(vec3(.5,.05,.01),vec3(1.,.45,.08),fl)*fl*1.7+vec3(.9,.3,.05)*smoothstep(.4,0.,u.y)*.38;
    c+=vec3(.07,.045,.05)*pow(f(vec2(p.x*1.6,u.y*1.6-t*.04)),1.5)*smoothstep(.15,.95,u.y)*1.3;
    for(int i=0;i<4;i++){float k=float(i),sc=4.+k*3.;vec2 g=vec2(p.x*sc,(u.y-t*(.05+k*.02))*sc);g.x+=sin(g.y*.7+t*.5+k*2.)*.3;
    vec2 id=floor(g),qq=fract(g)-.5;float a=h(id+k*5.);vec2 o=(vec2(h(id+1.3),h(id+2.9))-.5)*.5;float d=length((qq-o)*vec2(1.,.5));
    float sz=.04+.05*h(id+4.)-k*.006;float e=step(.7,a)*(smoothstep(sz,0.,d)*1.7+exp(-d*16.)*.25)*(.5+.5*sin(t*3.+a*50.))*smoothstep(.5,.35,max(abs(qq.x),abs(qq.y)));
    c+=mix(vec3(1.,.35,.06),vec3(1.,.8,.4),h(id+8.))*e*(1.-k*.15)*(1.-u.y*.5);}c=1.-exp(-c*1.3);`),
};

/** The main colours of each scene: the app gives groups these when they follow the wallpaper. */
export const SCENE_COLORS = {
  aurora: ["#2fd39a", "#7a5cff", "#1e6fd9", "#46c2c8"],
  silk: ["#5b66ff", "#c04fd8", "#22c7d6", "#7a4fe0"],
  dunes: ["#f0905c", "#c9606a", "#8a64b0", "#e8b04e"],
  space: ["#8a4fe0", "#3a7be0", "#d0607a", "#b05ad8"],
  ocean: ["#2fb3c4", "#2a86b8", "#40d0c0", "#3a6fc0"],
  calm: ["#7a8fc0", "#9a84b8", "#6a9aaa", "#a894c0"],
  blackhole: ["#e8a850", "#f0c878", "#c87838", "#d89a60"],
  rain: ["#e8944a", "#6a8ae8", "#e06464", "#e8b860"],
  city: ["#e07a70", "#a060c0", "#f0b060", "#7080d8"],
  embers: ["#f07028", "#f0a848", "#d84828", "#f0c868"],
};

/** Stills are drawn at this moment of the animation, as in the app. */
export const STILL_T = 40;

/** A WebGL program for one scene on `canvas`; returns draw(time) or null when WebGL is missing. */
export function sceneProgram(canvas, id, keep = false) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power", preserveDrawingBuffer: keep });
  if (!gl || !SCENES[id]) return null;
  return bind(gl, canvas, id);
}
function bind(gl, canvas, id) {
  const prog = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}"], [gl.FRAGMENT_SHADER, SCENES[id]]]) {
    const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(prog, "a");
  const r = gl.getUniformLocation(prog, "r"), t = gl.getUniformLocation(prog, "t");
  // Several scenes share one context, so each draw selects its own program and buffer first.
  return (time) => {
    gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(r, canvas.width, canvas.height); gl.uniform1f(t, time); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

/** A gradient that stands in for a scene where WebGL is missing. */
export const sceneFallback = (id) => {
  const c = SCENE_COLORS[id] || SCENE_COLORS.calm;
  return `radial-gradient(80% 90% at 80% 10%, ${c[1]}66, transparent 60%), radial-gradient(70% 80% at 10% 90%, ${c[0]}55, transparent 60%), linear-gradient(160deg, #0d1222, #06070c)`;
};

// One hidden canvas draws every still, so the page keeps at most two WebGL contexts (this one and the moving one).
let still = null, queue = Promise.resolve();
const cache = new Map();
/** A still of scene `id` as an image URL (w x h pixels), or null without WebGL. */
export function stillOf(id, w, h) {
  const key = `${id}:${w}x${h}`;
  if (cache.has(key)) return cache.get(key);
  // One at a time: the next still resizes the shared canvas, which would spoil a picture still being encoded.
  const p = queue = queue.then(() => new Promise((done) => {
    try {
      if (!still) { const c = document.createElement("canvas"); const gl = c.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: true }); still = gl ? { c, gl, progs: {} } : false; }
      if (!still) return done(null);
      still.c.width = w; still.c.height = h;
      const draw = still.progs[id] || (still.progs[id] = bind(still.gl, still.c, id));
      if (!draw) return done(null);
      draw(STILL_T);
      still.c.toBlob((b) => done(b ? URL.createObjectURL(b) : null), "image/jpeg", 0.9);
    } catch { done(null); }
  }));
  // Bound object URLs from repeated hero resizing.
  if (cache.size >= 6) {
    const oldest = cache.keys().next().value;
    cache.get(oldest).then(url => { if (url) URL.revokeObjectURL(url); });
    cache.delete(oldest);
  }
  cache.set(key, p);
  return p;
}

/** Paints a scene still behind `el` (as a CSS background), sized to the element and its pixel density. */
export async function paintStill(el, id, maxW = 1280) {
  el.style.backgroundImage = sceneFallback(id);
  if (id !== "aurora" && id !== "dunes") return;
  const r = el.getBoundingClientRect();
  const k = Math.min(1, maxW / Math.max(1, r.width * Math.min(devicePixelRatio || 1, 2)));
  const dpr = Math.min(devicePixelRatio || 1, 2) * k;
  const w = Math.max(320, Math.round(r.width * dpr)), h = Math.max(200, Math.round(r.height * dpr));
  // Round the size so a small resize reuses the image.
  const url = await stillOf(id, Math.round(w / 64) * 64, Math.round(h / 64) * 64);
  el.style.backgroundImage = url ? `url(${url})` : sceneFallback(id);
}
