import { seeded } from '@/lib/film';
import { damp } from '@/lib/motion';
import { dropTarget, FOV, CAMERA_Z, program, target, viewProjection, type Program, type Target } from './gl';
import { BEAD_FS, BEAD_VS, BLUR_FS, COMPOSITE_FS, SCREEN_VS, STRAND_FS, STRAND_VS } from './shaders';
import { frame, STAGE, type View } from './story';

/**
 * The fibre film's engine (D-031): one WebGL2 context, one frame loop. Each frame it smooths the scroll, asks the
 * story what to draw, adds the light of every fibre into a half-float picture, blurs two smaller copies for the glow
 * and puts them together on screen. It draws only while the film is on screen and the tab is visible.
 */

export interface FilmOptions {
  canvas: HTMLCanvasElement;
  /** The film's scroll position, 0 to 1. Read every frame. */
  progress: () => number;
  /** Called every frame with the smoothed position, so the page's text moves with the picture. */
  onFrame: (p: number) => void;
  /** Called once the first frame is on screen. */
  onReady: () => void;
  /** Called if the context is lost for good: the page then reads without the film. */
  onFail: (why: string) => void;
}

const SEGMENTS = 96;
const MAX_STRANDS = 720;

export function createFilm(opts: FilmOptions): { stop: () => void } {
  const { canvas } = opts;
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('webgl2');
  const float = Boolean(gl.getExtension('EXT_color_buffer_float'));
  const maxPoint = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array)[1] ?? 64;

  const strands = program(gl, STRAND_VS, STRAND_FS);
  const beads = program(gl, BEAD_VS, BEAD_FS);
  const blur = program(gl, SCREEN_VS, BLUR_FS);
  const composite = program(gl, SCREEN_VS, COMPOSITE_FS);

  // One ribbon: SEGMENTS + 1 pairs of vertices along t, one each side. Seeds: two random vec4s per strand.
  const strip = new Float32Array((SEGMENTS + 1) * 4);
  for (let i = 0; i <= SEGMENTS; i++) strip.set([i / SEGMENTS, -1, i / SEGMENTS, 1], i * 4);
  const rand = seeded(20270101);
  const seeds = new Float32Array(MAX_STRANDS * 8).map(() => rand());
  const stripBuf = gl.createBuffer();
  const seedBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, stripBuf);
  gl.bufferData(gl.ARRAY_BUFFER, strip, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, seedBuf);
  gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
  const seedAttrs = (divisor: number) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, seedBuf);
    for (const [loc, offset] of [
      [1, 0],
      [2, 16],
    ] as const) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, offset);
      gl.vertexAttribDivisor(loc, divisor);
    }
  };
  const ribbonVao = gl.createVertexArray();
  gl.bindVertexArray(ribbonVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, stripBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  seedAttrs(1);
  const beadVao = gl.createVertexArray();
  gl.bindVertexArray(beadVao);
  seedAttrs(0);
  const emptyVao = gl.createVertexArray();
  gl.bindVertexArray(null);

  let sharp: Target | null = null;
  let b4: Target | null = null;
  let t4: Target | null = null;
  let b8: Target | null = null;
  let t8: Target | null = null;
  let width = 0;
  let height = 0;
  let px = 1;
  let view: View = { hw: 1, hh: 1, portrait: false, lite: false };
  let vp = viewProjection(1);

  const resize = () => {
    const narrow = canvas.clientWidth < 820;
    px = Math.min(window.devicePixelRatio || 1, narrow ? 1.5 : 1.6);
    const w = Math.max(2, Math.round(canvas.clientWidth * px));
    const h = Math.max(2, Math.round(canvas.clientHeight * px));
    if (w === width && h === height) return;
    width = w;
    height = h;
    canvas.width = w;
    canvas.height = h;
    for (const t of [sharp, b4, t4, b8, t8]) dropTarget(gl, t);
    sharp = target(gl, w, h, float);
    const q = (n: number, d: number) => Math.max(1, Math.round(n / d));
    b4 = target(gl, q(w, 4), q(h, 4), float);
    t4 = target(gl, q(w, 4), q(h, 4), float);
    b8 = target(gl, q(w, 8), q(h, 8), float);
    t8 = target(gl, q(w, 8), q(h, 8), float);
    const aspect = w / h;
    const hh = CAMERA_Z * Math.tan(FOV / 2);
    view = { hw: hh * aspect, hh, portrait: aspect < 1, lite: narrow };
    vp = viewProjection(aspect);
  };

  const pass = (
    prog: Program,
    out: Target | null,
    tex: (WebGLTexture | null)[],
    u: Record<string, number | number[]>,
  ) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null);
    gl.viewport(0, 0, out ? out.w : width, out ? out.h : height);
    gl.useProgram(prog.handle);
    tex.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    prog.set(u);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const bloom = (src: Target, level: Target, tmp: Target) => {
    const step = (t: Target, x: number, y: number) => [x / t.w, y / t.h];
    let from = src;
    for (let i = 0; i < 2; i++) {
      pass(blur, tmp, [from.tex], { uStep: step(tmp, 1, 0) });
      pass(blur, level, [tmp.tex], { uStep: step(level, 0, 1) });
      from = level;
    }
  };

  const start = performance.now();
  let last = start;
  let p = opts.progress();
  let raf = 0;
  let visible = true;
  let ready = false;
  let lost = false;

  const draw = (now: number) => {
    raf = 0;
    if (!visible || lost) return;
    resize();
    const dt = (now - last) / 1000;
    last = now;
    p = damp(p, opts.progress(), dt, 1 / 0.15);
    const time = (now - start) / 1000;
    const scene = frame(p, time, view);

    gl.bindFramebuffer(gl.FRAMEBUFFER, sharp!.fb);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const common = { uVP: vp, uRes: [width, height], uPx: px, uTime: time, uHW: view.hw, uHH: view.hh };
    for (const d of scene) {
      const prog = d.kind === 'strand' ? strands : beads;
      gl.useProgram(prog.handle);
      prog.set({ ...DEFAULTS, ...common, uMaxPoint: maxPoint, ...d.u });
      if (d.kind === 'strand') {
        gl.bindVertexArray(ribbonVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, Math.min(d.count, MAX_STRANDS));
      } else {
        gl.bindVertexArray(beadVao);
        gl.drawArrays(gl.POINTS, 0, Math.min(d.count, MAX_STRANDS));
      }
    }
    gl.disable(gl.BLEND);
    bloom(sharp!, b4!, t4!);
    bloom(b4!, b8!, t8!);
    pass(composite, null, [sharp!.tex, b4!.tex, b8!.tex], {
      uStage: [...STAGE],
      uTime: time,
      uGlow: 1,
    });
    opts.onFrame(p);
    if (!ready) {
      ready = true;
      opts.onReady();
    }
    raf = requestAnimationFrame(draw);
  };

  const wake = () => {
    if (!raf && visible && !lost) {
      last = performance.now();
      raf = requestAnimationFrame(draw);
    }
  };
  const io = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting) && document.visibilityState === 'visible';
    wake();
  });
  io.observe(canvas);
  const onVisibility = () => {
    visible = document.visibilityState === 'visible';
    wake();
  };
  document.addEventListener('visibilitychange', onVisibility);
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    opts.onFail('context-lost');
  };
  canvas.addEventListener('webglcontextlost', onLost);
  // Samplers are integers: set them once.
  for (const [prog, names] of [
    [blur, ['uTex']],
    [composite, ['uSharp', 'uB4', 'uB8']],
  ] as const) {
    gl.useProgram(prog.handle);
    names.forEach((n, i) => gl.uniform1i(gl.getUniformLocation(prog.handle, n), i));
  }
  wake();

  return {
    stop() {
      lost = true;
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      for (const t of [sharp, b4, t4, b8, t8]) dropTarget(gl, t);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

/** Every uniform a draw may leave out, so one draw's numbers never leak into the next. */
const DEFAULTS = {
  uCount: 1,
  uDroop: 0,
  uWave: 0,
  uCurl: 0,
  uReveal: 1,
  uAz: 0,
  uWallX: -100,
  uWallDim: 1,
  uWallSoft: 0.01,
  uRuled: 0,
  uTwist: 0,
  uSpin: 0,
  uSnap: 0,
  uSatin: 0,
  uPath: 0,
  uPathScale: 1,
  uPathTilt: 0,
  uPathOff: [0, 0, 0],
  uTilt: 0,
  uDrift: 0,
  uNodeSize: 0,
  uBeadAlpha: 1,
  uBeadMode: 0,
};
