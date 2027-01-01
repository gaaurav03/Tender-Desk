import { curve, type Key } from '@/lib/motion';

/**
 * The fibre film's keyframe tracks (D-031): one monotone curve per value, of the scroll value `p` (0..1), except the
 * intro's, which are of seconds since the film started. story.ts reads them to build each frame.
 */

const k = (list: readonly Key[]) => curve(list);

// One track per line, so the timeline reads down the page like a cue sheet.
// prettier-ignore
export const T = {
  // The intro, in seconds after the film starts.
  heroReveal: k([[0.2, 0], [0.4, 0.26], [0.6, 0.43], [1.0, 0.72], [1.5, 0.9], [2.1, 1]]),
  heroCount: k([[0.3, 0.3], [2.0, 1]]),
  settle: k([[1.9, 0], [3.0, 1]]),
  bokehIn: k([[0.9, 0], [1.8, 1]]),
  // Watch: push into the fan, its wall close to the lens.
  dolly: k([[0.03, 0], [0.06, 0.5], [0.09, 1.9], [0.12, 2.6], [0.17, 2.9]]),
  drop: k([[0.03, 0], [0.12, 0.22]]),
  heroWave: k([[0.03, 0.45], [0.1, 1.25]]),
  heroCurl: k([[0.03, 0], [0.1, 0.35]]),
  wallS: k([[0, 0.47], [0.03, 0.48], [0.12, 0.53], [0.3, 0.55]]),
  pushLit: k([[0.03, 0], [0.05, 1]]),
  thin: k([[0.36, 0], [0.46, 1]]),
  heroBeads: k([[0.37, 1], [0.44, 0]]),
  heroAway: k([[0.44, 0], [0.56, 1]]),
  bokehOut: k([[0.02, 1], [0.08, 0]]),
  // Read: the line, the node and the brush.
  lineReveal: k([[0.12, 0], [0.17, 1]]),
  nodeOn: k([[0.14, 0], [0.165, 1], [0.46, 1], [0.5, 0]]),
  nodeX: k([[0.36, 0.66], [0.5, 1.08]]),
  readDim: k([[0.12, 0], [0.2, 1]]),
  nodeY: k([[0.36, 0], [0.5, 1]]),
  brushReveal: k([[0.16, 0], [0.17, 0.2], [0.185, 0.38], [0.2, 0.52], [0.22, 0.68], [0.245, 0.86], [0.27, 1]]),
  brushSpread: k([[0.36, 1.0], [0.42, 1.8], [0.5, 2.2]]),
  brushDroop: k([[0.36, 2.2], [0.4, 0.9], [0.44, 0.2], [0.5, 0.1]]),
  brushBase: k([[0.36, 0], [0.5, 0.55]]),
  brushWidth: k([[0.36, 2.5], [0.44, 1.7]]),
  brushFocus: k([[0.36, 2.8], [0.44, 0]]),
  w2On: k([[0.44, 0], [0.455, 1]]),
  w2X: k([[0.44, 0.38], [0.455, 0.49], [0.47, 0.52], [0.5, 0.58], [0.53, 0.62], [0.58, 0.7]]),
  w2Beads: k([[0.445, 0], [0.46, 1], [0.52, 1], [0.56, 0]]),
  brushFade: k([[0.54, 1], [0.62, 0]]),
  // Score: the beam, its twist and the hourglass.
  beamReveal: k([[0.47, 0], [0.49, 0.2], [0.51, 0.45], [0.53, 0.8], [0.55, 1]]),
  anchorX: k([[0.47, 0.52], [0.5, 0.58], [0.53, 0.62], [0.56, 0.66], [0.6, 0.5]]),
  roll: k([[0.47, 0], [0.56, -0.35], [0.575, -0.55], [0.59, -0.95], [0.61, -1.35], [0.64, -Math.PI / 2]]),
  ruled: k([[0.565, 0], [0.64, 1]]),
  twist: k([[0.565, 0.6], [0.64, 2.75]]),
  ring: k([[0.6, 1.0], [0.67, 1.35]]),
  soft: k([[0.57, 0], [0.59, 4], [0.61, 0]]),
  collapse: k([[0.74, 0], [0.78, 1]]),
  // Alert: the tube flies past and the iris opens.
  path: k([[0.775, 0], [0.815, 1]]),
  pathScale: k([[0.775, 0.7], [0.8, 0.82], [0.82, 0.98], [0.84, 1.08], [0.86, 1.22], [0.875, 1.5], [0.895, 1.9]]),
  pathZ: k([[0.775, 0], [0.8, 0.6], [0.82, 0.9], [0.845, 1.4], [0.87, 3.0], [0.895, 4.4]]),
  pathX: k([[0.775, 0], [0.895, 0.7]]),
  pathTilt: k([[0.775, 0], [0.895, 0.9]]),
  beamFade: k([[0.885, 1], [0.905, 0]]),
  irisOn: k([[0.885, 0], [0.9, 1]]),
  irisIn: k([[0.89, 0.03], [0.905, 0.04], [0.925, 0.09], [0.945, 0.16], [0.97, 0.32]]),
  irisOut: k([[0.89, 0.05], [0.905, 0.09], [0.925, 0.19], [0.945, 0.4], [0.97, 0.78]]),
  irisTilt: k([[0.89, 0.8], [0.97, 0.5]]),
  irisY: k([[0.89, 0], [0.97, 1]]),
};

/** The tube's route across the screen (x, y as screen fractions; z in world units): in low left, a loop, out right. */
export const ROUTE: readonly [number, number, number][] = [
  [-0.2, 0.86, 0.2],
  [0.02, 0.8, 0.1],
  [0.18, 0.7, 0],
  [0.28, 0.56, -0.2],
  [0.31, 0.4, -0.3],
  [0.38, 0.26, -0.2],
  [0.5, 0.2, 0],
  [0.6, 0.28, 0.2],
  [0.62, 0.42, 0.3],
  [0.54, 0.52, 0.2],
  [0.44, 0.48, 0],
  [0.44, 0.36, -0.2],
  [0.56, 0.3, -0.1],
  [0.72, 0.42, 0.1],
  [0.9, 0.6, 0.2],
  [1.25, 0.66, 0.3],
];
