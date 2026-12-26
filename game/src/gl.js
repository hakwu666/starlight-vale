// gl.js — Starlight Vale renderer: hemisphere lambert + wrap diffuse,
// PCF shadow map, sun specular, height fog and a gentle grade, in one
// shader. Static vale geometry is merged; moving things draw per-object.

import { WORLD, WATER_Y, ROAD, groundHeight, terrainColor, scatterWorld, landmark } from "./world.js";

const VERT = `
attribute vec3 aPos; attribute vec3 aNorm; attribute vec3 aCol;
uniform mat4 uMVP; uniform mat4 uModel; uniform mat4 uLightMVP;
varying vec3 vCol; varying vec3 vNorm; varying vec3 vWorld; varying vec4 vLight;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  gl_Position = uMVP * world;
  vNorm = normalize(mat3(uModel) * aNorm);
  vCol = aCol;
  vLight = uLightMVP * world;
}`;
const FRAG = `
precision highp float;
varying vec3 vCol; varying vec3 vNorm; varying vec3 vWorld; varying vec4 vLight;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uFogCol;
uniform vec3 uSkyAmb; uniform vec3 uGroundAmb; uniform vec3 uCamPos;
uniform float uFogNear; uniform float uFogFar; uniform float uAlpha;
uniform float uTime; uniform float uSpec; uniform float uShadowAmt;
uniform sampler2D uShadowMap;
float unpackDepth(vec4 rgba) {
  return dot(rgba, vec4(1.0, 1.0/255.0, 1.0/65025.0, 1.0/16581375.0));
}
float shadowFactor(vec3 n, vec3 sun) {
  if (uShadowAmt < 0.01) return 1.0;
  vec3 p = vLight.xyz / vLight.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = 0.0028 + 0.0075 * (1.0 - max(dot(n, sun), 0.0));
  float texel = 1.0 / 2048.0;
  float lit = 0.0;
  for (int dx = -1; dx <= 1; dx++)
    for (int dy = -1; dy <= 1; dy++) {
      float d = unpackDepth(texture2D(uShadowMap,
        p.xy + vec2(float(dx), float(dy)) * texel));
      lit += (p.z - bias <= d) ? 1.0 : 0.0;
    }
  float edge = smoothstep(0.0, 0.06, p.x) * smoothstep(1.0, 0.94, p.x)
             * smoothstep(0.0, 0.06, p.y) * smoothstep(1.0, 0.94, p.y);
  return mix(1.0, lit / 9.0, edge * uShadowAmt);
}
void main() {
  vec3 n = normalize(vNorm);
  vec3 sun = normalize(uSunDir);
  vec3 viewDir = normalize(uCamPos - vWorld);
  // Water: ripple the normal so the sun glints and dances.
  float isWater = step(0.9, n.y) * step(vCol.r + 0.08, vCol.b) * step(vWorld.y, ${WATER_Y.toFixed(2)} + 0.35);
  if (isWater > 0.5) {
    float r1 = sin(vWorld.x * 1.35 + uTime * 1.7) + sin(vWorld.z * 1.9 - uTime * 1.3);
    float r2 = sin((vWorld.x + vWorld.z) * 0.85 - uTime * 2.1);
    n = normalize(vec3(r1 * 0.055, 1.0, r2 * 0.055));
  }
  float wrap = clamp((dot(n, sun) + 0.5) / 1.5, 0.0, 1.0);
  float diff = wrap * wrap * (3.0 - 2.0 * wrap);
  float shadow = shadowFactor(n, sun);
  vec3 hemi = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  vec3 base = min(vCol, vec3(1.0));
  vec3 emis = max(vCol - vec3(1.0), vec3(0.0));
  vec3 col = base * (hemi * 1.22 + uSunCol * diff * shadow * 1.12);
  // Sun specular (water glint, glossy paint, crystal faces)
  vec3 halfVec = normalize(sun + viewDir);
  float spec = pow(max(dot(n, halfVec), 0.0), isWater > 0.5 ? 90.0 : 42.0);
  col += uSunCol * spec * (uSpec + isWater * 0.85) * shadow;
  // Fresnel sheen on water toward the sky colour
  if (isWater > 0.5) {
    float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
    col = mix(col, uFogCol * 1.02, fres * 0.42);
  }
  col += emis * 1.35;
  // Distance fog with a low-lying haze layer
  float dist = length(uCamPos - vWorld);
  float fogF = smoothstep(uFogNear, uFogFar, dist);
  float haze = smoothstep(60.0, 190.0, dist) * smoothstep(26.0, 2.0, vWorld.y) * 0.35;
  col = mix(col, uFogCol, clamp(fogF + haze * (1.0 - fogF), 0.0, 1.0));
  // Gentle grade: exposure lift, shadow floor, saturation, highlight roll-off
  col *= 1.1;
  col += vec3(0.035, 0.04, 0.055) * (1.0 - clamp(dot(col, vec3(0.333)), 0.0, 1.0));
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, 1.18);
  col = col / (1.0 + max(col - 1.0, 0.0) * 0.55);
  gl_FragColor = vec4(col, uAlpha);
}`;

const DEPTH_VERT = `
attribute vec3 aPos;
uniform mat4 uLightMVP; uniform mat4 uModel;
void main() { gl_Position = uLightMVP * uModel * vec4(aPos, 1.0); }`;
const DEPTH_FRAG = `
precision highp float;
vec4 packDepth(float d) {
  vec4 enc = vec4(1.0, 255.0, 65025.0, 16581375.0) * d;
  enc = fract(enc);
  enc -= enc.yzww * vec4(1.0/255.0, 1.0/255.0, 1.0/255.0, 0.0);
  return enc;
}
void main() { gl_FragColor = packDepth(gl_FragCoord.z); }`;

const POINT_VERT = `
attribute vec3 aPos;
uniform mat4 uMVP; uniform float uSize; uniform float uScale;
varying float vDist;
void main() {
  vec4 clip = uMVP * vec4(aPos, 1.0);
  gl_Position = clip;
  vDist = clip.w;
  gl_PointSize = clamp(uSize * uScale / max(clip.w, 1.0), 1.0, 64.0);
}`;
const POINT_FRAG = `
precision mediump float;
uniform vec4 uColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.05, length(d));
  gl_FragColor = vec4(uColor.rgb, uColor.a * a);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(gl, vert, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(p));
  return p;
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
    if (!gl) throw new Error("WebGL unavailable");
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.depthProg = program(gl, DEPTH_VERT, DEPTH_FRAG);
    this.pointProg = program(gl, POINT_VERT, POINT_FRAG);
    this.loc = {};
    gl.useProgram(this.prog);
    for (const n of ["aPos", "aNorm", "aCol"]) this.loc[n] = gl.getAttribLocation(this.prog, n);
    for (const n of ["uMVP", "uModel", "uLightMVP", "uSunDir", "uSunCol", "uFogCol",
      "uSkyAmb", "uGroundAmb", "uCamPos", "uFogNear", "uFogFar", "uAlpha",
      "uTime", "uSpec", "uShadowAmt", "uShadowMap"])
      this.loc[n] = gl.getUniformLocation(this.prog, n);
    this.dLoc = {
      aPos: gl.getAttribLocation(this.depthProg, "aPos"),
      uLightMVP: gl.getUniformLocation(this.depthProg, "uLightMVP"),
      uModel: gl.getUniformLocation(this.depthProg, "uModel"),
    };
    this.pLoc = {
      aPos: gl.getAttribLocation(this.pointProg, "aPos"),
      uMVP: gl.getUniformLocation(this.pointProg, "uMVP"),
      uSize: gl.getUniformLocation(this.pointProg, "uSize"),
      uScale: gl.getUniformLocation(this.pointProg, "uScale"),
      uColor: gl.getUniformLocation(this.pointProg, "uColor"),
    };
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.sunDir = [0.5, 0.8, 0.35]; this.sunCol = [1, 0.97, 0.9];
    this.fogCol = [0.78, 0.86, 0.93];
    this.skyAmb = [0.42, 0.5, 0.62]; this.groundAmb = [0.34, 0.36, 0.28];
    this.fogNear = 110; this.fogFar = 380;
    this.camPos = [0, 10, 0]; this.time = 0;
    this.lightMVP = mat4.identity();
    // Shadow map: RGBA-packed depth, no extensions needed.
    this.shadowSize = 2048;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.shadowSize, this.shadowSize,
      0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D, this.shadowTex, 0);
    const depthRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16,
      this.shadowSize, this.shadowSize);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER, depthRb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.pointBuf = gl.createBuffer();
  }
  resize() {
    const c = this.gl.canvas, dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.gl.viewport(0, 0, c.width, c.height);
    this.aspect = c.width / c.height;
    this.pixelScale = c.height;
  }
  makeBuffer(mesh) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
    return { buf, count: mesh.length / 9 };
  }
  // Render casters into the shadow map, centred on the camera focus.
  beginShadow(focus, radius = 84) {
    const gl = this.gl;
    const sun = this.sunDir;
    const len = Math.hypot(...sun) || 1;
    const d = sun.map((v) => v / len);
    const eye = [focus[0] + d[0] * 190, focus[1] + d[1] * 190, focus[2] + d[2] * 190];
    const view = mat4.lookAt(eye, focus);
    const proj = mat4.ortho(-radius, radius, -radius, radius, 80, 310);
    this.lightMVP = mat4.multiply(proj, view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.depthProg);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(this.dLoc.uLightMVP, false, this.lightMVP);
  }
  drawDepth(meshBuf, model) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf.buf);
    gl.enableVertexAttribArray(this.dLoc.aPos);
    gl.vertexAttribPointer(this.dLoc.aPos, 3, gl.FLOAT, false, 36, 0);
    gl.uniformMatrix4fv(this.dLoc.uModel, false, model);
    gl.drawArrays(gl.TRIANGLES, 0, meshBuf.count);
  }
  endShadow() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.BLEND);
    this.resize();
    gl.useProgram(this.prog);
  }
  draw(meshBuf, mvp, model, alpha = 1, opts = {}) {
    const gl = this.gl, L = this.loc;
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf.buf);
    const stride = 36;
    gl.enableVertexAttribArray(L.aPos); gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(L.aNorm); gl.vertexAttribPointer(L.aNorm, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(L.aCol); gl.vertexAttribPointer(L.aCol, 3, gl.FLOAT, false, stride, 24);
    gl.uniformMatrix4fv(L.uMVP, false, mvp);
    gl.uniformMatrix4fv(L.uModel, false, model);
    gl.uniformMatrix4fv(L.uLightMVP, false, this.lightMVP);
    gl.uniform3fv(L.uSunDir, this.sunDir);
    gl.uniform3fv(L.uSunCol, this.sunCol);
    gl.uniform3fv(L.uFogCol, this.fogCol);
    gl.uniform3fv(L.uSkyAmb, this.skyAmb);
    gl.uniform3fv(L.uGroundAmb, this.groundAmb);
    gl.uniform3fv(L.uCamPos, this.camPos);
    gl.uniform1f(L.uFogNear, this.fogNear); gl.uniform1f(L.uFogFar, this.fogFar);
    gl.uniform1f(L.uAlpha, alpha);
    gl.uniform1f(L.uTime, this.time);
    gl.uniform1f(L.uSpec, opts.spec ?? 0.05);
    gl.uniform1f(L.uShadowAmt, opts.shadow ?? 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(L.uShadowMap, 0);
    if (opts.depthWrite === false) gl.depthMask(false);
    if (opts.additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, meshBuf.count);
    if (opts.depthWrite === false) gl.depthMask(true);
    if (opts.additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  drawPoints(positions, mvp, { color = [1, 0.9, 0.6, 0.8], size = 0.35, additive = true } = {}) {
    if (!positions.length) return;
    const gl = this.gl, L = this.pLoc;
    gl.useProgram(this.pointProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(L.aPos);
    gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 12, 0);
    gl.uniformMatrix4fv(L.uMVP, false, mvp);
    gl.uniform1f(L.uSize, size);
    gl.uniform1f(L.uScale, (this.pixelScale || 800) * 0.9);
    gl.uniform4fv(L.uColor, color);
    gl.depthMask(false);
    if (additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, positions.length / 3);
    gl.depthMask(true);
    if (additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  clear() {
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
}

// --- matrix helpers (column-major, like WebGL expects) ---
export const mat4 = {
  identity: () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
  multiply(a, b) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  },
  perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return [f / aspect,0,0,0, 0,f,0,0, 0,0,(far + near) * nf,-1, 0,0,2 * far * near * nf,0];
  },
  ortho(l, r, b, t, n, f) {
    return [2 / (r - l),0,0,0, 0,2 / (t - b),0,0, 0,0,-2 / (f - n),0,
      -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1];
  },
  lookAt(eye, target, up = [0, 1, 0]) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((n) => n / l); };
    const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
    let z = norm(sub(eye, target));
    if (Math.abs(z[1]) > 0.98) z = norm([z[0], 0.98, z[2]]);   // sun near overhead
    const x = norm(cross(up, z)), y = cross(z, x);
    return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
      -(x[0]*eye[0]+x[1]*eye[1]+x[2]*eye[2]),
      -(y[0]*eye[0]+y[1]*eye[1]+y[2]*eye[2]),
      -(z[0]*eye[0]+z[1]*eye[1]+z[2]*eye[2]), 1];
  },
  translate(x, y, z) { const m = mat4.identity(); m[12] = x; m[13] = y; m[14] = z; return m; },
  rotateY(a) { const c = Math.cos(a), s = Math.sin(a);
    return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; },
  rotateX(a) { const c = Math.cos(a), s = Math.sin(a);
    return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; },
  rotateZ(a) { const c = Math.cos(a), s = Math.sin(a);
    return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; },
  scale(x, y, z) { return [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1]; },
  compose(...ms) { return ms.reduce((a, b) => mat4.multiply(a, b), mat4.identity()); },
  project(mvp, p) {
    const [x, y, z] = p;
    const cx = mvp[0]*x + mvp[4]*y + mvp[8]*z + mvp[12];
    const cy = mvp[1]*x + mvp[5]*y + mvp[9]*z + mvp[13];
    const cw = mvp[3]*x + mvp[7]*y + mvp[11]*z + mvp[15];
    if (cw <= 0.1) return null;
    return [(cx / cw * 0.5 + 0.5) * innerWidth, (0.5 - cy / cw * 0.5) * innerHeight, cw];
  },
};

// --- mesh building: push triangles with flat normals into one array ---
export class MeshBuilder {
  constructor() { this.data = []; }
  tri(a, b, c, col) { this.triC(a, b, c, col, col, col); }
  triC(a, b, c, ca, cb, cc) {
    const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2];
    const vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2];
    let nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx/=l; ny/=l; nz/=l;
    const cols = [ca, cb, cc];
    [a, b, c].forEach((p, i) =>
      this.data.push(p[0], p[1], p[2], nx, ny, nz, cols[i][0], cols[i][1], cols[i][2]));
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  quadC(a, b, c, d, ca, cb, cc, cd) {
    this.triC(a, b, c, ca, cb, cc); this.triC(a, c, d, ca, cc, cd);
  }
  // axis-aligned box centred at (x,y,z), rotated about Y
  box(x, y, z, w, h, d, col, rotY = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const P = (px, py, pz) => [x + px * c + pz * s, y + py, z - px * s + pz * c];
    const hw = w/2, hh = h/2, hd = d/2;
    const v = [P(-hw,-hh,-hd),P(hw,-hh,-hd),P(hw,-hh,hd),P(-hw,-hh,hd),
               P(-hw,hh,-hd),P(hw,hh,-hd),P(hw,hh,hd),P(-hw,hh,hd)];
    this.quad(v[0],v[1],v[2],v[3],col); this.quad(v[4],v[7],v[6],v[5],col);
    this.quad(v[0],v[4],v[5],v[1],col); this.quad(v[1],v[5],v[6],v[2],col);
    this.quad(v[2],v[6],v[7],v[3],col); this.quad(v[3],v[7],v[4],v[0],col);
  }
  cone(x, y, z, r, h, col, seg = 8) {
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      this.tri([x + Math.cos(a1)*r, y, z + Math.sin(a1)*r],
               [x + Math.cos(a2)*r, y, z + Math.sin(a2)*r], [x, y + h, z], col);
    }
  }
  cylinder(x, y, z, r1, r2, h, col, seg = 10, capTop = true) {
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      const p = (a, r, yy) => [x + Math.cos(a)*r, yy, z + Math.sin(a)*r];
      this.quad(p(a1,r1,y), p(a2,r1,y), p(a2,r2,y+h), p(a1,r2,y+h), col);
      if (capTop) this.tri(p(a1,r2,y+h), p(a2,r2,y+h), [x, y+h, z], col);
    }
  }
  // gabled roof prism along local X, ridge running along Z
  roof(x, y, z, w, h, d, col, rotY = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const P = (px, py, pz) => [x + px * c + pz * s, y + py, z - px * s + pz * c];
    const hw = w/2, hd = d/2;
    const a=P(-hw,0,-hd), b=P(hw,0,-hd), cc=P(hw,0,hd), dd=P(-hw,0,hd);
    const r1=P(0,h,-hd), r2=P(0,h,hd);
    this.quad(a, r1, r2, dd, col); this.quad(b, cc, r2, r1, col);
    this.tri(a, b, r1, col); this.tri(dd, r2, cc, col);
  }
  sphere(x, y, z, r, col, seg = 8, rings = 5) {
    this.ellipsoid(x, y, z, r, r, r, col, seg, rings);
  }
  ellipsoid(x, y, z, rx, ry, rz, col, seg = 8, rings = 5) {
    for (let j = 0; j < rings; j++) {
      const t1 = j / rings * Math.PI, t2 = (j + 1) / rings * Math.PI;
      for (let i = 0; i < seg; i++) {
        const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
        const P = (t, a) => [x + rx*Math.sin(t)*Math.cos(a),
          y + ry*Math.cos(t), z + rz*Math.sin(t)*Math.sin(a)];
        this.quad(P(t1,a1), P(t1,a2), P(t2,a2), P(t2,a1), col);
      }
    }
  }
  // tapered beam between two points (branches, rails, ropes, braces)
  beam(a, b, r, col, seg = 6) {
    const axis = [b[0]-a[0], b[1]-a[1], b[2]-a[2]];
    const len = Math.hypot(...axis) || 1;
    const dir = axis.map((v) => v / len);
    const ref = Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cross = (u, v) => [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    let u = cross(dir, ref); const ul = Math.hypot(...u) || 1; u = u.map((v) => v / ul);
    const w = cross(dir, u);
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      const off = (ang, p) => [
        p[0] + (u[0]*Math.cos(ang) + w[0]*Math.sin(ang)) * r,
        p[1] + (u[1]*Math.cos(ang) + w[1]*Math.sin(ang)) * r,
        p[2] + (u[2]*Math.cos(ang) + w[2]*Math.sin(ang)) * r];
      this.quad(off(a1, a), off(a2, a), off(a2, b), off(a1, b), col);
    }
  }
}

// --- the vale itself, merged into one static mesh ---
const shade = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
const GLOW_WARM = [1.38, 1.16, 0.7];        // emissive window / lamp colour
const WOOD = [0.5, 0.37, 0.25], WOOD_DARK = [0.38, 0.27, 0.18];

export function buildStaticWorld() {
  const m = new MeshBuilder();
  const N = 142, half = WORLD / 2;
  const H = [], C = [];
  for (let j = 0; j <= N; j++) { H.push([]); C.push([]);
    for (let i = 0; i <= N; i++) {
      const x = -half + i / N * WORLD, z = -half + j / N * WORLD;
      const h = groundHeight(x, z);
      H[j].push(h); C[j].push(terrainColor(x, z, h));
    }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = -half + i / N * WORLD, x1 = -half + (i + 1) / N * WORLD;
    const z0 = -half + j / N * WORLD, z1 = -half + (j + 1) / N * WORLD;
    m.quadC([x0,H[j][i],z0],[x1,H[j][i+1],z0],[x1,H[j+1][i+1],z1],[x0,H[j+1][i],z1],
      C[j][i], C[j][i+1], C[j+1][i+1], C[j+1][i]);
  }
  const { trees, rocks, flowers, crystals, bushes, grass } = scatterWorld();
  const trunk = [0.44, 0.32, 0.21];
  for (const t of trees) {
    m.cylinder(t.x, t.h - 0.25, t.z, 0.26 * t.s, 0.17 * t.s, 1.9 * t.s, trunk, 7);
    if (t.pine) {
      const layers = [[1.85, 1.15, 3.6], [1.4, 2.75, 3.0], [0.92, 4.25, 2.4]];
      layers.forEach(([r, y, hh], k) => {
        const g = [0.13 + t.hue * 0.07 + k * 0.035, 0.4 + k * 0.05, 0.23];
        m.cone(t.x, t.h + y * t.s, t.z, r * t.s, hh * t.s, g, 9);
      });
    } else {
      const base = t.blossom ? [0.96, 0.62, 0.72]
        : [0.28 + t.hue * 0.24, 0.56 + t.hue * 0.1, 0.25];
      m.beam([t.x, t.h + 1.5 * t.s, t.z],
        [t.x + 1.0 * t.s, t.h + 2.6 * t.s, t.z + 0.4 * t.s], 0.11 * t.s, trunk, 5);
      m.beam([t.x, t.h + 1.6 * t.s, t.z],
        [t.x - 0.9 * t.s, t.h + 2.7 * t.s, t.z - 0.5 * t.s], 0.1 * t.s, trunk, 5);
      m.ellipsoid(t.x, t.h + 3.3 * t.s, t.z, 2.0 * t.s, 1.75 * t.s, 2.0 * t.s, base, 8, 5);
      m.ellipsoid(t.x + 1.25 * t.s, t.h + 2.55 * t.s, t.z + 0.55 * t.s,
        1.3 * t.s, 1.1 * t.s, 1.3 * t.s, shade(base, 1.12), 7, 4);
      m.ellipsoid(t.x - 1.15 * t.s, t.h + 2.7 * t.s, t.z - 0.6 * t.s,
        1.2 * t.s, 1.05 * t.s, 1.2 * t.s, shade(base, 0.88), 7, 4);
      m.ellipsoid(t.x + 0.2 * t.s, t.h + 4.35 * t.s, t.z - 0.3 * t.s,
        1.15 * t.s, 0.95 * t.s, 1.15 * t.s, shade(base, 1.18), 7, 4);
    }
  }
  for (const b of bushes) {
    const g = [0.2 + b.hue * 0.14, 0.44 + b.hue * 0.1, 0.22];
    m.ellipsoid(b.x, b.h + 0.55 * b.s, b.z, 1.05 * b.s, 0.72 * b.s, 1.05 * b.s, g, 7, 4);
    m.ellipsoid(b.x + 0.7 * b.s, b.h + 0.4 * b.s, b.z + 0.3 * b.s,
      0.7 * b.s, 0.5 * b.s, 0.7 * b.s, shade(g, 1.14), 6, 3);
    if (b.hue > 0.72)   // berry bush
      m.sphere(b.x - 0.4 * b.s, b.h + 0.95 * b.s, b.z + 0.5 * b.s, 0.16, [0.9, 0.3, 0.35], 6, 4);
  }
  for (const g of grass) {                 // three-blade tufts
    const col = [0.3 + g.hue * 0.2, 0.54 + g.hue * 0.1, 0.25];
    for (let k = 0; k < 3; k++) {
      const a = g.rot + k * 2.1, dx = Math.cos(a), dz = Math.sin(a);
      const lean = 0.22 * g.s, hh = (0.62 + (k % 2) * 0.22) * g.s;
      m.tri([g.x - dz * 0.09, g.h, g.z + dx * 0.09],
            [g.x + dz * 0.09, g.h, g.z - dx * 0.09],
            [g.x + dx * lean, g.h + hh, g.z + dz * lean], shade(col, 0.9 + k * 0.12));
    }
  }
  for (const r of rocks) {
    const grey = 0.5 + r.c * 0.16;
    m.ellipsoid(r.x, r.h + 0.22 * r.s, r.z, r.s, r.s * 0.72, r.s * 0.85,
      [grey, grey * 1.01, grey * 1.08], 6, 4);
    if (r.s > 1.3)
      m.ellipsoid(r.x + r.s * 0.8, r.h + 0.15 * r.s, r.z + r.s * 0.4,
        r.s * 0.5, r.s * 0.36, r.s * 0.45, [grey * 1.08, grey * 1.09, grey * 1.15], 6, 4);
  }
  const petal = [[0.97,0.48,0.6],[0.99,0.84,0.32],[0.78,0.58,0.97],[0.99,0.97,0.94],[0.97,0.6,0.3]];
  for (const f of flowers) {
    m.cylinder(f.x, f.h, f.z, 0.03, 0.025, 0.42, [0.3, 0.52, 0.26], 4, false);
    m.sphere(f.x, f.h + 0.5, f.z, 0.17, petal[Math.floor(f.c * 5) % 5], 5, 3);
    m.sphere(f.x, f.h + 0.62, f.z, 0.08, [1.0, 0.85, 0.4], 4, 2);
  }
  for (const c of crystals) {
    const col = c.c < 0.5 ? [0.75, 1.25, 1.45] : [1.2, 0.85, 1.5];
    m.cone(c.x, c.h - 0.2, c.z, 0.52 * c.s, 2.7 * c.s, col, 6);
    m.cone(c.x + 0.55 * c.s, c.h - 0.15, c.z + 0.3 * c.s, 0.3 * c.s, 1.5 * c.s,
      shade(col, 0.85), 6);
    m.cone(c.x - 0.5 * c.s, c.h - 0.15, c.z - 0.25 * c.s, 0.24 * c.s, 1.05 * c.s,
      shade(col, 1.1), 6);
  }
  buildTown(m); buildWindmillBase(m); buildLighthouse(m);
  buildObservatory(m); buildFarm(m); buildStoneCircle(m); buildDock(m);
  buildRouteLanterns(m); buildRouteMarkers(m); buildLakeShore(m); buildGrove(m);
  buildLandmarkBeacons(m);
  return m.data;
}

function house(m, x, z, rot, wall, roofCol, s = 1) {
  const y = groundHeight(x, z);
  const c = Math.cos(rot), sn = Math.sin(rot);
  const L = (lx, ly, lz) => [x + lx * c + lz * sn, y + ly, z - lx * sn + lz * c];
  m.box(x, y + 0.28 * s, z, 5.5 * s, 0.56 * s, 4.9 * s, [0.62, 0.6, 0.58], rot); // foundation
  m.box(x, y + 1.95 * s, z, 5 * s, 3.2 * s, 4.4 * s, wall, rot);
  // corner timbers
  for (const [lx, lz] of [[-2.45,-2.15],[2.45,-2.15],[-2.45,2.15],[2.45,2.15]]) {
    const p = L(lx * s, 1.95 * s, lz * s);
    m.box(p[0], p[1], p[2], 0.3 * s, 3.3 * s, 0.3 * s, WOOD_DARK, rot);
  }
  const beam = L(0, 3.42 * s, 2.22 * s);
  m.box(beam[0], beam[1], beam[2], 5.15 * s, 0.3 * s, 0.24 * s, WOOD_DARK, rot);
  m.roof(x, y + 3.55 * s, z, 6.0 * s, 2.2 * s, 5.4 * s, roofCol, rot);
  const ridge = L(0, 5.82 * s, 0);
  m.box(ridge[0], ridge[1], ridge[2], 0.34 * s, 0.24 * s, 5.5 * s, shade(roofCol, 0.78), rot);
  // chimney
  const ch = L(1.5 * s, 5.5 * s, -1.1 * s);
  m.box(ch[0], ch[1], ch[2], 0.72 * s, 1.9 * s, 0.72 * s, [0.66, 0.42, 0.36], rot);
  const cap = L(1.5 * s, 6.5 * s, -1.1 * s);
  m.box(cap[0], cap[1], cap[2], 0.95 * s, 0.22 * s, 0.95 * s, [0.5, 0.48, 0.5], rot);
  // door with frame, step and lantern
  const door = L(0, 1.35 * s, 2.24 * s);
  m.box(door[0], door[1], door[2], 1.25 * s, 2.35 * s, 0.16, WOOD_DARK, rot);
  const doorIn = L(0, 1.3 * s, 2.3 * s);
  m.box(doorIn[0], doorIn[1], doorIn[2], 0.98 * s, 2.1 * s, 0.14, [0.46, 0.3, 0.18], rot);
  const step = L(0, 0.16 * s, 2.75 * s);
  m.box(step[0], step[1], step[2], 1.7 * s, 0.32 * s, 0.9 * s, [0.64, 0.62, 0.6], rot);
  const lamp = L(0.95 * s, 2.6 * s, 2.45 * s);
  m.sphere(lamp[0], lamp[1], lamp[2], 0.17 * s, GLOW_WARM, 7, 5);
  // windows: dark frame, glowing pane, cross bars, shutters, flower box
  for (const side of [-1.55, 1.55]) {
    const fr = L(side * s, 2.15 * s, 2.23 * s);
    m.box(fr[0], fr[1], fr[2], 1.14 * s, 1.24 * s, 0.14, WOOD_DARK, rot);
    const pane = L(side * s, 2.15 * s, 2.29 * s);
    m.box(pane[0], pane[1], pane[2], 0.94 * s, 1.04 * s, 0.12, GLOW_WARM, rot);
    const barV = L(side * s, 2.15 * s, 2.36 * s);
    m.box(barV[0], barV[1], barV[2], 0.09 * s, 1.04 * s, 0.06, WOOD_DARK, rot);
    const barH = L(side * s, 2.15 * s, 2.36 * s);
    m.box(barH[0], barH[1], barH[2], 0.94 * s, 0.09 * s, 0.06, WOOD_DARK, rot);
    for (const sh of [-0.78, 0.78]) {
      const p = L((side + sh) * s, 2.15 * s, 2.24 * s);
      m.box(p[0], p[1], p[2], 0.4 * s, 1.2 * s, 0.1, shade(roofCol, 1.05), rot);
    }
    const fb = L(side * s, 1.42 * s, 2.42 * s);
    m.box(fb[0], fb[1], fb[2], 1.15 * s, 0.3 * s, 0.36 * s, WOOD, rot);
    for (let k = -1; k <= 1; k++) {
      const fl = L((side + k * 0.36) * s, 1.66 * s, 2.45 * s);
      m.sphere(fl[0], fl[1], fl[2], 0.15 * s,
        [[0.95,0.45,0.55],[0.98,0.8,0.35],[0.9,0.55,0.85]][k + 1], 6, 4);
    }
  }
  // side window
  const sw = L(2.53 * s, 2.2 * s, 0);
  m.box(sw[0], sw[1], sw[2], 0.14, 1.0 * s, 0.95 * s, GLOW_WARM, rot);
}

function buildTown(m) {
  const t = landmark("town");
  const walls = [[0.97,0.91,0.79],[0.96,0.83,0.66],[0.91,0.89,0.81],[0.95,0.79,0.71]];
  const roofs = [[0.74,0.33,0.24],[0.62,0.31,0.36],[0.77,0.43,0.22],[0.46,0.37,0.52]];
  const spots = [[-84,18,.5],[-82,42,-.4],[-58,16,2.8],[-56,44,3.4],[-70,10,0],[-88,30,1.2],[-52,30,-1.4]];
  spots.forEach(([x, z, rot], i) => house(m, x, z, rot, walls[i % 4], roofs[i % 4], 0.95 + (i % 3) * 0.16));
  // plaza paving rings
  const fy = groundHeight(t.x, t.z);
  m.cylinder(t.x, fy + 0.02, t.z, 13.5, 13.5, 0.1, [0.7, 0.63, 0.52], 28);
  m.cylinder(t.x, fy + 0.1, t.z, 9.5, 9.5, 0.08, [0.76, 0.68, 0.55], 24);
  m.cylinder(t.x, fy + 0.16, t.z, 5.6, 5.6, 0.08, [0.71, 0.64, 0.52], 20);
  // fountain
  m.cylinder(t.x, fy + 0.1, t.z, 3.3, 3.55, 0.95, [0.74, 0.76, 0.8], 16);
  m.cylinder(t.x, fy + 0.92, t.z, 3.62, 3.62, 0.24, [0.66, 0.68, 0.73], 16);
  m.cylinder(t.x, fy + 0.78, t.z, 3.05, 3.05, 0.2, [0.4, 0.72, 0.92], 16);
  m.cylinder(t.x, fy + 0.7, t.z, 0.34, 0.24, 2.3, [0.74, 0.76, 0.8], 9);
  m.cylinder(t.x, fy + 2.55, t.z, 1.25, 0.85, 0.42, [0.7, 0.72, 0.77], 12);
  m.cylinder(t.x, fy + 2.9, t.z, 1.05, 1.05, 0.14, [0.45, 0.76, 0.95], 12);
  m.sphere(t.x, fy + 3.55, t.z, 0.5, [1.5, 1.18, 0.5], 9, 6);
  // market stalls with striped awnings and goods
  for (const [x, z, rot, col] of [[-63,36,.4,[0.87,0.36,0.3]],[-77,37,-.3,[0.3,0.56,0.77]],[-63,23,2.9,[0.4,0.72,0.42]]]) {
    const y = groundHeight(x, z);
    m.box(x, y + 0.55, z, 3.3, 1.1, 1.7, [0.57, 0.42, 0.27], rot);
    m.box(x, y + 1.14, z, 3.5, 0.12, 1.9, [0.68, 0.52, 0.35], rot);
    for (let k = 0; k < 5; k++) {          // awning stripes
      const lx = -1.6 + k * 0.8, c = Math.cos(rot), sn = Math.sin(rot);
      m.roof(x + lx * c, y + 2.2, z - lx * sn, 0.82, 0.9, 2.35,
        k % 2 ? [0.97, 0.94, 0.88] : col, rot);
    }
    for (const [dx, dz] of [[-1.55,-0.85],[1.55,-0.85],[-1.55,0.85],[1.55,0.85]])
      m.cylinder(x + dx, y, z + dz, 0.07, 0.07, 2.3, WOOD_DARK, 5);
    const goods = [[0.92,0.45,0.25],[0.55,0.78,0.35],[0.95,0.75,0.3],[0.8,0.35,0.45]];
    goods.forEach((g, k) =>
      m.sphere(x - 1.2 + k * 0.8, y + 1.42, z + (k % 2) * 0.35 - 0.15, 0.34, g, 7, 5));
    m.cylinder(x + 2.1, y, z + 0.9, 0.42, 0.38, 0.85, WOOD, 9);   // barrel
  }
  // lamp posts + festival bunting strung between them
  const lampTops = [];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, x = t.x + Math.cos(a) * 11.5, z = t.z + Math.sin(a) * 11.5;
    const y = groundHeight(x, z);
    m.cylinder(x, y, z, 0.3, 0.36, 0.35, [0.3, 0.32, 0.38], 8);
    m.cylinder(x, y, z, 0.09, 0.07, 3.6, [0.24, 0.26, 0.32], 6);
    m.sphere(x, y + 3.85, z, 0.36, GLOW_WARM, 8, 6);
    m.cone(x, y + 4.12, z, 0.5, 0.42, [0.24, 0.26, 0.32], 8);
    lampTops.push([x, y + 3.6, z]);
  }
  const flagCols = [[0.92,0.4,0.38],[0.98,0.78,0.3],[0.4,0.72,0.5],[0.42,0.6,0.9],[0.85,0.55,0.85]];
  for (let i = 0; i < 6; i++) {
    const a = lampTops[i], b = lampTops[(i + 1) % 6];
    let prev = a;
    for (let k = 1; k <= 8; k++) {
      const tt = k / 8;
      const p = [a[0] + (b[0] - a[0]) * tt,
        a[1] + (b[1] - a[1]) * tt - Math.sin(tt * Math.PI) * 0.85,
        a[2] + (b[2] - a[2]) * tt];
      m.beam(prev, p, 0.025, [0.3, 0.28, 0.3], 4);
      if (k < 8) {
        const dirx = b[0] - a[0], dirz = b[2] - a[2];
        const dl = Math.hypot(dirx, dirz) || 1;
        const ux = dirx / dl * 0.42, uz = dirz / dl * 0.42;
        m.tri([p[0] - ux, p[1], p[2] - uz], [p[0] + ux, p[1], p[2] + uz],
          [p[0], p[1] - 0.85, p[2]], flagCols[(i * 8 + k) % 5]);
      }
      prev = p;
    }
  }
  // crates, barrels and a cart near the stalls
  m.box(-59, groundHeight(-59, 33) + 0.5, 33, 1.1, 1.0, 1.1, WOOD, 0.4);
  m.box(-59.2, groundHeight(-59, 33) + 1.45, 32.8, 0.85, 0.85, 0.85, shade(WOOD, 1.15), 0.9);
  m.cylinder(-80, groundHeight(-80, 24), 24, 0.45, 0.4, 0.95, WOOD, 9);
  m.cylinder(-79, groundHeight(-79, 25), 25, 0.45, 0.4, 0.95, shade(WOOD, 0.9), 9);
}

function buildWindmillBase(m) {
  const w = landmark("windmill"), y = groundHeight(w.x, w.z);
  m.cylinder(w.x, y - 0.3, w.z, 3.6, 3.85, 0.7, [0.64, 0.62, 0.6], 14);
  m.cylinder(w.x, y, w.z, 3.4, 2.3, 9.5, [0.95, 0.89, 0.77], 14);
  m.cylinder(w.x, y + 4.6, w.z, 2.95, 2.88, 0.35, [0.78, 0.5, 0.36], 14);  // trim band
  m.cone(w.x, y + 9.4, w.z, 3.05, 3.5, [0.64, 0.35, 0.27], 14);
  m.sphere(w.x, y + 13.05, w.z, 0.32, [1.5, 1.18, 0.5], 8, 5);
  m.box(w.x, y + 1.25, w.z + 3.3, 1.35, 2.5, 0.22, WOOD_DARK);
  m.box(w.x, y + 1.2, w.z + 3.38, 1.05, 2.2, 0.16, [0.46, 0.3, 0.18]);
  for (const [wx, wy, wz, rot] of [[1.95, 6.6, 1.55, 0.7], [-2.2, 5.2, 1.7, -0.65], [0, 8.0, 2.42, 0]]) {
    m.box(w.x + wx, y + wy, w.z + wz, 0.95, 1.1, 0.16, WOOD_DARK, rot);
    m.box(w.x + wx, y + wy, w.z + wz + 0.04, 0.76, 0.92, 0.14, GLOW_WARM, rot);
  }
  // balcony ring under the cap
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    m.cylinder(w.x + Math.cos(a) * 2.85, y + 8.55, w.z + Math.sin(a) * 2.85,
      0.05, 0.05, 0.85, WOOD_DARK, 4, false);
  }
  m.cylinder(w.x, y + 8.5, w.z, 3.0, 3.0, 0.16, WOOD, 16);
  house(m, w.x + 10, w.z + 7, -0.5, [0.96,0.86,0.71], [0.62,0.36,0.29], 0.85);
  // sacks and barrels by the door
  m.ellipsoid(w.x + 2.6, y + 0.45, w.z + 3.4, 0.55, 0.5, 0.55, [0.82, 0.72, 0.52], 7, 5);
  m.cylinder(w.x - 2.7, y, w.z + 3.2, 0.45, 0.4, 0.95, WOOD, 9);
}

function buildLighthouse(m) {
  const l = landmark("lighthouse"), y = groundHeight(l.x, l.z);
  m.cylinder(l.x, y - 0.4, l.z, 3.6, 3.9, 0.9, [0.6, 0.61, 0.65], 16);
  const bands = [[0.94,0.93,0.9],[0.82,0.26,0.23]];
  for (let i = 0; i < 5; i++) {
    m.cylinder(l.x, y + 0.4 + i * 3.1, l.z, 2.7 - i * 0.24, 2.46 - i * 0.24, 3.1, bands[i % 2], 16);
    m.cylinder(l.x, y + 0.4 + i * 3.1, l.z, 2.74 - i * 0.24, 2.74 - i * 0.24, 0.22,
      shade(bands[i % 2], 0.82), 16);
  }
  // little windows climbing the tower
  for (let i = 0; i < 3; i++) {
    const a = 0.6 + i * 1.15, r = 2.45 - i * 0.42;
    const wx = l.x + Math.sin(a) * r, wz = l.z + Math.cos(a) * r;
    m.box(wx, y + 3.6 + i * 4.4, wz, 0.62, 0.85, 0.18, GLOW_WARM, a);
  }
  m.box(l.x, y + 1.45, l.z + 2.72, 1.25, 2.5, 0.2, WOOD_DARK);
  m.box(l.x, y + 1.4, l.z + 2.8, 0.98, 2.25, 0.16, [0.3, 0.36, 0.52]);
  // gallery with railing, lamp room, cap
  m.cylinder(l.x, y + 15.9, l.z, 2.15, 2.15, 0.45, [0.26,0.28,0.34], 16);
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2;
    m.cylinder(l.x + Math.cos(a) * 2.0, y + 16.3, l.z + Math.sin(a) * 2.0,
      0.045, 0.045, 0.8, [0.26,0.28,0.34], 4, false);
  }
  m.cylinder(l.x, y + 17.05, l.z, 2.05, 2.05, 0.09, [0.26,0.28,0.34], 16, false);
  m.cylinder(l.x, y + 16.35, l.z, 1.28, 1.28, 1.95, [1.6, 1.38, 0.78], 12);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    m.box(l.x + Math.sin(a) * 1.3, y + 17.32, l.z + Math.cos(a) * 1.3,
      0.14, 1.95, 0.14, [0.26,0.28,0.34], a);
  }
  m.cone(l.x, y + 18.3, l.z, 1.75, 2.0, [0.31, 0.33, 0.42], 14);
  m.sphere(l.x, y + 20.45, l.z, 0.3, [1.5, 1.18, 0.5], 8, 5);
  house(m, l.x - 9, l.z + 6, 0.8, [0.95,0.91,0.83], [0.36,0.41,0.57], 0.9);
  // rocks and path lanterns
  for (const [rx, rz, s] of [[6,4,1.6],[-5,9,1.2],[8,-3,2.0],[-8,-4,1.4]]) {
    const x = l.x + rx, z = l.z + rz;
    m.ellipsoid(x, groundHeight(x, z) + 0.3 * s, z, s, s * 0.7, s * 0.85,
      [0.58, 0.59, 0.64], 7, 5);
  }
}

function buildObservatory(m) {
  const o = landmark("observatory"), y = groundHeight(o.x, o.z);
  m.cylinder(o.x, y - 0.3, o.z, 5.5, 5.8, 0.7, [0.62, 0.62, 0.68], 16);
  m.cylinder(o.x, y + 0.3, o.z, 5.2, 5.2, 4.4, [0.84, 0.82, 0.88], 16);
  m.cylinder(o.x, y + 4.55, o.z, 5.35, 5.35, 0.35, [0.85, 0.68, 0.32], 16); // gold trim
  m.ellipsoid(o.x, y + 4.7, o.z, 5.05, 4.1, 5.05, [0.43, 0.5, 0.7], 16, 7);
  m.box(o.x, y + 7.6, o.z - 3.1, 1.5, 3.6, 2.6, [0.2, 0.22, 0.34]);          // dome slit
  // telescope angled at the sky
  m.beam([o.x + 0.8, y + 6.2, o.z - 1.2], [o.x + 3.6, y + 11.6, o.z - 5.4],
    0.78, [0.87, 0.7, 0.32], 10);
  m.beam([o.x + 3.6, y + 11.6, o.z - 5.4], [o.x + 4.15, y + 12.6, o.z - 6.3],
    0.92, [0.55, 0.42, 0.24], 10);
  m.sphere(o.x + 4.3, y + 12.85, o.z - 6.55, 0.55, [0.75, 1.2, 1.45], 8, 5);
  m.box(o.x, y + 1.45, o.z + 5.28, 1.45, 2.5, 0.2, WOOD_DARK);
  m.box(o.x, y + 1.4, o.z + 5.36, 1.15, 2.25, 0.16, [0.32, 0.28, 0.48]);
  for (const a of [-0.85, 0.85]) {
    const wx = o.x + Math.sin(a) * 5.22, wz = o.z + Math.cos(a) * 5.22;
    m.box(wx, y + 2.7, wz, 0.95, 1.25, 0.18, GLOW_WARM, a);
  }
  // golden stars on poles around the terrace
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + 0.4;
    const x = o.x + Math.cos(a) * 8.6, z = o.z + Math.sin(a) * 8.6;
    const gy = groundHeight(x, z);
    m.cylinder(x, gy, z, 0.06, 0.05, 2.6, [0.3, 0.3, 0.42], 5, false);
    m.sphere(x, gy + 2.85, z, 0.34, [1.55, 1.25, 0.55], 7, 5);
  }
  house(m, o.x - 12, o.z + 8, 0.4, [0.91,0.87,0.81], [0.43,0.39,0.6], 0.85);
}

function buildFarm(m) {
  const f = landmark("farm");
  house(m, f.x - 6, f.z - 4, 0.3, [0.97,0.91,0.81], [0.72,0.36,0.26], 1.05);
  const bx = f.x + 9, bz = f.z + 3, by = groundHeight(bx, bz);   // red barn
  m.box(bx, by + 0.3, bz, 8.4, 0.6, 6.8, [0.62, 0.6, 0.58], -0.2);
  m.box(bx, by + 2.7, bz, 8, 4.8, 6.4, [0.7, 0.27, 0.21], -0.2);
  for (const lx of [-3.9, 3.9]) {                                  // white corner boards
    const c = Math.cos(-0.2), sn = Math.sin(-0.2);
    m.box(bx + lx * c + 3.2 * sn, by + 2.7, bz - lx * sn + 3.2 * c,
      0.32, 4.85, 0.32, [0.95, 0.93, 0.88], -0.2);
  }
  m.roof(bx, by + 5.1, bz, 9.0, 3.1, 7.3, [0.47, 0.31, 0.27], -0.2);
  m.box(bx, by + 8.32, bz, 0.36, 0.26, 7.4, [0.36, 0.24, 0.21], -0.2);
  // barn doors with X braces
  const dc = Math.cos(-0.2), ds = Math.sin(-0.2);
  const doorC = [bx + 3.28 * ds, by + 2.0, bz + 3.28 * dc];
  m.box(doorC[0], doorC[1], doorC[2], 3.1, 3.5, 0.18, [0.94, 0.9, 0.83], -0.2);
  const up = [dc, 0, -ds];   // local +x in world
  for (const sgn of [-1, 1]) {
    const a = [doorC[0] - up[0] * 1.4, by + 0.45, doorC[2] - up[2] * 1.4];
    const b = [doorC[0] + up[0] * 1.4, by + 3.55, doorC[2] + up[2] * 1.4];
    if (sgn < 0) { const t = a[1]; a[1] = b[1]; b[1] = t; }
    a[0] += ds * 0.14; a[2] += dc * 0.14; b[0] += ds * 0.14; b[2] += dc * 0.14;
    m.beam(a, b, 0.11, [0.7, 0.27, 0.21], 4);
  }
  m.box(bx, by + 6.1, bz + 3.35, 1.1, 1.1, 0.16, GLOW_WARM, -0.2);  // hayloft window
  // silo
  const sx = bx + 7.5, sz = bz - 2, sy = groundHeight(sx, sz);
  m.cylinder(sx, sy, sz, 1.9, 1.9, 8.6, [0.78, 0.8, 0.84], 14);
  for (let i = 1; i < 4; i++)
    m.cylinder(sx, sy + i * 2.15, sz, 1.94, 1.94, 0.16, [0.64, 0.66, 0.7], 14, false);
  m.ellipsoid(sx, sy + 8.6, sz, 1.95, 1.5, 1.95, [0.62, 0.36, 0.28], 14, 5);
  for (let i = 0; i < 7; i++) {                                     // hay bales
    const x = f.x - 18 + i * 6.5, z = f.z + 16 + (i % 2) * 7;
    m.cylinder(x, groundHeight(x, z), z, 1.05, 1.05, 1.5, [0.9, 0.74, 0.36], 11);
    m.cylinder(x, groundHeight(x, z) + 0.45, z, 1.08, 1.08, 0.14, [0.78, 0.6, 0.28], 11, false);
  }
  // fence with rails
  let prevPost = null;
  for (let i = 0; i < 12; i++) {
    const x = f.x - 22 + i * 4, z = f.z - 14, y = groundHeight(x, z);
    m.box(x, y + 0.6, z, 0.18, 1.2, 0.18, WOOD);
    if (prevPost) for (const ry of [0.55, 1.0])
      m.beam([prevPost[0], prevPost[1] + ry, prevPost[2]], [x, y + ry, z], 0.06, WOOD, 4);
    prevPost = [x, y, z];
  }
  // scarecrow in the crops
  const cx = f.x - 13, cz = f.z + 9, cy = groundHeight(cx, cz);
  m.cylinder(cx, cy, cz, 0.09, 0.07, 2.6, WOOD_DARK, 6, false);
  m.beam([cx - 1.1, cy + 2.0, cz], [cx + 1.1, cy + 2.15, cz], 0.07, WOOD_DARK, 5);
  m.box(cx, cy + 1.55, cz, 0.85, 1.15, 0.4, [0.45, 0.55, 0.75]);
  m.sphere(cx, cy + 2.5, cz, 0.34, [0.88, 0.74, 0.45], 8, 5);
  m.cylinder(cx, cy + 2.72, cz, 0.55, 0.55, 0.08, [0.85, 0.7, 0.35], 10);
  m.cone(cx, cy + 2.78, cz, 0.34, 0.4, [0.85, 0.7, 0.35], 9);
  // crop sprouts in rows
  for (let i = 0; i < 46; i++) {
    const x = f.x - 24 + (i % 12) * 4.2, z = f.z + 6 + Math.floor(i / 12) * 5.5;
    const y = groundHeight(x, z);
    m.cone(x, y, z, 0.42, 1.05, i % 3 ? [0.5, 0.72, 0.3] : [0.88, 0.72, 0.32], 6);
  }
}

function buildStoneCircle(m) {
  const c = landmark("circle");
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2, x = c.x + Math.cos(a) * 8.5, z = c.z + Math.sin(a) * 8.5;
    const y = groundHeight(x, z), tall = i % 3 === 0;
    const stone = [0.58 + (i % 3) * 0.03, 0.6, 0.65];
    m.box(x, y + (tall ? 2.2 : 1.5), z, 1.5, tall ? 4.4 : 3.0, 0.9, stone, -a + Math.PI / 2);
    m.box(x, y + (tall ? 4.45 : 3.05), z, 1.56, 0.22, 0.96, [0.42, 0.58, 0.36], -a + Math.PI / 2); // moss cap
    if (i % 3 === 0) {
      const a2 = (i + 1) / 9 * Math.PI * 2;
      const mx = c.x + Math.cos((a + a2) / 2) * 8.5, mz = c.z + Math.sin((a + a2) / 2) * 8.5;
      m.box(mx, y + 4.75, mz, 0.95, 0.85, 6.3, [0.61, 0.63, 0.67], -(a + a2) / 2 + Math.PI / 2);
    }
  }
  const cy = groundHeight(c.x, c.z);
  m.cylinder(c.x, cy, c.z, 1.7, 2.0, 0.75, [0.63, 0.65, 0.69], 11);
  m.cone(c.x, cy + 0.6, c.z, 0.55, 1.9, [0.8, 1.25, 1.45], 6);      // altar crystal
  for (let i = 0; i < 4; i++) {                                     // braziers
    const a = i / 4 * Math.PI * 2 + 0.4;
    const x = c.x + Math.cos(a) * 5.4, z = c.z + Math.sin(a) * 5.4;
    const y = groundHeight(x, z);
    m.cylinder(x, y, z, 0.16, 0.3, 1.15, [0.3, 0.3, 0.34], 7);
    m.cylinder(x, y + 1.1, z, 0.62, 0.42, 0.4, [0.36, 0.34, 0.38], 9);
    m.cone(x, y + 1.42, z, 0.42, 0.95, [1.65, 1.0, 0.42], 7);
    m.cone(x, y + 1.5, z, 0.24, 0.7, [1.7, 1.35, 0.6], 7);
  }
}

function buildDock(m) {
  const x0 = 74, z0 = 62;
  for (let i = 0; i < 7; i++) {
    const x = x0 + i * 2.6, z = z0 + i * 1.7;
    m.box(x, WATER_Y + 0.58, z, 3.1, 0.22, 2.5, i % 2 ? [0.58, 0.45, 0.32] : [0.52, 0.4, 0.28], -0.58);
    m.cylinder(x - 1.25, WATER_Y - 0.9, z, 0.15, 0.15, 1.8, WOOD_DARK, 6);
    m.cylinder(x + 1.25, WATER_Y - 0.9, z, 0.15, 0.15, 1.8, WOOD_DARK, 6);
  }
  const lx = x0 + 6 * 2.6, lz = z0 + 6 * 1.7;
  m.cylinder(lx, WATER_Y + 0.6, lz, 0.08, 0.06, 2.7, WOOD_DARK, 6, false);
  m.sphere(lx, WATER_Y + 3.5, lz, 0.3, GLOW_WARM, 8, 6);
  m.box(70, groundHeight(70, 58) + 0.5, 58, 1.15, 1.0, 1.15, WOOD, 0.3);
  m.cylinder(71.6, groundHeight(71.6, 59.5), 59.5, 0.46, 0.41, 0.98, WOOD, 9);
  house(m, 59, 47, 0.9, [0.93,0.87,0.75], [0.36,0.52,0.62], 0.85);
}

// Lantern posts tracing the golden route, so the road reads at a glance.
function buildRouteLanterns(m) {
  let carry = 0, side = 1;
  for (let i = 0; i < ROAD.length - 1; i++) {
    const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    for (let d = 26 - carry; d < len; d += 26) {
      const t = d / len;
      const px = ax + dx * t + (-dz / len) * 4.4 * side;
      const pz = az + dz * t + (dx / len) * 4.4 * side;
      side = -side;
      const y = groundHeight(px, pz);
      if (y < WATER_Y + 0.4) continue;
      m.cylinder(px, y, pz, 0.09, 0.07, 3.1, WOOD_DARK, 6, false);
      m.box(px, y + 3.25, pz, 0.52, 0.62, 0.52, [0.3, 0.28, 0.32]);
      m.sphere(px, y + 3.25, pz, 0.34, [1.6, 1.28, 0.62], 7, 5);
      m.sphere(px, y + 3.95, pz, 0.15, [0.55, 1.3, 1.25], 6, 4);
      m.cone(px, y + 3.58, pz, 0.46, 0.4, [0.3, 0.28, 0.32], 6);
    }
    carry = (carry + len) % 26;
  }
}

// Reeds, lily pads and shore stones around Lake Miren.
function buildLakeShore(m) {
  let s = 987654321;
  const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 130; i++) {
    const a = rng() * Math.PI * 2, r = 30 + rng() * 20;
    const x = 96 + Math.cos(a) * r, z = 78 + Math.sin(a) * r;
    const h = groundHeight(x, z);
    if (h < WATER_Y - 0.5 || h > WATER_Y + 0.55) continue;
    const hh = 1.5 + rng() * 1.1;
    m.beam([x, h - 0.2, z], [x + (rng() - 0.5) * 0.5, h + hh, z + (rng() - 0.5) * 0.5],
      0.045, [0.36, 0.56, 0.3], 4);
    if (rng() < 0.45)
      m.cylinder(x, h + hh - 0.35, z, 0.09, 0.09, 0.5, [0.5, 0.36, 0.22], 5, false);
  }
  for (let i = 0; i < 26; i++) {                                     // lily pads
    const a = rng() * Math.PI * 2, r = 8 + rng() * 30;
    const x = 96 + Math.cos(a) * r, z = 78 + Math.sin(a) * r;
    if (groundHeight(x, z) > WATER_Y - 0.4) continue;
    m.cylinder(x, WATER_Y + 0.06, z, 0.55 + rng() * 0.5, 0.55 + rng() * 0.5, 0.07,
      [0.3, 0.58, 0.34], 9);
    if (rng() < 0.4) m.sphere(x + 0.3, WATER_Y + 0.28, z, 0.17, [0.97, 0.68, 0.8], 6, 4);
  }
}

// Glowing mushrooms under the crystals.
function buildGrove(m) {
  let s = 246813579;
  const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 42; i++) {
    const a = rng() * Math.PI * 2, r = 2 + rng() * 17;
    const x = -152 + Math.cos(a) * r, z = 108 + Math.sin(a) * r;
    const y = groundHeight(x, z), sc = 0.6 + rng() * 0.9;
    m.cylinder(x, y, z, 0.11 * sc, 0.09 * sc, 0.55 * sc, [0.92, 0.88, 0.8], 6, false);
    const cap = rng() < 0.5 ? [0.55, 1.15, 1.3] : [1.15, 0.7, 1.35];
    m.ellipsoid(x, y + 0.62 * sc, z, 0.42 * sc, 0.26 * sc, 0.42 * sc, cap, 8, 4);
  }
}

// The golden route made visible in the 3D world: emissive gold chevrons
// painted along the road centre pointing the way round the circuit, with
// alternating gold / cyan star-studs at the verge. One starlight language
// (gold + cyan) ties route, shards, checkpoints and landmark lights.
const GOLD_GLOW = [1.55, 1.12, 0.38];
const CYAN_GLOW = [0.5, 1.3, 1.22];
function buildRouteMarkers(m) {
  let carry = 0, stud = 0;
  for (let i = 0; i < ROAD.length - 1; i++) {
    const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len, px = -uz, pz = ux;
    for (let d = 11 - carry; d < len; d += 11) {
      const cx = ax + dx * (d / len), cz = az + dz * (d / len);
      const cy = groundHeight(cx, cz);
      if (cy < WATER_Y + 0.35) continue;
      // chevron: two wings meeting at a forward point, hugging the terrain
      const tip = [cx + ux * 1.7, groundHeight(cx + ux * 1.7, cz + uz * 1.7) + 0.22,
        cz + uz * 1.7];
      for (const sgn of [-1, 1]) {
        const wx = cx - ux * 0.9 + px * 1.55 * sgn;
        const wz = cz - uz * 0.9 + pz * 1.55 * sgn;
        const ix = cx - ux * 0.15 + px * 0.55 * sgn;
        const iz = cz - uz * 0.15 + pz * 0.55 * sgn;
        m.tri([wx, groundHeight(wx, wz) + 0.22, wz],
              [ix, groundHeight(ix, iz) + 0.22, iz], tip, GOLD_GLOW);
      }
      if ((stud++ % 2) === 0) {           // verge star-stud, alternating sides
        const sgn = (stud % 4 < 2) ? 1 : -1;
        const sx = cx + px * 3.6 * sgn, sz = cz + pz * 3.6 * sgn;
        const sy = groundHeight(sx, sz);
        if (sy > WATER_Y + 0.35) {
          m.cylinder(sx, sy, sz, 0.3, 0.36, 0.5, [0.42, 0.4, 0.44], 7);
          m.sphere(sx, sy + 0.85, sz, 0.3,
            (stud % 4 === 0) ? CYAN_GLOW : GOLD_GLOW, 7, 5);
        }
      }
    }
    carry = (carry + len) % 11;
  }
}

// One unmistakable signature per landmark, in the gold+cyan starlight
// language, so each place reads at a glance without its label.
function buildLandmarkBeacons(m) {
  // Stone Circle: glowing cyan rune ring around the altar crystal
  const c = landmark("circle"), cy = groundHeight(c.x, c.z);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    const x = c.x + Math.cos(a) * 3.4, z = c.z + Math.sin(a) * 3.4;
    m.box(x, groundHeight(x, z) + 0.16, z, 0.85, 0.14, 0.3, CYAN_GLOW, -a);
  }
  m.cone(c.x, cy + 0.7, c.z, 0.72, 2.6, [0.85, 1.35, 1.5], 6);
  // Crystal Grove: one great central crystal over the glowing mushrooms
  const g = landmark("grove"), gy = groundHeight(g.x, g.z);
  m.cone(g.x, gy - 0.3, g.z, 1.5, 7.5, [0.7, 1.3, 1.5], 6);
  m.cone(g.x + 1.7, gy - 0.2, g.z + 0.8, 0.85, 4.6, [1.25, 0.85, 1.55], 6);
  m.cone(g.x - 1.6, gy - 0.2, g.z - 0.7, 0.7, 3.6, CYAN_GLOW, 6);
  m.sphere(g.x, gy + 7.9, g.z, 0.42, CYAN_GLOW, 8, 5);
  // Star Observatory: cyan star finial + gold ring at the dome base
  const o = landmark("observatory"), oy = groundHeight(o.x, o.z);
  m.cylinder(o.x, oy + 8.55, o.z, 0.07, 0.05, 1.6, [0.85, 0.68, 0.32], 5, false);
  m.sphere(o.x, oy + 10.35, o.z, 0.5, CYAN_GLOW, 8, 5);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    const x = o.x + Math.cos(a) * 6.4, z = o.z + Math.sin(a) * 6.4;
    m.sphere(x, groundHeight(x, z) + 0.55, z, 0.26, GOLD_GLOW, 6, 4);
  }
  // Sunfield Farm: a golden sun disc over the barn door
  const f = landmark("farm");
  const bx = f.x + 9, bz = f.z + 3, by = groundHeight(bx, bz);
  m.ellipsoid(bx + Math.sin(-0.2) * 3.45, by + 7.3, bz + Math.cos(-0.2) * 3.45,
    0.95, 0.95, 0.22, [1.6, 1.22, 0.45], 12, 6);
  // Lake Miren: warm shore lanterns + cyan buoys so the lake reads as a place
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.35;
    const x = 96 + Math.cos(a) * 43, z = 78 + Math.sin(a) * 43;
    const y = groundHeight(x, z);
    if (y < WATER_Y + 0.3) continue;
    m.cylinder(x, y, z, 0.08, 0.06, 2.9, WOOD_DARK, 6, false);
    m.sphere(x, y + 3.15, z, 0.32, [1.6, 1.28, 0.62], 7, 5);
    m.cone(x, y + 3.42, z, 0.44, 0.38, [0.3, 0.28, 0.32], 6);
  }
  for (const [x, z] of [[82, 66], [110, 92], [98, 58], [118, 72]]) {
    m.cylinder(x, WATER_Y - 0.25, z, 0.42, 0.3, 0.7, [0.85, 0.4, 0.3], 8);
    m.sphere(x, WATER_Y + 0.72, z, 0.24, CYAN_GLOW, 7, 5);
  }
  // Windmill Hill: gold finial already crowns the cap; add a cyan star
  // weathervane ball so the hilltop reads against the sky.
  const w = landmark("windmill"), wy = groundHeight(w.x, w.z);
  m.sphere(w.x, wy + 13.75, w.z, 0.34, CYAN_GLOW, 7, 5);
}

// Water: a rippled disc over the lake basin (normal detail is in the shader),
// plus a pale foam ring where it meets the shore.
export function buildWater() {
  const m = new MeshBuilder();
  const cx = 96, cz = 78, R = 47, seg = 44, rings = 6;
  for (let j = 0; j < rings; j++) {
    const r1 = R * j / rings, r2 = R * (j + 1) / rings;
    const deep = [0.1, 0.34, 0.66], shallow = [0.26, 0.58, 0.82];
    const c1 = deep.map((v, k) => v + (shallow[k] - v) * (j / rings));
    const c2 = deep.map((v, k) => v + (shallow[k] - v) * ((j + 1) / rings));
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      const P = (a, r) => [cx + Math.cos(a) * r, WATER_Y, cz + Math.sin(a) * r];
      if (j === 0) m.triC([cx, WATER_Y, cz], P(a1, r2), P(a2, r2), deep, c2, c2);
      else m.quadC(P(a1, r1), P(a2, r1), P(a2, r2), P(a1, r2), c1, c1, c2, c2);
    }
  }
  return m.data;
}

export function buildFoamRing() {
  const m = new MeshBuilder();
  const cx = 96, cz = 78, seg = 56;
  for (let i = 0; i < seg; i++) {
    const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
    const P = (a, r) => [cx + Math.cos(a) * r, WATER_Y + 0.045, cz + Math.sin(a) * r];
    m.quad(P(a1, 35), P(a2, 35), P(a2, 41), P(a1, 41), [0.94, 0.98, 1.0]);
  }
  return m.data;
}
