/**
 * The score dial (D-030): 100 ticks around the dossier, one per point, grouped by score part. Earned points are lit
 * in their part's colour and the rest stay dim, so the ring is the arithmetic: 40 + 15 + 8 + 10 + 7 + 2 = 82.
 */
import * as THREE from 'three';
import { SCORE_PARTS } from './example';

const RADIUS = 3.15;
const GAP = 1.6; // empty slots between parts

export interface Dial {
  group: THREE.Group;
  /** Just outside the ring at the upper right, for the HTML score pin. */
  anchor: THREE.Object3D;
  /** `shown` 0..1 scales the ring in; `filled` 0..1 reveals the ticks clockwise from the top. */
  pose: (shown: number, filled: number, time: number, reduced: boolean) => void;
}

export function createDial(): Dial {
  const group = new THREE.Group();
  const total = SCORE_PARTS.reduce((s, p) => s + p.max, 0);
  const slots = total + GAP * SCORE_PARTS.length;
  const ticks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.05, 0.36, 0.05),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    total,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const z = new THREE.Vector3(0, 0, 1);
  const color = new THREE.Color();
  let i = 0;
  let slot = 0;
  for (const part of SCORE_PARTS) {
    for (let k = 0; k < part.max; k++, i++, slot++) {
      const a = Math.PI / 2 - ((slot + 0.5) / slots) * Math.PI * 2;
      q.setFromAxisAngle(z, a - Math.PI / 2);
      m.compose(new THREE.Vector3(Math.cos(a) * RADIUS, Math.sin(a) * RADIUS, 0), q, new THREE.Vector3(1, 1, 1));
      ticks.setMatrixAt(i, m);
      color.setHex(part.color);
      if (k >= part.points) color.multiplyScalar(0.16);
      else color.multiplyScalar(1.35);
      ticks.setColorAt(i, color);
    }
    slot += GAP;
  }
  ticks.count = 0;
  group.add(ticks);

  const track = new THREE.Mesh(
    new THREE.TorusGeometry(RADIUS + 0.34, 0.006, 6, 180),
    new THREE.MeshBasicMaterial({ color: 0x7f8bd6, transparent: true, opacity: 0.35 }),
  );
  group.add(track);

  const anchor = new THREE.Object3D();
  anchor.position.set(Math.cos(Math.PI / 4) * (RADIUS + 0.5), Math.sin(Math.PI / 4) * (RADIUS + 0.5), 0);
  group.add(anchor);

  const pose = (shown: number, filled: number, time: number, reduced: boolean) => {
    const s = Math.max(0.001, shown);
    group.scale.setScalar(0.8 + 0.2 * s);
    group.visible = shown > 0.01;
    ticks.count = Math.round(total * filled * Math.min(1, shown * 1.5));
    group.rotation.z = reduced ? 0 : Math.sin(time * 0.35) * 0.02;
    (track.material as THREE.MeshBasicMaterial).opacity = 0.35 * shown;
  };
  pose(0, 0, 0, true);
  return { group, anchor, pose };
}
