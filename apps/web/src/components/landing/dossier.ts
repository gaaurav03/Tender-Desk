/**
 * The landing page's hero object (D-030): a tender dossier built in code. A navy folder whose cover swings open on
 * a hinge, six printed pages that fan out along one line, and page 4, which lifts and lights up the line the value
 * was read from. No model files: every part is a box and every print is drawn on a canvas.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EXAMPLE } from './example';

const W = 3;
const H = 4.2;
const PAGES = 6;
const HIGHLIGHT = EXAMPLE.quotePage - 1; // index from the top page
const TEX_W = 512;
const TEX_H = Math.round((TEX_W * H) / W);
const FONT = 'Inter, ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
/** Where the quoted line sits on page 4, as a share of the page from the top. */
const QUOTE_Y = 0.56;

export interface DossierPose {
  open: number; // cover: 0 shut, 1 open
  fan: number; // pages: 0 stacked, 1 spread
  lift: number; // page 4 rises out of the fan
  glow: number; // the quoted line lights up
  time: number;
  reduced: boolean;
}

export interface Dossier {
  group: THREE.Group;
  /** The right end of the quoted line on page 4, for the HTML pin. */
  anchor: THREE.Object3D;
  pose: (p: DossierPose) => void;
}

function canvasTexture(draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  const g = c.getContext('2d');
  if (g) draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Grey bars in place of body text: a page reads as printed without any words to proofread. */
function lines(g: CanvasRenderingContext2D, top: number, count: number, seed: number) {
  g.fillStyle = '#c9c6bd';
  for (let i = 0; i < count; i++) {
    const w = 330 + ((seed * 97 + i * 53) % 90);
    g.fillRect(56, top + i * 24, i % 5 === 4 ? w * 0.55 : w, 9);
  }
}

function drawPage(g: CanvasRenderingContext2D, n: number) {
  g.fillStyle = '#fbfaf6';
  g.fillRect(0, 0, TEX_W, TEX_H);
  g.fillStyle = '#8a877e';
  g.font = `500 17px ${FONT}`;
  g.fillText('GeM · Bid document', 56, 64);
  g.textAlign = 'right';
  g.fillText(`Page ${n + 1} of ${PAGES}`, TEX_W - 56, 64);
  g.textAlign = 'left';
  g.fillStyle = '#e2dfd6';
  g.fillRect(56, 80, TEX_W - 112, 2);
  const headings = ['Bid details', 'Scope of work', 'Eligibility', 'Financial terms', 'Timelines', 'Annexures'];
  g.fillStyle = '#23252f';
  g.font = `600 30px ${FONT}`;
  g.fillText(`${n + 1}. ${headings[n] ?? ''}`, 56, 138);
  lines(g, 180, 8, n);
  if (n === HIGHLIGHT) {
    const y = TEX_H * QUOTE_Y;
    g.fillStyle = 'rgba(247, 201, 72, 0.55)';
    g.fillRect(44, y - 30, TEX_W - 88, 62);
    g.fillStyle = '#1c1d24';
    g.font = `600 21px ${FONT}`;
    g.fillText('Estimated bid value:', 56, y - 4);
    g.fillText(`Rs. 45,00,000 (incl. GST)`, 56, y + 22);
    lines(g, y + 70, 7, n + 3);
  } else {
    lines(g, 420, 9, n + 7);
  }
}

function drawCover(g: CanvasRenderingContext2D) {
  g.clearRect(0, 0, TEX_W, TEX_H);
  g.strokeStyle = 'rgba(226, 200, 140, 0.75)';
  g.lineWidth = 3;
  g.strokeRect(30, 30, TEX_W - 60, TEX_H - 60);
  g.fillStyle = 'rgba(226, 200, 140, 0.95)';
  g.font = `600 18px ${FONT}`;
  g.fillText('B I D   D O C U M E N T', 64, 110);
  g.fillStyle = '#f4f2ea';
  g.font = `600 40px ${FONT}`;
  ['Hospital', 'management', 'web application'].forEach((t, i) => g.fillText(t, 64, 190 + i * 50));
  g.fillStyle = 'rgba(244, 242, 234, 0.7)';
  g.font = `400 20px ${FONT}`;
  g.fillText(EXAMPLE.buyer, 64, 370);
  g.fillStyle = 'rgba(226, 200, 140, 0.8)';
  g.fillRect(64, 400, 120, 3);
  // The Tender Desk mark: three lines and a magnifier.
  g.strokeStyle = '#f4f2ea';
  g.lineWidth = 7;
  g.lineCap = 'round';
  const x = 64;
  const y = TEX_H - 150;
  [
    [0, 0, 64],
    [0, 24, 40],
    [0, 48, 24],
  ].forEach(([dx, dy, w]) => {
    g.beginPath();
    g.moveTo(x + dx!, y + dy!);
    g.lineTo(x + dx! + w!, y + dy!);
    g.stroke();
  });
  g.beginPath();
  g.arc(x + 60, y + 40, 14, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(244, 242, 234, 0.6)';
  g.font = `500 16px ${FONT}`;
  g.fillText('SAMPLE · made up for this page', x + 100, y + 46);
}

export function createDossier(): Dossier {
  const group = new THREE.Group();
  const navy = new THREE.MeshPhysicalMaterial({
    color: 0x1a2766,
    roughness: 0.42,
    clearcoat: 0.9,
    clearcoatRoughness: 0.22,
  });
  const brass = new THREE.MeshPhysicalMaterial({ color: 0xe2c88c, metalness: 1, roughness: 0.28 });
  const paper = new THREE.MeshPhysicalMaterial({ color: 0xf5f2ea, roughness: 0.78, sheen: 0.4 });

  const back = new THREE.Mesh(new RoundedBoxGeometry(W + 0.14, H + 0.14, 0.07, 3, 0.03), navy);
  back.position.z = -0.2;
  group.add(back);
  const clip = new THREE.Mesh(new RoundedBoxGeometry(0.16, 1.1, 0.12, 3, 0.05), brass);
  clip.position.set(-W / 2 - 0.02, 0, -0.12);
  group.add(clip);

  // Pages, top (page 1) first. Each is a thin box with its print on the front face.
  const pageGeo = new THREE.BoxGeometry(W, H, 0.012);
  const pages = Array.from({ length: PAGES }, (_, n) => {
    const face = new THREE.MeshPhysicalMaterial({
      map: canvasTexture((g) => drawPage(g, n)),
      roughness: 0.8,
      sheen: 0.3,
    });
    const mesh = new THREE.Mesh(pageGeo, [paper, paper, paper, paper, face, paper]);
    group.add(mesh);
    return mesh;
  });

  // The lit line on page 4: an additive strip just in front of the print.
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffd36b,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.86, 0.5), glowMat);
  glow.position.set(0, H * (0.5 - QUOTE_Y), 0.012);
  pages[HIGHLIGHT]!.add(glow);
  const anchor = new THREE.Object3D();
  anchor.position.set(W * 0.43, H * (0.5 - QUOTE_Y), 0.02);
  pages[HIGHLIGHT]!.add(anchor);

  // The cover turns on a hinge at the left edge; its print is a transparent plane just in front of it.
  const hinge = new THREE.Group();
  hinge.position.set(-W / 2 - 0.07, 0, 0);
  group.add(hinge);
  const cover = new THREE.Mesh(new RoundedBoxGeometry(W + 0.14, H + 0.14, 0.06, 3, 0.03), navy);
  cover.position.set((W + 0.14) / 2, 0, 0);
  hinge.add(cover);
  const print = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 0.14, H + 0.14),
    new THREE.MeshPhysicalMaterial({
      map: canvasTexture(drawCover),
      transparent: true,
      roughness: 0.35,
      clearcoat: 0.6,
    }),
  );
  print.position.set((W + 0.14) / 2, 0, 0.031);
  hinge.add(print);

  const pose = ({ open, fan, lift, glow: lit, time, reduced }: DossierPose) => {
    hinge.rotation.y = -open * 2.55;
    pages.forEach((page, n) => {
      const depth = PAGES - 1 - n; // the top page travels furthest
      const bob = reduced ? 0 : Math.sin(time * 1.1 + n * 0.7) * 0.03 * fan;
      page.position.set(
        fan * (n - 2.5) * -0.34,
        fan * (n - 2.5) * 0.1 + bob,
        -0.16 + depth * 0.024 + fan * depth * 0.62,
      );
      page.rotation.set(0, fan * (n - 2.5) * 0.07, fan * (n - 2.5) * 0.015);
      if (n === HIGHLIGHT) {
        // Page 4 comes out in front of the whole fan and turns to face the viewer.
        const front = -0.16 + (PAGES - 1) * (0.024 + fan * 0.62) + 0.8;
        page.position.x += (1.1 - page.position.x) * lift;
        page.position.y += lift * 0.4;
        page.position.z += (front - page.position.z) * lift;
        page.rotation.y += (0.5 - page.rotation.y) * lift;
        page.rotation.z *= 1 - lift;
      }
    });
    glowMat.opacity = lit * (0.2 + (reduced ? 0 : Math.sin(time * 3) * 0.06));
  };
  pose({ open: 0, fan: 0, lift: 0, glow: 0, time: 0, reduced: true });
  return { group, anchor, pose };
}
