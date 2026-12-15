// Draws the chosen wallpaper, on the desktop layer and (still) in the app's preview.
import { useEffect, useRef, useState } from "react";
import { AUTO_LEVELS, autoRange, autoStep, SCENES, sceneSize, sharedRange, type AutoState, type PcHints, type Wallpaper } from "../core/wallpapers";
import { fileUrl, walls } from "../platform/walls";

const FRAME_MS = 1000 / 30;
/** Stills are drawn at this moment of the animation. */
const STILL_T = 40;

function setup(canvas: HTMLCanvasElement, id: string): ((t: number) => void) | null {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power", preserveDrawingBuffer: true });
  const src = SCENES.find((s) => s.id === id)?.shader;
  if (!gl || !src) return null;
  const prog = gl.createProgram()!;
  for (const [type, code] of [[gl.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}"], [gl.FRAGMENT_SHADER, src]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "a");
  const a = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const r = gl.getUniformLocation(prog, "r"), t = gl.getUniformLocation(prog, "t");
  return (time) => { gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(r, canvas.width, canvas.height); gl.uniform1f(t, time); gl.drawArrays(gl.TRIANGLES, 0, 3); };
}

/** WebGL drawn by the processor (the app started without the graphics card, see render.rs): a full 4K frame took
 *  ~130 ms there, so the scene lagged and stalled the page. A moving scene then draws fewer pixels (scaled up, it is a
 *  soft picture anyway) until the app starts again with the graphics card. */
let soft: boolean | null = null;
let renderer = "";
function softwareGl() {
  if (soft === null) {
    const c = document.createElement("canvas");
    const gl = typeof c.getContext === "function" ? c.getContext("webgl") : null;
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    renderer = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    soft = /basic render|swiftshader|llvmpipe|software/i.test(renderer);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return soft;
}

/** Auto quality: where it starts on this PC, and the level it found last time (so the next start is right at once). */
const AUTO_KEY = "desktop-studio.wall-auto";
function pcHints(screenH: number, battery: boolean): PcHints {
  const software = softwareGl();
  const nav = navigator as Navigator & { deviceMemory?: number };
  return { renderer, software, threads: nav.hardwareConcurrency ?? 0, memory: nav.deviceMemory ?? 0, battery, screenH };
}
function useOnBattery() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<{ charging: boolean; level: number; addEventListener: (e: string, f: () => void) => void; removeEventListener: (e: string, f: () => void) => void }> };
    let b: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const upd = () => setOn(!!b && !b.charging && b.level < 1);
    void nav.getBattery?.().then((x) => { b = x; upd(); x.addEventListener("chargingchange", upd); }).catch(() => {});
    return () => b?.removeEventListener("chargingchange", upd);
  }, []);
  return on;
}
const SOFT_PIXELS = 400_000;
/** The best frame pace seen (ms): the screen's own refresh. */
let best = 1000;

function Scene({ id, w: w0, h: h0, moving, auto, onLevel }: { id: string; w: number; h: number; moving: boolean; auto?: AutoState & { max: number }; onLevel?: (st: AutoState) => void }) {
  const k = moving && !auto && softwareGl() ? Math.min(1, Math.sqrt(SOFT_PIXELS / (w0 * h0))) : 1;
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
  const frameMs = auto ? 1000 / AUTO_LEVELS[auto.level].fps : FRAME_MS;
  const autoRef = useRef(auto);
  autoRef.current = auto;
  const ref = useRef<HTMLCanvasElement>(null);
  const clock = useRef(STILL_T);
  const [gen, setGen] = useState(0); // the graphics driver restarted: start over
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const lost = (e: Event) => e.preventDefault(), back = () => setGen((g) => g + 1);
    c.addEventListener("webglcontextlost", lost); c.addEventListener("webglcontextrestored", back);
    const off = () => { c.removeEventListener("webglcontextlost", lost); c.removeEventListener("webglcontextrestored", back); };
    const draw = setup(c, id);
    if (!draw) return off;
    draw(clock.current);
    if (!moving) return off;
    let raf = 0, last = performance.now();
    // Auto: how late the page's frames come, measured over 3 s (every frame, drawn or not).
    let prev = last, sum = 0, n = 0, since = last;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const a = autoRef.current;
      if (a && onLevel) {
        sum += now - prev; n++; prev = now;
        if (now - since > 3000) {
          const avg = sum / Math.max(1, n);
          best = Math.min(best, Math.max(6, avg));
          const next = autoStep(a, avg, best, a.max);
          sum = 0; n = 0; since = now;
          if (next.level !== a.level || next.ceiling !== a.ceiling || next.calm !== a.calm) onLevel(next);
        }
      }
      const d = now - last;
      if (d < frameMs - 2) return;
      last = now;
      clock.current = (clock.current + Math.min(d, 100) / 1000) % 3600;
      draw(clock.current);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, w, h, moving, gen, frameMs]);
  return <canvas key={id} ref={ref} width={w} height={h} className="wp-fill" />;
}

/** A still of a built-in scene at any size; null without WebGL. */
export async function sceneStill(id: string, w: number, h: number): Promise<ImageBitmap | null> {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const draw = setup(c, id);
  if (!draw) return null;
  draw(STILL_T);
  const img = await createImageBitmap(c);
  c.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext();
  return img;
}

const thumbs = new Map<string, string>();
/** Small still of a built-in scene, drawn once. */
export function sceneThumb(id: string): string {
  if (!thumbs.has(id)) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 144;
    const draw = typeof c.getContext === "function" ? setup(c, id) : null;
    draw?.(STILL_T);
    thumbs.set(id, draw ? c.toDataURL("image/jpeg", 0.85) : "");
    c.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return thumbs.get(id)!;
}

type Screen = { x?: number; y?: number; w: number; h: number };
/** Movement rests while nobody can see this screen's desktop. */
function useCovered(active: boolean, at: Screen, any = false) {
  const where = at.x === undefined || at.y === undefined ? undefined : { x: at.x, y: at.y, w: at.w, h: at.h };
  const key = where ? `${where.x},${where.y},${where.w},${where.h}` : "";
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!active) { setCovered(false); return; }
    const ask = () => void walls.covered(where, any).then(setCovered).catch(() => {});
    ask();
    const t = setInterval(ask, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, any]);
  return covered;
}

/** Auto quality for a moving scene: starts from what the PC is (or what it found last time), then follows how it keeps up. */
function useAuto(screenH: number, playing = 1) {
  const battery = useOnBattery();
  const range = sharedRange(autoRange(pcHints(screenH, battery)), playing);
  const [st, setSt] = useState<AutoState>(() => {
    try {
      // Only what was found with this same graphics card counts: a level learned while the app drew without the card
      // (or on another card) would keep a fast PC at 540p and 20 frames a second.
      const saved = JSON.parse(localStorage.getItem(AUTO_KEY) ?? "null");
      if (saved && Number.isInteger(saved.level) && !softwareGl() && saved.renderer === renderer) return { level: Math.min(saved.level, range.max), calm: 0, ceiling: Math.min(saved.ceiling ?? range.max, range.max) };
    } catch { /* ignore */ }
    return { level: range.start, calm: 0, ceiling: range.max };
  });
  const level = Math.min(st.level, range.max); // on battery the top comes down at once
  const set = (next: AutoState) => {
    setSt(next);
    if (!softwareGl() && (next.level !== st.level || next.ceiling !== st.ceiling)) try { localStorage.setItem(AUTO_KEY, JSON.stringify({ level: next.level, ceiling: next.ceiling, renderer })); } catch { /* ignore */ }
  };
  return { ...st, level, max: range.max, set };
}

/** `playing`: how many screens play a moving wallpaper now (they share the graphics card). `side`: not the main screen;
 *  on a small PC its wallpaper stands still, so a second screen never doubles the work there. */
export function WallpaperView({ wall, screen, still, playing, side, pauseAny }: { wall: Wallpaper; screen: Screen; still?: boolean; playing?: number; side?: boolean; pauseAny?: boolean }) {
  if (side && document.documentElement.classList.contains("lite")) still = true;
  const moves = !still && (wall.type === "scene" ? wall.moving : wall.video);
  const covered = useCovered(moves, screen, pauseAny);
  const play = moves && !covered;
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const path = wall.type === "file" ? wall.path : "";
  const auto = useAuto(Math.min(screen.w, screen.h), playing);
  const setAutoLevel = auto.set;
  useEffect(() => setFailed(false), [path]);
  useEffect(() => { const v = video.current; if (v) { if (play) void v.play().catch(() => {}); else v.pause(); } }, [play, path]);
  if (wall.type === "scene") {
    const isAuto = !still && wall.moving && wall.height === 0;
    const lvl = isAuto ? AUTO_LEVELS[auto.level] : null;
    const size = sceneSize(still ? { ...wall, moving: false } : wall, screen, lvl?.h);
    return <Scene id={wall.id} w={size.w} h={size.h} moving={play} auto={isAuto ? auto : undefined} onLevel={isAuto ? setAutoLevel : undefined} />;
  }
  if (failed) return null; // file moved, deleted or not playable: the Windows wallpaper underneath shows
  const style = { objectFit: wall.fit, background: wall.fit === "contain" ? "#000" : undefined } as const;
  return wall.video
    ? <video key={path} ref={video} className="wp-fill" style={style} src={fileUrl(path)} muted loop playsInline preload="auto" onError={() => setFailed(true)} />
    : <img key={path} className="wp-fill" style={style} src={fileUrl(path)} alt="" draggable={false} onError={() => setFailed(true)} />;
}
