/**
 * The landing page's 3D story (D-030). One smoothed scroll value `p` (0 to 1, resting at each of the four steps)
 * sets every pose through the curves below, so scrolling back plays it in reverse. Loaded with a dynamic import,
 * only on the landing page and only when WebGL works.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { curve, damp, RESTS, shown } from '@/lib/motion';
import { createDial } from './dial';
import { createDossier } from './dossier';
import { createStage, type Stage } from './stage';

export interface Pin {
  x: number;
  y: number;
  alpha: number;
}

export interface SceneFrame {
  p: number;
  quote: Pin;
  score: Pin;
}

export interface LandingSceneOptions {
  canvas: HTMLCanvasElement;
  /** The raw scroll value, 0 to 1, read every frame. */
  progress: () => number;
  onFrame: (f: SceneFrame) => void;
}

const VIEW_HEIGHT = 10; // world units from the bottom of the screen to the top
const R = RESTS;

// The story, as curves of p. Keys sit on the four rests so each pose holds while its text is read.
const rotY = curve([
  [R.watch, -0.55],
  [0.12, -0.5],
  [R.read, -0.9],
  [0.45, -0.8],
  [R.score, -0.1],
  [0.82, -0.08],
  [R.alert, 0.25],
]);
const rotX = curve([
  [R.watch, 0.24],
  [R.read, 0.1],
  [R.score, 0.02],
  [R.alert, 0],
]);
const shiftX = curve([
  [R.watch, 0],
  [R.read, 0.45],
  [R.score, 0],
  [0.84, 0],
  [R.alert, 0.2],
]);
const shiftY = curve([
  [R.watch, 0],
  [R.read, -0.2],
  [R.score, 0],
  [0.84, 0],
  [R.alert, 3.05],
]);
const size = curve([
  [R.watch, 1.1],
  [R.read, 1],
  [R.score, 0.82],
  [0.84, 0.82],
  [R.alert, 0.34],
]);
const open = curve([
  [0, 0],
  [0.13, 0],
  [0.29, 1],
  [0.45, 1],
  [0.6, 0],
]);
const fan = curve([
  [0, 0],
  [0.17, 0],
  [R.read, 1],
  [0.44, 1],
  [0.58, 0],
]);
const lift = curve([
  [0, 0],
  [0.25, 0],
  [R.read, 1],
  [0.43, 1],
  [0.52, 0],
]);
const dialShown = curve([
  [0, 0],
  [0.5, 0],
  [0.61, 1],
  [0.86, 1],
  [R.alert, 0.7],
]);
const dialFilled = curve([
  [0.52, 0],
  [R.score, 1],
]);

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(c);
}

export async function createLandingScene({ canvas, progress, onFrame }: LandingSceneOptions): Promise<Stage | null> {
  const dossier = createDossier();
  const dial = createDial();
  const hero = new THREE.Group(); // the dossier and the dial move together
  const lean = new THREE.Group();
  hero.add(lean);
  lean.add(dossier.group);
  hero.add(dial.group);

  const glowTex = glowTexture();
  const additive = (color: number, opacity: number) =>
    new THREE.SpriteMaterial({
      map: glowTex,
      color,
      opacity,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  const halo = new THREE.Sprite(additive(0x3f5bff, 0.55));
  halo.scale.setScalar(12);
  halo.position.z = -3;
  hero.add(halo);
  const warm = new THREE.Sprite(additive(0xffb86b, 0));
  warm.scale.setScalar(7);
  warm.position.z = -1;
  hero.add(warm);

  // Watching: rings that sweep out from the dossier, like a scan of the portals.
  const rings = Array.from({ length: 3 }, () => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1, 1.012, 160),
      new THREE.MeshBasicMaterial({
        color: 0x8fa2ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.position.z = -0.6;
    hero.add(ring);
    return ring;
  });
  // Sent: a green ring when the alert goes out.
  const sent = new THREE.Mesh(
    new THREE.RingGeometry(1, 1.03, 160),
    new THREE.MeshBasicMaterial({
      color: 0x3ddc84,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  hero.add(sent);

  // Dust: a slow field of points for depth.
  const dustGeo = new THREE.BufferGeometry();
  const count = 700;
  const pos = new Float32Array(count * 3);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rand() * 16;
    pos[i * 3 + 1] = rand() * 9;
    pos[i * 3 + 2] = rand() * 6 - 4;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0xaab8ff,
      size: 0.035,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  let anchorX = 0;
  let anchorY = 0;
  let scale = 1;
  let p = progress();
  const v = new THREE.Vector3();
  let cam: THREE.PerspectiveCamera | null = null;

  const pin = (o: THREE.Object3D, alpha: number, width: number, height: number): Pin => {
    if (!cam) return { x: 0, y: 0, alpha: 0 };
    o.getWorldPosition(v).project(cam);
    return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, alpha: v.z < 1 ? alpha : 0 };
  };

  return createStage({
    canvas,
    setup({ scene, camera, renderer }) {
      cam = camera;
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.5;
      pmrem.dispose();
      const key = new THREE.DirectionalLight(0xfff1e2, 2);
      key.position.set(-4, 6, 7);
      const rim = new THREE.DirectionalLight(0x6f86ff, 3.2);
      rim.position.set(6, 1.5, -5);
      scene.add(key, rim, new THREE.AmbientLight(0x2a3370, 0.35), hero, dust);
      camera.position.set(0, 0, VIEW_HEIGHT / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    },
    resize({ width, height, portrait }) {
      const viewWidth = VIEW_HEIGHT * (width / height);
      // Wide screens: the object sits right of the text. Phones: in the upper half, above the text.
      anchorX = portrait ? 0 : Math.min(viewWidth * 0.22, 4.2);
      anchorY = portrait ? 2.2 : -0.1;
      scale = portrait ? Math.min(0.62, viewWidth / 9.5) : 1;
    },
    frame({ dt, time, pointer, reduced, width, height }) {
      p = damp(p, progress(), dt, 6, reduced);
      const t = reduced ? 0 : time;
      const watch = shown(p, -1, -0.5, 0.1, 0.24);
      const alert = shown(p, 0.82, 0.95, 2, 3);

      hero.position.set(anchorX + shiftX(p) * scale, anchorY + shiftY(p) * scale + Math.sin(t * 0.8) * 0.06, 0);
      hero.scale.setScalar(scale * size(p));
      lean.rotation.set(
        rotX(p) + pointer.y * 0.08 + Math.sin(t * 0.6) * 0.015,
        rotY(p) + pointer.x * 0.14 + Math.sin(t * 0.5) * 0.035,
        0.05 * (1 - p),
      );
      dossier.pose({
        open: open(p),
        fan: fan(p),
        lift: lift(p),
        glow: shown(p, 0.26, 0.32, 0.42, 0.5),
        time: t,
        reduced,
      });
      dial.pose(dialShown(p), dialFilled(p), t, reduced);

      rings.forEach((ring, i) => {
        const k = reduced ? (i + 1) / 4 : (t * 0.22 + i / 3) % 1;
        ring.scale.setScalar(2.6 + k * 4.5);
        (ring.material as THREE.MeshBasicMaterial).opacity = watch * (1 - k) * 0.5;
      });
      const s = reduced ? 0.5 : (t * 0.45) % 1;
      sent.scale.setScalar(3.2 + s * 3);
      (sent.material as THREE.MeshBasicMaterial).opacity = alert * (1 - s) * 0.8;
      (warm.material as THREE.SpriteMaterial).opacity = shown(p, 0.24, 0.32, 0.44, 0.52) * 0.35;
      dust.rotation.y = t * 0.01;
      dust.position.y = -p * 1.5;

      onFrame({
        p,
        quote: pin(dossier.anchor, shown(p, 0.28, 0.33, 0.42, 0.46), width, height),
        score: pin(dial.anchor, shown(p, 0.6, 0.655, 0.78, 0.85), width, height),
      });
    },
  });
}
