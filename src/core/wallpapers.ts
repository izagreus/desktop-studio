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
