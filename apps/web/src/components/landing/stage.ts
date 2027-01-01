/**
 * A safe base for the landing page's 3D scene (D-030), after `stage.js` in the MotionSites 3D skill: sharpness that
 * drops when frames are slow, resizing, hidden tabs and off-screen pauses, reduced motion, and a lost graphics
 * context. <html> gets `is-3d` after the first frame and `no-3d` if the scene cannot run; CSS reads only those.
 */
import * as THREE from 'three';
import { markNo3d } from './flags';

export interface FrameInfo {
  dt: number;
  time: number;
  pointer: { x: number; y: number };
  reduced: boolean;
  width: number;
  height: number;
}

export interface StageOptions {
  canvas: HTMLCanvasElement;
  setup: (s: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer }) => void;
  frame: (f: FrameInfo) => void;
  resize: (r: { width: number; height: number; portrait: boolean }) => void;
  fov?: number;
}

export interface Stage {
  camera: THREE.PerspectiveCamera;
  redraw: () => void;
  stop: () => void;
}

export async function createStage({ canvas, setup, frame, resize, fov = 28 }: StageOptions): Promise<Stage | null> {
  const root = document.documentElement;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  } catch {
    return markNo3d('webgl');
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 200);
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let ratio = Math.min(devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;
  let visible = true;
  let lost = false;
  let raf = 0;
  let last = 0;
  let time = 0;
  let dirty = true;

  const fit = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    width = w;
    height = h;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    resize({ width, height, portrait: w < h * 0.95 });
    dirty = true;
  };

  // Lower the sharpness when frames stay slow. It never goes back up, so it cannot flicker.
  let slow = 0;
  let seen = 0;
  const watch = (ms: number) => {
    if (++seen < 40 || ms > 250) return;
    slow = ms > 22 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 30 && ratio > 0.75) {
      ratio = Math.max(0.75, ratio * 0.8);
      slow = 0;
      seen = 0;
      fit();
      draw(0);
    }
  };

  const draw = (dt: number) => {
    const k = 1 - Math.exp(-dt * 5);
    pointer.x += (pointer.tx - pointer.x) * k;
    pointer.y += (pointer.ty - pointer.y) * k;
    frame({ dt, time, pointer, reduced: media.matches, width, height });
    renderer.render(scene, camera);
  };

  const loop = (now: number) => {
    raf = 0;
    if (!visible || document.hidden || lost) return;
    const ms = last ? now - last : 16;
    last = now;
    if (media.matches) {
      if (dirty) {
        dirty = false;
        pointer.tx = pointer.ty = 0;
        draw(1);
      }
    } else {
      const dt = Math.min(ms / 1000, 0.05);
      time += dt;
      draw(dt);
      watch(ms);
    }
    raf = requestAnimationFrame(loop);
  };
  const wake = () => {
    if (!raf) {
      last = 0;
      seen = 0;
      raf = requestAnimationFrame(loop);
    }
  };

  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    markNo3d('context-lost');
  };
  canvas.addEventListener('webglcontextlost', onLost);
  try {
    setup({ scene, camera, renderer });
  } catch {
    renderer.dispose();
    return markNo3d('setup');
  }
  fit();
  try {
    await renderer.compileAsync(scene, camera);
  } catch {
    // It compiles on the first draw instead.
  }
  if (lost) return null;
  draw(1);
  root.classList.remove('no-3d');
  root.classList.add('is-3d');

  const sizes = new ResizeObserver(() => {
    fit();
    if (width && !lost) draw(0);
  });
  sizes.observe(canvas);
  const views = new IntersectionObserver(
    ([entry]) => {
      visible = entry?.isIntersecting ?? true;
      if (visible) wake();
    },
    { rootMargin: '100px' },
  );
  views.observe(canvas);
  const move = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    pointer.tx = (e.clientX / innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / innerHeight) * 2 - 1;
  };
  const leave = () => {
    pointer.tx = pointer.ty = 0;
  };
  const redraw = () => {
    dirty = true;
    wake();
  };
  addEventListener('pointermove', move, { passive: true });
  document.addEventListener('pointerleave', leave);
  document.addEventListener('visibilitychange', wake);
  media.addEventListener('change', redraw);
  wake();

  return {
    camera,
    redraw,
    stop() {
      cancelAnimationFrame(raf);
      lost = true;
      sizes.disconnect();
      views.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', wake);
      media.removeEventListener('change', redraw);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.InstancedMesh) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
            m.dispose();
          }
        }
      });
      renderer.dispose();
      root.classList.remove('is-3d');
    },
  };
}
