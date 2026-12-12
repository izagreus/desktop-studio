// Wallpapers drawn by the live layer. Windows' own wallpaper setting is never changed: "none" simply shows it again.
// The built-in scenes are small shaders, so they are sharp at any resolution, work offline and need no licence.

/** 0 = Auto: sharpness and smoothness follow what this PC can keep up with (see AUTO_LEVELS). */
export type SceneHeight = 0 | 720 | 1080 | 1440 | 2160;
export type Wallpaper =
  | { type: "scene"; id: string; moving: boolean; height: SceneHeight }
  | { type: "file"; path: string; video: boolean; fit: "cover" | "contain" };

export interface WallFile { path: string; name: string; video: boolean; bytes: number; /** from the chosen folder, not added one by one */ folder: boolean }
export interface WallLibrary { folder: string | null; files: WallFile[] }

export const SCENE_HEIGHTS: { h: SceneHeight; label: string }[] = [{ h: 0, label: "Auto" }, { h: 720, label: "720p" }, { h: 1080, label: "1080p" }, { h: 1440, label: "1440p" }, { h: 2160, label: "4K" }];

const HEAD = `precision highp float; uniform vec2 r; uniform float t;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float f(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v;}
float star(vec2 p,float k){vec2 i=floor(p*k),q=fract(p*k)-.5;float a=h(i);vec2 o=vec2(h(i+3.1),h(i+7.7))*.6-.3;return step(.93,a)*smoothstep(.12,0.,length(q-o))*(.6+.4*sin(t*(1.+a*2.)+a*90.));}
`;
// u: 0..1 from bottom left; p: same, corrected for the screen shape. The last line adds a little noise against banding.
const wrap = (body: string) => `${HEAD}void main(){vec2 u=gl_FragCoord.xy/r,p=vec2(u.x*r.x/r.y,u.y);vec3 c;${body}gl_FragColor=vec4(c+(h(gl_FragCoord.xy*.37+1.)-.5)/200.,1.);}`;

export const SCENES: { id: string; name: string; shader: string }[] = [
  { id: "aurora", name: "Aurora", shader: wrap(`c=mix(vec3(.02,.07,.14),vec3(.01,.02,.07),u.y);c+=star(p,42.)*.8*u.y;
    for(int i=0;i<3;i++){float k=float(i);float y=.5+.12*k+.16*(f(vec2(p.x*1.3+k*4.,t*.04+k))-.5)*2.;float d=u.y-y;float g=smoothstep(-.02,.03,d)*exp(-max(d,0.)*5.5);
    g*=.45+.75*f(vec2(p.x*7.+k*9.,t*.12));c+=g*mix(vec3(.1,.85,.55),vec3(.45,.25,.9),clamp(d*3.+k*.2,0.,1.))*.6;}
    float m=.12+.12*f(vec2(p.x*2.4,3.));c=mix(vec3(.01,.02,.04),c,smoothstep(m-.003,m+.003,u.y));`) },
  { id: "silk", name: "Silk", shader: wrap(`vec2 q=p*1.1;float a=f(q+t*.03),b=f(q*1.2+a*2.2-t*.02);float w=f(q+vec2(b*2.6,a*1.8));
    c=mix(vec3(.07,.06,.25),vec3(.22,.3,.95),smoothstep(.2,.75,w));c=mix(c,vec3(.8,.3,.85),smoothstep(.4,.85,b)*.8);c=mix(c,vec3(.1,.8,.85),smoothstep(.5,.85,a)*.55);c*=.65+.6*w;`) },
  { id: "dunes", name: "Dunes", shader: wrap(`c=mix(vec3(.98,.62,.38),vec3(.28,.24,.5),smoothstep(.3,1.,u.y));vec2 s=p-vec2(.68*r.x/r.y,.6);c+=vec3(1.,.8,.5)*(smoothstep(.084,.08,length(s))*.5+.28*exp(-length(s)*5.));
    for(int i=0;i<5;i++){float k=float(i);float y=.5-.1*k+.11*sin(p.x*(1.3+k*.35)+k*2.3+t*.025*(k+1.))+.04*n(vec2(p.x*2.+t*.03*(k+1.),k*7.));
    vec3 d=mix(vec3(.82,.42,.34),vec3(.13,.07,.17),k/4.);d+=.1*smoothstep(.16,0.,y-u.y);c=mix(c,d,smoothstep(.0015,-.0015,u.y-y));}`) },
  { id: "space", name: "Space", shader: wrap(`vec2 q=p*1.5+vec2(t*.008,0.);float a=f(q),b=f(q*1.7+a*2.+t*.01);c=vec3(.012,.012,.035);c+=vec3(.35,.12,.6)*pow(b,2.4)*1.5;c+=vec3(.08,.32,.6)*pow(a,2.8)*1.6;c+=vec3(.9,.4,.3)*pow(a*b,3.)*5.;
    c+=star(p+t*.002,26.)+star(p+9.+t*.001,55.)*.75+star(p+4.,95.)*.5;`) },
  { id: "ocean", name: "Ocean", shader: wrap(`c=mix(vec3(.03,.3,.42),vec3(.01,.05,.13),1.-u.y);float l=0.;for(int i=0;i<3;i++){float k=float(i);vec2 q=p*(3.+k*1.6);q+=vec2(f(q+t*.12),f(q+5.2-t*.1))*1.4;l+=pow(1.-abs(2.*n(q+k*8.)-1.),9.)*(.5-.12*k);}
    c+=vec3(.25,.75,.75)*l*smoothstep(.15,1.,u.y)*.55;float b=f(vec2((p.x+(1.-u.y)*.35)*4.,t*.1));c+=vec3(.2,.6,.65)*smoothstep(.45,.85,b)*u.y*.45;`) },
  { id: "calm", name: "Calm", shader: wrap(`float a=f(p*.7+t*.02),b=f(p*.6-t*.015+7.);c=mix(vec3(.13,.17,.25),vec3(.27,.37,.52),smoothstep(.2,.8,a));c=mix(c,vec3(.47,.40,.56),smoothstep(.4,.85,b)*.6);c*=1.12-.45*length(u-.5);`) },
  // A black hole: the stars behind bend around it, a thin bright ring hugs its shadow, the far side of its hot disk is bent up over the top, and the near side crosses in front.
  { id: "blackhole", name: "Black hole", shader: wrap(`vec2 s=p-vec2(.5*r.x/r.y,.52);float d=length(s),R=.12;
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
    c+=vec3(1.,.6,.3)*(exp(-max(d-R,0.)/R*1.5)*.22*sh+exp(-abs(s.y)*18.)*exp(-abs(s.x)*1.6)*.14);c=1.-exp(-c*1.05);`) },
  // Rain on a window at night: soft city lights behind the glass, drops sitting on it and drops running down, each bending the light behind it.
  { id: "rain", name: "Rain", shader: wrap(`vec2 o=vec2(0.);float m=0.,hl=0.;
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
    c=mix(c,c*1.35+vec3(.03,.035,.05),m);c+=hl*.35;c*=1.15-.55*length(u-.5);`) },
  // A city at night under clouds lit from below: rows of buildings fading into the haze, lit windows that slowly change, a moon and a few stars.
  { id: "city", name: "City night", shader: wrap(`c=mix(vec3(.62,.3,.32),vec3(.05,.05,.15),smoothstep(0.,.7,u.y));c=mix(c,vec3(.01,.015,.05),smoothstep(.6,1.,u.y));
    float cl=f(vec2(p.x*1.2+t*.004,u.y*2.6+3.));c+=vec3(.55,.25,.28)*pow(cl,2.)*smoothstep(.95,.35,u.y)*.9;c+=star(p,70.)*.35*smoothstep(.6,.95,u.y);
    vec2 mo=p-vec2(.78*r.x/r.y,.8);float md=length(mo);c+=vec3(1.,.97,.9)*smoothstep(.03,.027,md)*(.85+.15*f(mo*60.))+vec3(.5,.45,.6)*exp(-md*8.)*.4;
    for(int i=0;i<4;i++){float k=float(i),sc=24.-k*5.5;float x=p.x*sc+k*17.3,b=floor(x),fx=fract(x);float H=(.34-k*.065)+.2*h(vec2(b,k*3.1));
    if(u.y<H&&fx>.04&&fx<.96){float hz=1.-k/3.;vec3 bc=mix(vec3(.012,.012,.03),vec3(.3,.16,.26),hz*hz*.75);
    vec2 w=vec2(fx*9.,u.y*sc*9.);vec2 wi=floor(w)+b*17.+k*91.;float lit=step(.68,h(wi+floor(t*.01+h(wi)*30.)));vec2 wf=fract(w)-.5;
    float win=smoothstep(.3,.12,max(abs(wf.x),abs(wf.y)*.8));vec3 wc=mix(vec3(1.,.74,.42),vec3(.75,.88,1.),step(.85,h(wi+4.)));
    bc+=wc*lit*win*(.55-hz*.3)*step(u.y,H-.012);bc+=vec3(.9,.5,.35)*smoothstep(H-.08,H,u.y)*.04*hz;c=bc;}
    c=mix(c,vec3(.55,.3,.32),smoothstep(.2,0.,u.y-.02*k)*.06);}
    c+=vec3(.55,.3,.22)*smoothstep(.3,0.,u.y)*.22;c*=1.08-.35*length(u-vec2(.5,.6));`) },
  // Embers rising from a fire below: flames moving in the glow, a little smoke, and sparks of different sizes drifting up.
  { id: "embers", name: "Embers", shader: wrap(`c=vec3(.014,.006,.008);vec2 q=vec2(p.x*1.6,u.y*1.2-t*.18);float w=f(q+f(q*1.7+t*.05)*1.2);float fl=pow(w,2.2)*smoothstep(.8,0.,u.y);
    c+=mix(vec3(.5,.05,.01),vec3(1.,.45,.08),fl)*fl*1.7+vec3(.9,.3,.05)*smoothstep(.4,0.,u.y)*.38;
    c+=vec3(.07,.045,.05)*pow(f(vec2(p.x*1.6,u.y*1.6-t*.04)),1.5)*smoothstep(.15,.95,u.y)*1.3;
    for(int i=0;i<4;i++){float k=float(i),sc=4.+k*3.;vec2 g=vec2(p.x*sc,(u.y-t*(.05+k*.02))*sc);g.x+=sin(g.y*.7+t*.5+k*2.)*.3;
    vec2 id=floor(g),qq=fract(g)-.5;float a=h(id+k*5.);vec2 o=(vec2(h(id+1.3),h(id+2.9))-.5)*.5;float d=length((qq-o)*vec2(1.,.5));
    float sz=.04+.05*h(id+4.)-k*.006;float e=step(.7,a)*(smoothstep(sz,0.,d)*1.7+exp(-d*16.)*.25)*(.5+.5*sin(t*3.+a*50.))*smoothstep(.5,.35,max(abs(qq.x),abs(qq.y)));
    c+=mix(vec3(1.,.35,.06),vec3(1.,.8,.4),h(id+8.))*e*(1.-k*.15)*(1.-u.y*.5);}c=1.-exp(-c*1.3);`) },
];

/** Free to use, also commercially, under each site's own licence. The app only opens them in the browser. */
export const WALL_SITES: { id: string; name: string; what: string }[] = [
  { id: "pexels-videos", name: "Pexels Videos", what: "Moving" },
  { id: "pixabay-videos", name: "Pixabay Videos", what: "Moving" },
  { id: "unsplash", name: "Unsplash", what: "Photos" },
  { id: "pexels", name: "Pexels", what: "Photos" },
];

/** Settings come from a file: anything unknown means "Windows wallpaper". */
export function normalizeWallpaper(w: unknown): Wallpaper | null {
  const x = w as any;
  if (x?.type === "scene" && SCENES.some((s) => s.id === x.id)) return { type: "scene", id: x.id, moving: !!x.moving, height: 0 }; // quality is always automatic; older fixed choices (720p–4K) become Auto
  if (x?.type === "file" && typeof x.path === "string" && x.path) return { type: "file", path: x.path, video: !!x.video, fit: x.fit === "contain" ? "contain" : "cover" };
  return null;
}

/** Canvas size of a scene: a still always uses the full screen, a moving one at most the chosen height
 *  (`auto`: the height of the Auto level in use). */
export function sceneSize(w: Extract<Wallpaper, { type: "scene" }>, screen: { w: number; h: number }, auto = 1080) {
  const k = w.moving ? Math.min(1, (w.height || auto) / Math.min(screen.w, screen.h)) : 1;
  return { w: Math.max(1, Math.round(screen.w * k)), h: Math.max(1, Math.round(screen.h * k)) };
}

/** Auto quality steps for a moving scene, from the lightest. A scene is soft by nature, so a smaller picture scaled up
 *  still looks fine; frames per second matter more for how smooth it feels. */
export const AUTO_LEVELS: { h: number; fps: number }[] = [
  { h: 360, fps: 15 }, { h: 540, fps: 20 }, { h: 720, fps: 24 }, { h: 900, fps: 30 }, { h: 1080, fps: 30 }, { h: 1440, fps: 30 },
];

/** What the PC tells about itself, read once (graphics card name, processor threads, memory in GB, on battery). */
export interface PcHints { renderer: string; software: boolean; threads: number; memory: number; battery: boolean; screenH: number }

/** Built into the processor (shares memory and power with everything else) rather than a graphics card of its own. */
export const integratedGpu = (renderer: string) => !/\barc\b/i.test(renderer) &&
  /intel|uhd|iris|hd graphics|radeon\(tm\) (vega )?graphics|radeon graphics|vega \d|adreno|mali|qualcomm|microsoft basic/i.test(renderer);

/** Where Auto starts and the highest it may go on this PC. */
export function autoRange(p: PcHints): { start: number; max: number } {
  if (p.software) return { start: 0, max: 1 };
  const top = AUTO_LEVELS.length - 1;
  // Never sharper than the screen.
  const screenMax = AUTO_LEVELS.reduce((best, l, i) => (l.h <= Math.max(360, p.screenH) ? i : best), 0);
  let max = integratedGpu(p.renderer) ? 3 : top;
  if (p.threads > 0 && p.threads <= 4) max = Math.min(max, 2);
  if (p.memory > 0 && p.memory <= 4) max = Math.min(max, 2);
  if (p.battery) max = Math.min(max, 2);
  max = Math.min(max, screenMax);
  const start = Math.min(max, integratedGpu(p.renderer) ? 2 : 4);
  return { start, max };
}

/**
 * One step of Auto, every few seconds. `interval`: the average time between the page's frames (ms) over that time;
 * `base`: the best average seen so far (the screen's own pace: ~17 ms at 60 Hz, ~33 ms when Windows saves battery).
 * When the graphics card or processor is busy the frames come late. Busy: one step down at once. Smooth for a while:
 * one step up, but a level that was too much before (`ceiling`) only after a long calm, so it does not go up and
 * down all day.
 */
export interface AutoState { level: number; calm: number; ceiling: number }
export function autoStep(st: AutoState, interval: number, base: number, max: number): AutoState {
  const { level, calm, ceiling } = st;
  if (interval > Math.max(26, base * 1.6)) return { level: Math.max(0, level - 1), calm: 0, ceiling: Math.max(0, level - 1) };
  if (interval < base * 1.15 + 2) {
    const c = calm + 1;
    if (level >= max) return { level, calm: c, ceiling };
    if (level < ceiling && c >= 6) return { level: level + 1, calm: 0, ceiling };
    if (c >= 60) return { level: level + 1, calm: 0, ceiling: level + 1 };
    return { level, calm: c, ceiling };
  }
  return { level, calm: 0, ceiling };
}

/** How often the wallpaper changes by itself. */
export type WallEvery = "off" | "day" | "week";
export const WALL_EVERY: { id: WallEvery; label: string }[] = [{ id: "off", label: "Off" }, { id: "day", label: "Every day" }, { id: "week", label: "Every week" }];

/** Which day or week `now` is in, in local time; a week starts on Monday (1 Jan 1970 was a Thursday). */
export function wallTurn(every: WallEvery, now: Date): number {
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000);
  return every === "week" ? Math.floor((day + 3) / 7) : day;
}

/** The next wallpaper in turn: the next built-in scene (moving or still as before), or the next file of the user's
 *  wallpaper list when one of those is showing. Anything else stays. */
export function nextWallpaper(w: Wallpaper | null, files: WallFile[] = []): Wallpaper | null {
  if (!w) return w;
  if (w.type === "scene") {
    const i = SCENES.findIndex((s) => s.id === w.id);
    return { ...w, id: SCENES[(i + 1) % SCENES.length].id };
  }
  const i = files.findIndex((f) => f.path === w.path);
  if (i < 0 || files.length < 2) return w;
  const f = files[(i + 1) % files.length];
  return { type: "file", path: f.path, video: f.video, fit: w.fit };
}

/** The main colours of each built-in scene, for "colours from the wallpaper" (they are drawn, not photos, so no
 *  picture has to be read). */
export const SCENE_COLORS: Record<string, string[]> = {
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

/** With more than one screen: the same wallpaper everywhere, or each screen its own. `other` holds the other screens'
 *  own choice by screen key (null or missing = that screen keeps Windows' wallpaper). The main screen's is `Wallpaper`. */
export interface WallScreens { same: boolean; other: Record<string, Wallpaper | null> }
export const WALL_SCREENS: WallScreens = { same: false, other: {} };

export function normalizeWallScreens(x: unknown): WallScreens {
  const v = x as any;
  const other: Record<string, Wallpaper | null> = {};
  if (v?.other && typeof v.other === "object") for (const [k, w] of Object.entries(v.other)) { const n = normalizeWallpaper(w); if (n) other[k] = n; }
  return { same: v?.same === true, other };
}

/** The wallpaper one screen plays: the main screen's own; another screen the same one, or its own choice. */
export function wallFor(key: string, main: boolean, wall: Wallpaper | null, screens: WallScreens): Wallpaper | null {
  if (main || screens.same) return wall;
  return screens.other[key] ?? null;
}

/** Plays, rather than standing still: a moving scene or a video. */
export const wallMoves = (w: Wallpaper | null | undefined) => !!w && (w.type === "scene" ? w.moving : w.video);

/** Several moving wallpapers at once (one per screen) share the graphics card: each one's top quality comes down a
 *  step, and Auto still lowers it further when the PC can't keep up. */
export function sharedRange(r: { start: number; max: number }, playing: number): { start: number; max: number } {
  if (playing <= 1) return r;
  const max = Math.max(0, r.max - 1);
  return { start: Math.min(r.start, max), max };
}
