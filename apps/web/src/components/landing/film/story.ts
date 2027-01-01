import { clamp } from '@/lib/motion';
import { linear, type Uniforms } from './gl';
import { ROUTE, T } from './tracks';

/**
 * What the fibres do at each point of the film (D-031), as keyframe tracks of the scroll value `p` (0..1) plus a
 * short intro on load, timed in seconds. The beats match the text blocks in lib/film.ts:
 *
 *   watch  a fan of light streams in from the right and ends in a ragged wall of beads: every listing, filtered
 *   read   one bright line passes the wall and splits into a brush: one tender opened into its facts
 *   score  the strands twist into an hourglass: the facts weighed into one number
 *   alert  the hourglass becomes a tube that flies past the lens and opens into an iris; the dashboard rises from it
 *
 * Every value is a monotone curve through its keys, so nothing overshoots and scrolling back plays it in reverse.
 */

export interface Draw {
  kind: 'strand' | 'bead';
  /** Instances (strands) or points (beads) to draw. */
  count: number;
  u: Uniforms;
}

export interface View {
  /** Half the width and height of the z = 0 plane in world units. */
  hw: number;
  hh: number;
  /** Tall screens: the fibres keep to the upper half, the text sits below. */
  portrait: boolean;
  /** Narrow screens draw fewer strands. */
  lite: boolean;
}

export const STAGE = linear(0x05060e);
const HI = linear(0xf1f3ff);
const MID = linear(0x7188ff);
const DEEP = linear(0x2c36a6);
const WARM = linear(0xffd89a);
const palette = { uHi: HI, uMid: MID, uDeep: DEEP, uCore: 0.9 };

/** The per-frame draws: which fibres, with which numbers, at scroll `p` and `time` seconds after the start. */
export function frame(p: number, time: number, v: View): Draw[] {
  const { hw, hh } = v;
  const wx = (sx: number, depth = 0) => (sx - 0.5) * 2 * hw * ((6 - depth) / 6);
  const wy = (sy: number, depth = 0) => (0.5 - sy) * 2 * hh * ((6 - depth) / 6);
  const many = v.lite ? 0.62 : 1;
  const tall = v.portrait ? 1.5 : 1;
  const midY = v.portrait ? 0.34 : 0.5;
  const s = hh / 1.6;
  const draws: Draw[] = [];

  // Watch: the hero fan and its wall of beads.
  const dolly = T.dolly(p);
  const thin = T.thin(p);
  const away = T.heroAway(p);
  const settle = T.settle(time);
  const heroN = Math.round(300 * many);
  const hero: Uniforms = {
    ...palette,
    uSalt: 0,
    uMode: 0,
    uN: heroN,
    uOrigin: [wx(1.0, dolly) + away * hw * 0.8, wy((v.portrait ? 0.36 : 0.55) + T.drop(p), dolly), dolly],
    uBase: Math.PI,
    uLen: 2.1 * hw * tall,
    uSpread: 2.05 * (v.portrait ? 0.85 : 1) * (1 - 0.62 * thin),
    uDroop: 0.15,
    uWave: T.heroWave(p),
    uCurl: T.heroCurl(p),
    uReveal: T.heroReveal(time),
    uAz: 1.4,
    uWallX: wx(T.wallS(p), dolly),
    uWallDim: 1 - 0.86 * settle,
    uWallSoft: 0.03 * hw,
    uCount: T.heroCount(time) * (1 - 0.7 * thin),
    uAlpha: 0.42 * (1 - 0.45 * T.readDim(p)) * (1 - 0.25 * thin) * (1 - away),
    uWidth: 1.5,
    uFocus: 6 - dolly * 0.9,
    uDof: 2,
  };
  if (away < 1) {
    draws.push({ kind: 'strand', count: heroN, u: hero });
    const lit = settle * (0.55 + 0.65 * T.pushLit(p)) * T.heroBeads(p) * (1 - away);
    if (lit > 0.001) draws.push({ kind: 'bead', count: heroN, u: { ...hero, uBeadMode: 0, uBeadAlpha: lit } });
  }
  const bokeh = T.bokehIn(time) * T.bokehOut(p);
  if (bokeh > 0.001) {
    draws.push({
      kind: 'bead',
      count: 18,
      u: { ...palette, uSalt: 0.9, uBeadMode: 1, uBeadAlpha: bokeh * 0.5, uDrift: p * 2 },
    });
  }

  // Read: a line to the node, then the brush; later the brush opens and hands over to the beam at its own wall.
  const nodeX = T.nodeX(p);
  const nodeY = midY + (0.18 - midY) * T.nodeY(p);
  const node: [number, number, number] = [wx(nodeX), wy(nodeY), 0];
  const lineReveal = T.lineReveal(p);
  const brushFade = T.brushFade(p);
  if (lineReveal > 0 && brushFade > 0 && nodeX < 1.02) {
    draws.push({
      kind: 'strand',
      count: 18,
      u: {
        ...palette,
        uSalt: 0.2,
        uMode: 0,
        uN: 18,
        uOrigin: [wx(1.04), wy(nodeY), 0],
        uBase: Math.PI,
        uLen: Math.max(0.001, (wx(1.04) - wx(nodeX)) / 0.9),
        uSpread: 0.02,
        uDroop: 0,
        uWave: 0.12,
        uCurl: 0,
        uReveal: lineReveal,
        uAz: 0.06,
        uWallDim: 1,
        uCount: 1,
        uAlpha: 0.55 * brushFade,
        uWidth: 1.1,
        uFocus: 6,
        uDof: 0,
      },
    });
  }
  const nodeOn = T.nodeOn(p);
  if (nodeOn > 0.001) {
    draws.push({
      kind: 'bead',
      count: 1,
      u: { ...palette, uBeadMode: 2, uNode: node, uNodeSize: 34, uBeadAlpha: nodeOn },
    });
  }
  const brushReveal = T.brushReveal(p);
  if (brushReveal > 0 && brushFade > 0) {
    const brushN = Math.round(460 * many);
    const w2 = T.w2On(p);
    const brush: Uniforms = {
      ...palette,
      uSalt: 0.4,
      uMode: 0,
      uN: brushN,
      uOrigin: node,
      uBase: Math.PI + T.brushBase(p),
      uLen: 1.3 * hw * tall,
      uSpread: T.brushSpread(p) * (v.portrait ? 0.85 : 1),
      uDroop: T.brushDroop(p),
      uWave: 0.8,
      uCurl: 0.2,
      uReveal: brushReveal,
      uAz: 0.9,
      uWallX: wx(T.w2X(p)),
      uWallDim: 1 - 0.8 * w2,
      uWallSoft: (0.6 - 0.55 * w2) * hw * 0.3,
      uCount: 1,
      uAlpha: 0.36 * brushFade,
      uWidth: T.brushWidth(p),
      uFocus: 6 + T.brushFocus(p),
      uDof: 2,
    };
    draws.push({ kind: 'strand', count: brushN, u: brush });
    const beads = T.w2Beads(p) * brushFade;
    if (beads > 0.001) draws.push({ kind: 'bead', count: brushN, u: { ...brush, uBeadMode: 0, uBeadAlpha: beads } });
  }

  // Score and alert: one bundle that is a horn, then an hourglass, then a thin tube on a route past the lens.
  const beamReveal = T.beamReveal(p);
  const beamFade = T.beamFade(p);
  if (beamReveal > 0 && beamFade > 0) {
    const ruled = T.ruled(p);
    const collapse = T.collapse(p);
    const alpha = T.roll(p) + Math.PI;
    const dir: [number, number] = [Math.cos(alpha), Math.sin(alpha)];
    const anchor: [number, number] = [wx(T.anchorX(p)), wy(midY)];
    const hornHalf = 0.55 * hw * (v.portrait ? 1.3 : 1);
    const glassHalf = 0.34 * hh * (v.portrait ? 0.56 : 1);
    const half = hornHalf + (glassHalf - hornHalf) * ruled;
    const hornMid: [number, number] = [anchor[0] + dir[0] * hornHalf, anchor[1] + dir[1] * hornHalf];
    const glassMid: [number, number] = [wx(0.5), wy(v.portrait ? 0.21 : 0.29)];
    const mid = [0, 1].map((i) => hornMid[i]! + (glassMid[i]! - hornMid[i]!) * ruled) as [number, number];
    const lean = 0.35 * ruled;
    const ringR = 0.3 * hh * (v.portrait ? 0.75 : 1) * (T.ring(p) / 1.35);
    const thinR = 0.03 * s;
    const end = (r: number) => r + (thinR - r) * collapse;
    const route = new Float32Array(48);
    ROUTE.forEach(([x, y, z], i) => route.set([wx(x), wy(y), z], i * 3));
    draws.push({
      kind: 'strand',
      count: Math.round(250 * many),
      u: {
        ...palette,
        uSalt: 0.6,
        uMode: 1,
        uN: Math.round(250 * many),
        uA: [mid[0] - dir[0] * half, mid[1] - dir[1] * half, lean],
        uB: [mid[0] + dir[0] * half, mid[1] + dir[1] * half, -lean],
        uRad: [
          end(0.04 * s + (ringR - 0.04 * s) * ruled),
          0.4 * s + (0.05 * s - 0.4 * s) * collapse,
          end(0.09 * s + (ringR - 0.09 * s) * ruled),
        ],
        uTwist: T.twist(p),
        uRuled: ruled,
        uSpin: time * 0.12 - T.roll(p) * 0.5,
        uSnap: ruled,
        uSatin: collapse,
        uPath: T.path(p),
        uPts: route,
        uPathScale: T.pathScale(p),
        uPathOff: [T.pathX(p) * hw * -0.5, -T.pathX(p) * hh * 0.3, T.pathZ(p)],
        uPathTilt: T.pathTilt(p),
        uWave: 1 - collapse,
        uReveal: beamReveal,
        uCount: 1,
        uAlpha: 0.5 * beamFade * (0.35 + 0.65 * clamp(beamReveal * 2)),
        uWidth: 1.6 + 0.7 * ruled * (1 - collapse),
        uFocus: 6 + T.soft(p),
        uDof: 2,
      },
    });
  }

  const irisOn = T.irisOn(p);
  if (irisOn > 0.001) {
    const irisN = Math.round(720 * many);
    const sc = s * (v.portrait ? 0.7 : 1);
    draws.push({
      kind: 'strand',
      count: irisN,
      u: {
        ...palette,
        uMid: [MID[0] * 0.8 + WARM[0] * 0.2, MID[1] * 0.8 + WARM[1] * 0.2, MID[2] * 0.8 + WARM[2] * 0.2],
        uSalt: 0.8,
        uMode: 2,
        uN: irisN,
        uC: [0, wy(0.5 + ((v.portrait ? 0.3 : 0.37) - 0.5) * T.irisY(p)), 0],
        uIris: [T.irisIn(p) * sc, T.irisOut(p) * sc],
        uTilt: T.irisTilt(p),
        uCount: 1,
        uAlpha: 0.42 * irisOn,
        uWidth: 1.3,
        uFocus: 6,
        uDof: 1,
      },
    });
  }
  return draws;
}
