// Draws the chosen wallpaper, on the desktop layer and (still) in the app's preview.
import { useEffect, useRef, useState } from "react";
import { SCENES, sceneSize, type Wallpaper } from "../core/wallpapers";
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
function softwareGl() {
  if (soft === null) {
    const c = document.createElement("canvas");
    const gl = typeof c.getContext === "function" ? c.getContext("webgl") : null;
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    soft = /basic render|swiftshader|llvmpipe|software/i.test(ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return soft;
}
const SOFT_PIXELS = 400_000;

function Scene({ id, w: w0, h: h0, moving }: { id: string; w: number; h: number; moving: boolean }) {
  const k = moving && softwareGl() ? Math.min(1, Math.sqrt(SOFT_PIXELS / (w0 * h0))) : 1;
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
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
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const d = now - last;
      if (d < FRAME_MS - 2) return;
      last = now;
      clock.current = (clock.current + Math.min(d, 100) / 1000) % 3600;
      draw(clock.current);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); off(); };
  }, [id, w, h, moving, gen]);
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

/** Movement rests while nobody can see the desktop. */
function useCovered(active: boolean) {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!active) { setCovered(false); return; }
    const ask = () => void walls.covered().then(setCovered).catch(() => {});
    ask();
    const t = setInterval(ask, 2000);
    return () => clearInterval(t);
  }, [active]);
  return covered;
}

export function WallpaperView({ wall, screen, still }: { wall: Wallpaper; screen: { w: number; h: number }; still?: boolean }) {
  const moves = !still && (wall.type === "scene" ? wall.moving : wall.video);
  const covered = useCovered(moves);
  const play = moves && !covered;
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const path = wall.type === "file" ? wall.path : "";
  useEffect(() => setFailed(false), [path]);
  useEffect(() => { const v = video.current; if (v) { if (play) void v.play().catch(() => {}); else v.pause(); } }, [play, path]);
  if (wall.type === "scene") {
    const size = sceneSize(still ? { ...wall, moving: false } : wall, screen);
    return <Scene id={wall.id} w={size.w} h={size.h} moving={play} />;
  }
  if (failed) return null; // file moved, deleted or not playable: the Windows wallpaper underneath shows
  const style = { objectFit: wall.fit, background: wall.fit === "contain" ? "#000" : undefined } as const;
  return wall.video
    ? <video key={path} ref={video} className="wp-fill" style={style} src={fileUrl(path)} muted loop playsInline preload="auto" onError={() => setFailed(true)} />
    : <img key={path} className="wp-fill" style={style} src={fileUrl(path)} alt="" draggable={false} onError={() => setFailed(true)} />;
}
