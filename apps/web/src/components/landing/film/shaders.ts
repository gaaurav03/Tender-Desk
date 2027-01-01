/**
 * The fibre film's shaders (D-031), WebGL2 / GLSL ES 3.00. Every fibre is one instanced ribbon whose centre-line is
 * worked out here, on the graphics card, from two random seeds and a few numbers the story sets per frame. Three
 * shapes share the code: a fan (strands flaring from one point), a bundle (a horn, an hourglass or a tube along a
 * path) and an iris (short rays around a centre). Light adds up, then a blur gives the glow (see engine.ts).
 */

/** The fan's path, shared by the ribbons and by the beads that sit where fan strands cross a "wall". */
const FAN = /* glsl */ `
const float TAU = 6.2831853;
uniform float uTime, uN, uCount, uSalt, uHW;
uniform vec3 uOrigin;
uniform float uBase, uLen, uSpread, uDroop, uWave, uCurl, uReveal, uAz;
uniform float uWallX, uWallDim, uWallSoft;
vec4 A;
vec4 B;

void salt(vec4 a, vec4 b) {
  A = fract(a + uSalt * vec4(0.131, 0.377, 0.593, 0.719));
  B = fract(b + uSalt * vec4(0.283, 0.457, 0.811, 0.173));
}

// More strands towards the outer bands, and about half of them gathered into seven loose layers.
float fanAngle() {
  float r = A.x * 2.0 - 1.0;
  float ang = sign(r) * pow(abs(r), 0.62);
  if (A.y < 0.55) ang = (floor((ang * 0.5 + 0.5) * 6.0 + 0.5) / 6.0) * 2.0 - 1.0 + (B.x - 0.5) * 0.08;
  return ang * uSpread * 0.5;
}

// The strand's heading at arc length u (0..1): an early bend to its own angle, a travelling wave, some curl and a
// droop that never goes past straight down. Strands keep flowing even when the page is still.
float heading(float u, float ang) {
  float q = u / mix(0.08, 0.3, A.z);
  float bend = mix(1.0 - exp(-q), 1.0 - exp(-q * q), B.y);
  float curl = uCurl * u * ang * 0.55 * A.w;
  float amp = mix(0.06, 0.2, B.w) * uWave;
  float wave = amp * sin(u * uLen * mix(1.6, 3.6, B.z) + A.w * TAU - uTime * mix(0.5, 1.3, B.x) * 1.4);
  float th = uBase + ang * bend + curl + wave * smoothstep(0.0, 0.35, u) + uDroop * u * (2.0 - u) * 0.75;
  return min(th, 4.76);
}

float fanLength() { return uLen * mix(0.72, 1.05, B.x); }
float fanAz() { return (A.z - 0.5) * uAz; }

vec3 fanLift() {
  // About one strand in thirty passes close to the lens and blurs out softly.
  return B.y < 0.035 ? vec3(0.0, 0.0, mix(2.0, 3.4, B.z)) : vec3(0.0, 0.0, (B.z - 0.5) * 0.5);
}

vec3 fanPoint(float u, out vec3 tang) {
  float ang = fanAngle();
  float az = fanAz();
  vec2 p = vec2(0.0);
  float h = u / 20.0;
  for (int i = 0; i < 20; i++) {
    float th = heading((float(i) + 0.5) * h, ang);
    p += vec2(cos(th), sin(th)) * h;
  }
  float th = heading(u, ang);
  float ca = cos(az);
  float sa = sin(az);
  tang = vec3(cos(th) * ca, sin(th), cos(th) * sa);
  return uOrigin + fanLift() + vec3(p.x * ca, p.y, p.x * sa) * fanLength();
}

// Each strand meets the wall at its own x, so the wall is a ragged edge made of the strands' own endings.
float wallAt() { return uWallX + (B.z - 0.5) * 0.035 * 2.0 * uHW; }
`;

export const STRAND_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aStrip;
layout(location = 1) in vec4 aA;
layout(location = 2) in vec4 aB;
uniform mat4 uVP;
uniform vec2 uRes;
uniform float uPx, uMode;
uniform vec3 uA, uB, uRad;
uniform float uTwist, uRuled, uSpin, uSnap, uSatin, uPath, uPathScale, uPathTilt;
uniform vec3 uPathOff;
uniform vec3 uPts[16];
uniform vec3 uC;
uniform vec2 uIris;
uniform float uTilt;
uniform float uWidth, uAlpha, uFocus, uDof;
out vec2 vUv;
out float vA;
out float vHot;
${FAN}

void catmull(float t, out vec3 c, out vec3 d) {
  float s = clamp(t, 0.0, 1.0) * 15.0;
  int i = min(int(floor(s)), 14);
  float f = s - float(i);
  vec3 p0 = uPts[max(i - 1, 0)];
  vec3 p1 = uPts[i];
  vec3 p2 = uPts[i + 1];
  vec3 p3 = uPts[min(i + 2, 15)];
  float f2 = f * f;
  float f3 = f2 * f;
  c = 0.5 * (2.0 * p1 + (p2 - p0) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f2 + (3.0 * p1 - p0 - 3.0 * p2 + p3) * f3);
  d = 0.5 * ((p2 - p0) + 2.0 * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f + 3.0 * (3.0 * p1 - p0 - 3.0 * p2 + p3) * f2);
}

vec3 pathMove(vec3 p) {
  p *= uPathScale;
  float c = cos(uPathTilt);
  float s = sin(uPathTilt);
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c) + uPathOff;
}

float phiOf() {
  float phi = mix(A.x * TAU, floor(A.x * 72.0) / 72.0 * TAU, uSnap);
  return phi + uSpin;
}

// A horn (strands round a bulging axis, twisting), a ruled hourglass (straight strands between two rings whose ends
// are turned against each other) and a tube along a path, blended by uRuled and uPath.
vec3 bundleAt(float t) {
  float phi = phiOf();
  vec3 ax = uB - uA;
  vec3 T = normalize(ax);
  vec3 N = normalize(vec3(-T.y, T.x, 0.0) + vec3(0.0, 0.0, 1e-5));
  vec3 Bn = cross(T, N);
  float jit = mix(0.86, 1.1, B.x);
  float r = mix(mix(uRad.x, uRad.y, t), mix(uRad.y, uRad.z, t), t) * jit;
  float wob = 1.0 + 0.06 * sin(t * 11.0 + A.w * TAU - uTime * 1.3) * uWave;
  float ph = phi + uTwist * t;
  vec3 horn = uA + ax * t + (N * cos(ph) + Bn * sin(ph)) * r * wob;
  vec3 e0 = N * cos(phi) + Bn * sin(phi);
  vec3 e1 = N * cos(phi + uTwist) + Bn * sin(phi + uTwist);
  vec3 ruled = mix(uA + e0 * uRad.x * jit, uB + e1 * uRad.z * jit, t);
  vec3 P = mix(horn, ruled, uRuled);
  if (uPath > 0.001) {
    vec3 c;
    vec3 d;
    catmull(t, c, d);
    vec3 Tp = normalize(d + vec3(1e-5));
    vec3 Np = normalize(cross(Tp, vec3(0.0, 0.0, 1.0)) + vec3(1e-5, 0.0, 0.0));
    vec3 Bp = cross(Tp, Np);
    float br = phi + t * 9.0;
    vec3 tube = c + (Np * cos(br) + Bp * sin(br)) * uRad.y * jit;
    P = mix(P, pathMove(tube), uPath);
  }
  return P;
}

vec3 irisAt(float t) {
  float phi = (float(gl_InstanceID) + A.x * 0.8) / uN * TAU;
  float r = mix(uIris.x * mix(0.9, 1.1, B.y), uIris.y * mix(0.86, 1.1, B.x), t);
  vec3 p = vec3(cos(phi) * r, sin(phi) * r, r * 0.4);
  float c = cos(uTilt);
  float s = sin(uTilt);
  return uC + vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}

void main() {
  salt(aA, aB);
  float t = aStrip.x;
  float shown = float(gl_InstanceID) < uN * uCount ? 1.0 : 0.0;
  float bright = mix(0.55, 1.35, fract(A.x * 7.13 + B.z * 3.1));
  vec3 P;
  vec3 T;
  float hot;
  float ends;
  if (uMode < 0.5) {
    float u = t * uReveal;
    P = fanPoint(u, T);
    hot = 1.0 - smoothstep(0.0, 0.3, u);
    ends = 1.0 - smoothstep(0.93, 1.0, t);
    float wall = smoothstep(wallAt() - uWallSoft, wallAt() + uWallSoft, P.x);
    bright *= mix(uWallDim, 1.0, wall);
  } else if (uMode < 1.5) {
    float tt = t * uReveal;
    P = bundleAt(tt);
    T = bundleAt(tt + 0.004) - P;
    hot = (1.0 - smoothstep(0.0, 0.3, tt)) * (1.0 - uRuled);
    ends = (1.0 - smoothstep(0.9, 1.0, t)) * smoothstep(0.0, 0.03, tt + uRuled * 0.03);
    ends *= mix(1.0, smoothstep(0.0, 0.1, t), uPath);
    float side = cos(phiOf() + uTwist * tt);
    bright *= mix(1.0, mix(1.5, 0.12, side * side), uSatin);
  } else {
    P = irisAt(t);
    T = irisAt(t + 0.01) - P;
    hot = 1.0 - t;
    bright *= mix(1.1, 0.7, t);
    ends = 1.0 - smoothstep(0.75, 1.0, t);
  }
  vec4 c0 = uVP * vec4(P, 1.0);
  vec4 c1 = uVP * vec4(P + normalize(T + vec3(1e-6)) * 0.01, 1.0);
  float w = c0.w;
  if (w < 0.08 || c1.w < 0.08) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vA = 0.0;
    vUv = vec2(0.0);
    vHot = 0.0;
    return;
  }
  vec2 half_res = uRes * 0.5;
  vec2 s0 = c0.xy / c0.w * half_res;
  vec2 s1 = c1.xy / c1.w * half_res;
  vec2 d = s1 - s0;
  d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  // Thickness shrinks with distance; out-of-focus strands get wide and faint, with the same light in them.
  float core = uWidth * uPx * (6.0 / w) * (0.55 + 0.9 * B.w);
  float blur = abs(w - uFocus) * uDof * uPx;
  float width = max(core + blur, 1.3 * uPx);
  gl_Position = vec4((s0 + n * aStrip.y * width * 0.5) / half_res * w, c0.z, w);
  vUv = vec2(aStrip.y, t);
  vA = uAlpha * bright * ends * shown * (core / width);
  vHot = hot;
}
`;

export const STRAND_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
in float vA;
in float vHot;
uniform vec3 uHi, uMid, uDeep;
uniform float uCore;
out vec4 o;
void main() {
  float x = vUv.x;
  float body = exp(-x * x * 3.0);
  float core = exp(-x * x * 16.0);
  vec3 col = mix(uMid, uDeep, smoothstep(0.3, 1.0, vUv.y));
  col = mix(col, uHi, vHot * 0.8);
  o = vec4((col * body + uHi * core * uCore) * vA, 1.0);
}
`;

/** Beads: glowing dots on the wall where fan strands end (mode 0), drifting bokeh (1), and the node (2). */
export const BEAD_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 1) in vec4 aA;
layout(location = 2) in vec4 aB;
uniform mat4 uVP;
uniform float uPx, uBeadMode, uBeadAlpha, uHH, uMaxPoint, uNodeSize, uDrift;
uniform vec3 uNode;
out float vA;
out float vDisc;
${FAN}

void hide() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 0.0;
  vA = 0.0;
  vDisc = 0.0;
}

void main() {
  salt(aA, aB);
  float id = float(gl_VertexID);
  vec3 P;
  float size;
  float bright = mix(0.7, 1.9, fract(B.x * 5.7 + A.y * 2.3));
  vDisc = 0.0;
  if (uBeadMode < 0.5) {
    if (id >= uN * uCount) { hide(); return; }
    float ang = fanAngle();
    float az = fanAz();
    float ca = cos(az);
    float sa = sin(az);
    float L = fanLength();
    vec3 base = uOrigin + fanLift();
    bool onWall = fract(A.x * 13.7 + B.y * 5.3) < 0.62;
    float target = onWall ? wallAt() - 0.008 : -1e9;
    float stopAt = onWall ? uReveal : uReveal * mix(0.55, 0.95, fract(B.z * 9.1));
    vec2 p = vec2(0.0);
    vec3 last = base;
    bool found = false;
    float h = stopAt / 28.0;
    for (int i = 0; i < 28; i++) {
      float th = heading((float(i) + 0.5) * h, ang);
      p += vec2(cos(th), sin(th)) * h;
      vec3 q = base + vec3(p.x * ca, p.y, p.x * sa) * L;
      if (onWall && q.x <= target) {
        float f = (last.x - target) / max(last.x - q.x, 1e-5);
        P = mix(last, q, f);
        found = true;
        break;
      }
      last = q;
    }
    if (!onWall) {
      P = last;
      found = true;
      bright *= 0.55 + 0.45 * sin(uTime * mix(1.5, 4.0, A.z) + A.w * TAU);
    }
    if (!found) { hide(); return; }
    size = 3.0 + A.w * A.w * 10.0;
    if (fract(B.w * 17.3) < 0.07) {
      size *= 7.0;
      vDisc = 1.0;
      bright = 0.16;
    }
  } else if (uBeadMode < 1.5) {
    float x = fract(A.x - uTime * mix(0.004, 0.012, A.z)) * 2.6 - 1.3;
    float y = (A.y * 2.0 - 1.0) * uHH + sin(uTime * 0.3 + A.w * TAU) * 0.08 + uDrift * (A.z - 0.3);
    P = vec3(x * uHW * 1.2, y, mix(-1.5, 1.8, A.z));
    size = 10.0 + A.w * A.w * 150.0;
    vDisc = 1.0;
    bright = 0.42;
  } else {
    if (id > 0.5) { hide(); return; }
    P = uNode;
    size = uNodeSize;
    bright = 2.2;
  }
  vec4 c = uVP * vec4(P, 1.0);
  if (c.w < 0.1) { hide(); return; }
  float scale = uBeadMode > 0.5 ? 1.0 : 6.0 / c.w;
  float cap = vDisc > 0.5 ? 110.0 : 13.0;
  gl_Position = c;
  gl_PointSize = min(min(size * scale, uBeadMode > 1.5 ? 200.0 : cap) * uPx, uMaxPoint);
  vA = bright * uBeadAlpha;
}
`;

export const BEAD_FS = /* glsl */ `#version 300 es
precision highp float;
in float vA;
in float vDisc;
uniform vec3 uHi, uMid;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(q, q);
  if (d2 > 1.0) discard;
  float glow = exp(-d2 * 5.0);
  float disc = smoothstep(1.0, 0.55, sqrt(d2)) * 0.55 + glow * 0.45;
  float a = mix(glow, disc, vDisc);
  vec3 col = mix(uMid, uHi, exp(-d2 * 9.0) * (1.0 - vDisc * 0.6));
  o = vec4(col * a * vA, 1.0);
}
`;

/** A triangle that covers the screen, for the blur and the final picture. */
export const SCREEN_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** A 9-tap Gaussian blur along one direction. */
export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uStep;
out vec4 o;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.2270270;
  c += (texture(uTex, vUv + uStep).rgb + texture(uTex, vUv - uStep).rgb) * 0.1945946;
  c += (texture(uTex, vUv + 2.0 * uStep).rgb + texture(uTex, vUv - 2.0 * uStep).rgb) * 0.1216216;
  c += (texture(uTex, vUv + 3.0 * uStep).rgb + texture(uTex, vUv - 3.0 * uStep).rgb) * 0.0540541;
  c += (texture(uTex, vUv + 4.0 * uStep).rgb + texture(uTex, vUv - 4.0 * uStep).rgb) * 0.0162162;
  o = vec4(c, 1.0);
}
`;

/**
 * The final picture: the sharp light plus two blurred copies for the glow, through a soft curve so bright overlaps
 * bloom to white instead of clipping, over the stage colour; then a vignette and a little film grain.
 */
export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSharp, uB4, uB8;
uniform vec3 uStage;
uniform float uTime, uGlow;
out vec4 o;
void main() {
  vec3 c = texture(uSharp, vUv).rgb + (texture(uB4, vUv).rgb * 0.3 + texture(uB8, vUv).rgb * 0.42) * uGlow;
  vec3 tone = 1.0 - exp(-c * 0.95);
  vec3 col = uStage + tone * (1.0 - uStage);
  vec2 q = vUv - 0.5;
  col *= 1.0 - dot(q, q) * 0.5;
  col = sqrt(max(col, 0.0));
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 7.0) * 97.0, vec2(12.9898, 78.233))) * 43758.5453);
  o = vec4(col + (g - 0.5) * 0.02, 1.0);
}
`;
