/**
 * Small WebGL2 helpers for the fibre film (D-031): programs, render targets and the camera matrix. No library: the
 * film needs a few draw calls, and this keeps it a few kilobytes.
 */

export type Uniform = number | readonly number[] | Float32Array;
export type Uniforms = Record<string, Uniform>;

export interface Program {
  gl: WebGL2RenderingContext;
  handle: WebGLProgram;
  set(values: Uniforms): void;
}

function shader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error('shader');
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    throw new Error(`shader: ${gl.getShaderInfoLog(s) ?? ''}`);
  }
  return s;
}

export function program(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const handle = gl.createProgram();
  if (!handle) throw new Error('program');
  gl.attachShader(handle, shader(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(handle, shader(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`link: ${gl.getProgramInfoLog(handle) ?? ''}`);
  }
  const where = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!where.has(name)) where.set(name, gl.getUniformLocation(handle, name));
    return where.get(name) ?? null;
  };
  return {
    gl,
    handle,
    set(values) {
      for (const [name, v] of Object.entries(values)) {
        const loc = at(name);
        if (!loc) continue;
        if (typeof v === 'number') gl.uniform1f(loc, v);
        else if (v.length === 16 && name === 'uVP') gl.uniformMatrix4fv(loc, false, v as Float32Array);
        else if (v.length === 2) gl.uniform2fv(loc, v as number[]);
        else if (v.length === 3 || v.length === 48) gl.uniform3fv(loc, v as number[]);
      }
    },
  };
}

export interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

/** A texture to draw into. Half-float when the browser can render to it, so bright overlaps do not clip. */
export function target(gl: WebGL2RenderingContext, w: number, h: number, float: boolean): Target {
  const tex = gl.createTexture();
  const fb = gl.createFramebuffer();
  if (!tex || !fb) throw new Error('target');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fb, tex, w, h };
}

export function dropTarget(gl: WebGL2RenderingContext, t: Target | null): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fb);
  gl.deleteTexture(t.tex);
}

/** The camera: 30° tall view from z = 6 towards the origin, so the z = 0 plane spans ±HW × ±HH. */
export const CAMERA_Z = 6;
export const FOV = (30 * Math.PI) / 180;

export function viewProjection(aspect: number, camX = 0, camY = 0): Float32Array {
  const f = 1 / Math.tan(FOV / 2);
  const near = 0.05;
  const far = 60;
  const nf = 1 / (near - far);
  // Perspective × translate(-cam): written out, since it is the only matrix the film needs.
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    (-camX * f) / aspect,
    -camY * f,
    (far + near) * nf * -CAMERA_Z + 2 * far * near * nf,
    CAMERA_Z,
  ]);
}

/** Hex colour to linear light (each channel squared), as the shaders add light in linear space. */
export function linear(hex: number): [number, number, number] {
  const c = (shift: number) => ((hex >> shift) & 255) / 255;
  return [c(16) ** 2, c(8) ** 2, c(0) ** 2];
}
