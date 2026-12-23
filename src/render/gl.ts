// Минимальный WebGL2-рендерер: полигоны корпусов, рёбра, свечение.

import type { Game, SpaceObject } from '../core/game';
import { add, cross, dot, scale, sub, vecToWorld, norm, VIEW_THIRD_PERSON, MINING_ASTEROID_MODEL_ID, type Vec3 } from '../core/game';
import { exhaustFlameCenter, exhaustFlameState } from './exhaust';
import { warpScale } from './warpAnim';
import { computeFaceVisibility, edgeVisible, worldVertices } from './visibility';
import { getPreparedModel, type PreparedModel } from './preparedModel';
import { findHullTextureUrl } from './textureFile';
import { FACTIONS } from '../core/factions';

type Mat4 = Float32Array;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function viewMatrix(right: Vec3, up: Vec3, forward: Vec3, eye: Vec3): Mat4 {
  return new Float32Array([
    right.x, up.x, -forward.x, 0,
    right.y, up.y, -forward.y, 0,
    right.z, up.z, -forward.z, 0,
    -dot(right, eye), -dot(up, eye), dot(forward, eye), 1,
  ]);
}

function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  }
  return out;
}

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;
layout(location=2) in vec3 aNormal;
layout(location=3) in vec4 aLocal; // xyz — локальные координаты (нормированные на радиус), w — металличность
uniform mat4 uMVP;
uniform float uPointSize;
uniform float uPointSprite;
uniform float uStatic;
uniform mat4 uModelMat;
uniform mat3 uNormalMat;
uniform vec3 uBaseColor;
uniform float uInvRadius;
out vec4 vColor;
out vec3 vNormal;
out vec4 vLocal;
out vec3 vWorld;
void main() {
  vec3 pos = aPos;
  vec4 color = aColor;
  vec3 nrm = aNormal;
  vec4 local = aLocal;
  if (uStatic > 0.5) {
    // Статический VBO модели: вершины в локальных координатах, матрица объекта — в юниформе.
    pos = (uModelMat * vec4(aPos, 1.0)).xyz;
    color = vec4(aColor.rgb * uBaseColor, aColor.a);
    nrm = uNormalMat * aNormal;
    local = vec4(aLocal.xy * uInvRadius, 0.0, aLocal.w);
  }
  gl_Position = uMVP * vec4(pos, 1.0);
  // Для точечных спрайтов (огненные шарики сопел) размер в пикселях
  // передаётся в aNormal.x — он 1:1 соответствует мировому размеру с учётом глубины.
  gl_PointSize = uPointSprite > 0.5 ? aNormal.x : uPointSize;
  vColor = color;
  vNormal = nrm;
  vLocal = local;
  vWorld = pos;
}`;

const FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
in vec3 vNormal;
in vec4 vLocal;
in vec3 vWorld;
out vec4 outColor;
uniform float uAdditive;
uniform float uPointSprite;
uniform float uFlipNormal;
uniform vec3 uEye;
uniform vec3 uLightDir;
uniform sampler2D uTexture;
uniform float uUseTexture;
uniform float uTexScale;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x), f.y);
  float b = mix(mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x), f.y);
  return mix(a, b, f.z);
}

// Процедурная текстура металла: шлифовка, зернистость, панельные швы и скосы.
// p.xy — плоскостные координаты грани (нормированы на радиус модели).
float metalPattern(vec3 p) {
  float brushed = vnoise(vec3(p.x * 7.0, p.y * 30.0, 0.0));
  float fine = vnoise(vec3(p.x * 42.0 + 11.0, p.y * 42.0, 0.0));
  float g = 0.80 + 0.30 * brushed + 0.10 * (fine - 0.5);
  vec2 f = abs(fract(p.xy * 4.0) - 0.5);
  float m = max(f.x, f.y);
  float seam = smoothstep(0.47, 0.5, m);
  float bevel = smoothstep(0.40, 0.47, m) * (1.0 - seam);
  g *= 1.0 - 0.55 * seam;
  g += 0.10 * bevel;
  return g;
}

void main() {
  if (uAdditive > 0.5) {
    if (uPointSprite > 0.5) {
      // Круглый огненный шарик: мягкий радиальный спад и горячее ядро.
      vec2 q = gl_PointCoord * 2.0 - 1.0;
      float r = length(q);
      if (r > 1.0) discard;
      float fall = smoothstep(1.0, 0.0, r);
      float core = fall * fall;
      vec3 hot = mix(vColor.rgb, vec3(1.0, 0.96, 0.82), core * 0.75);
      outColor = vec4(hot * vColor.a, vColor.a * fall);
      return;
    }
    outColor = vec4(vColor.rgb * vColor.a, vColor.a);
    return;
  }
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uEye - vWorld);
  if (uFlipNormal > 0.5 && dot(N, V) < 0.0) N = -N;
  float diff = max(dot(N, L), 0.0);
  float shade = 0.25 + 0.75 * diff;
  vec3 col = vColor.rgb * shade + vec3(0.05, 0.05, 0.07);
  float metal = vLocal.w;
  if (metal > 0.5) {
    // Затухание деталей вдали, чтобы шлифовка не рябила на мелких объектах.
    float fw = max(fwidth(vLocal.x), max(fwidth(vLocal.y), fwidth(vLocal.z)));
    float detail = 1.0 - smoothstep(0.012, 0.06, fw);
    float pat = mix(1.0, metalPattern(vLocal.xyz), detail);
    vec3 patCol = vec3(pat);
    if (uUseTexture > 0.5) {
      // Текстура из файла: плоскостные координаты грани с повтором.
      vec3 tex = texture(uTexture, vLocal.xy * uTexScale).rgb;
      patCol = mix(vec3(1.0), tex * 1.75, detail);
      // Сохраняем слабую шлифовку даже поверх файла.
      patCol *= 0.88 + 0.12 * pat;
    }
    col *= patCol;
    // Блик и френелевский ободок металла
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 28.0);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    col += vec3(0.75, 0.85, 1.0) * spec * 0.42 * mix(0.45, 1.0, detail);
    col += vec3(0.32, 0.45, 0.72) * fres * 0.30;
  }
  outColor = vec4(min(col, vec3(1.0)), vColor.a);
}`;

/** Статический VBO модели (локальные вершины, нормали, UV, tint) для быстрой
 *  отрисовки полигональных моделей одним draw-вызовом. */
interface StaticMesh {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  vertexCount: number;
  triangleCount: number;
}

interface StaticDraw {
  mesh: StaticMesh;
  obj: SpaceObject;
  ws: { sx: number; sy: number; sz: number };
  base: [number, number, number];
}

/** С этого числа треугольников модель рисуется статическим VBO (GPU-трансформация). */
const STATIC_MESH_MIN_TRIANGLES = 1500;

export interface RenderStats {
  triangles: number;
  lines: number;
  /** Точечные спрайты аддитивного свечения (огненные шарики сопел). */
  glowPoints: number;
}

// Направление света в мировых координатах (нормализуется в шейдере).
const LIGHT_TO_SURFACE: Vec3 = norm({ x: 0.4, y: -0.5, z: -0.75 });

export class GLScene {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  uMVP: WebGLUniformLocation;
  uPointSize: WebGLUniformLocation;
  uPointSprite: WebGLUniformLocation;
  uAdditive: WebGLUniformLocation;
  uEye: WebGLUniformLocation;
  uLightDir: WebGLUniformLocation;
  uTexture: WebGLUniformLocation;
  uUseTexture: WebGLUniformLocation;
  uTexScale: WebGLUniformLocation;
  uStatic: WebGLUniformLocation;
  uModelMat: WebGLUniformLocation;
  uNormalMat: WebGLUniformLocation;
  uBaseColor: WebGLUniformLocation;
  uInvRadius: WebGLUniformLocation;
  uFlipNormal: WebGLUniformLocation;
  hullTexture: WebGLTexture | null = null;
  textureReady = false;
  vertexData: number[] = [];
  stats: RenderStats = { triangles: 0, lines: 0, glowPoints: 0 };
  /** Сколько полигональных моделей в последнем кадре ушло в статический VBO-путь. */
  staticDrawCount = 0;
  /** Плоские буферы вершин кадра (14 float на вершину), переиспользуются между кадрами. */
  private triFloats = new Float32Array(14 * 3 * 1024);
  private triUsed = 0;
  private lineFloats = new Float32Array(14 * 2 * 256);
  private lineUsed = 0;
  private glowFloats = new Float32Array(14 * 32);
  private glowUsed = 0;
  /** Мировые координаты вершин текущего объекта (3 float на вершину). */
  private worldPos = new Float32Array(3 * 1024);
  /** Статические GPU-буферы полигональных моделей (строятся один раз на модель). */
  private staticMeshes = new WeakMap<PreparedModel, StaticMesh>();
  /** Очередь отрисовки статических моделей в текущем кадре. */
  private staticDraws: StaticDraw[] = [];

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 недоступен в этом браузере');
    this.gl = gl;
    const vs = this.compile(gl.VERTEX_SHADER, VERT);
    const fs = this.compile(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Ошибка линковки шейдера: ' + gl.getProgramInfoLog(prog));
    }
    this.program = prog;
    this.uMVP = gl.getUniformLocation(prog, 'uMVP')!;
    this.uPointSize = gl.getUniformLocation(prog, 'uPointSize')!;
    this.uPointSprite = gl.getUniformLocation(prog, 'uPointSprite')!;
    this.uAdditive = gl.getUniformLocation(prog, 'uAdditive')!;
    this.uEye = gl.getUniformLocation(prog, 'uEye')!;
    this.uLightDir = gl.getUniformLocation(prog, 'uLightDir')!;
    this.uTexture = gl.getUniformLocation(prog, 'uTexture')!;
    this.uUseTexture = gl.getUniformLocation(prog, 'uUseTexture')!;
    this.uTexScale = gl.getUniformLocation(prog, 'uTexScale')!;
    this.uStatic = gl.getUniformLocation(prog, 'uStatic')!;
    this.uModelMat = gl.getUniformLocation(prog, 'uModelMat')!;
    this.uNormalMat = gl.getUniformLocation(prog, 'uNormalMat')!;
    this.uBaseColor = gl.getUniformLocation(prog, 'uBaseColor')!;
    this.uInvRadius = gl.getUniformLocation(prog, 'uInvRadius')!;
    this.uFlipNormal = gl.getUniformLocation(prog, 'uFlipNormal')!;
    this.initHullTexture();
    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    // position(3) + color(4) + normal(3) + local(4) = 14 floats
    const stride = 14 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 7 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 10 * 4);
    gl.bindVertexArray(null);
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('Ошибка компиляции шейдера: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  resize(width: number, height: number, dpr: number): void {
    const gl = this.gl;
    const w = Math.floor(width * dpr);
    const h = Math.floor(height * dpr);
    if (gl.canvas.width !== w || gl.canvas.height !== h) {
      gl.canvas.width = w;
      gl.canvas.height = h;
    }
  }

  /** Загрузка текстуры корпуса из файла (если есть); иначе — процедурный металл. */
  private initHullTexture(): void {
    const url = findHullTextureUrl();
    if (!url) return;
    const gl = this.gl;
    const img = new Image();
    img.onload = () => {
      try {
        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, null);
        this.hullTexture = tex;
        this.textureReady = true;
      } catch {
        this.textureReady = false;
      }
    };
    img.onerror = () => { this.textureReady = false; };
    img.src = url;
  }

  /** Рендер всех объектов сцены. */
  render(game: Game, dpr: number): void {
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    const W = canvas.width;
    const H = canvas.height;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);

    const vb = game.getViewBasis();
    const eye = game.getCameraEye();
    const up = scale(vb.d, -1);
    const fov = (48 * Math.PI) / 180;
    const aspect = W / Math.max(1, H);
    const P = perspective(fov, aspect, 0.02, 4000);
    const V = viewMatrix(vb.r, up, vb.f, eye);
    const MVP = mul(P, V);

    this.stats = { triangles: 0, lines: 0, glowPoints: 0 };
    this.triUsed = 0;
    this.lineUsed = 0;
    this.glowUsed = 0;
    this.staticDraws.length = 0;

    const objs = game.getRenderObjects();
    // В виде от третьего лица показываем и корабль игрока (сверху сзади),
    // кроме туннелей/гиперпрыжка/гибели.
    const showPlayerShip =
      game.mode === 'flight' &&
      !game.player.dead &&
      game.player.tunnelPhase === 0 &&
      game.player.jumpFrames === 0 &&
      ((game.cutscene && !game.cutscene.shipStowed) ||
        (!game.cutscene && game.view === VIEW_THIRD_PERSON));
    if (showPlayerShip) {
      objs.push(game.getPlayerShipObject());
    }
    // Фокусное расстояние в пикселях кадра — для перевода мирового размера
    // огненного шарика в размер точечного спрайта gl_PointSize.
    const focalPx = H / (2 * Math.tan(fov / 2));

    for (const obj of objs) {
      if (obj.exploding) continue;
      this.buildObject(obj, eye, game.frame, focalPx, vb.f);
    }

    // Статистика кадра: 14 float на вершину, 3 вершины на треугольник, 2 на линию.
    let staticTriangles = 0;
    for (const d of this.staticDraws) staticTriangles += d.mesh.triangleCount;
    this.staticDrawCount = this.staticDraws.length;
    this.stats = {
      triangles: this.triUsed / 42 + staticTriangles,
      lines: this.lineUsed / 28,
      glowPoints: this.glowUsed / 14,
    };

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uMVP, false, MVP);
    gl.uniform1f(this.uPointSize, 1 * dpr);
    gl.uniform1f(this.uPointSprite, 0);
    gl.uniform1f(this.uAdditive, 0);
    gl.uniform3f(this.uEye, eye.x, eye.y, eye.z);
    gl.uniform3f(this.uLightDir, LIGHT_TO_SURFACE.x * -1, LIGHT_TO_SURFACE.y * -1, LIGHT_TO_SURFACE.z * -1);
    gl.uniform1f(this.uTexScale, 0.75);
    gl.uniform1f(this.uStatic, 0);
    gl.uniform1f(this.uFlipNormal, 0);
    if (this.textureReady && this.hullTexture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.hullTexture);
      gl.uniform1i(this.uTexture, 0);
      gl.uniform1f(this.uUseTexture, 1);
    } else {
      gl.uniform1f(this.uUseTexture, 0);
    }

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);

    // --- Треугольники корпусов
    if (this.triUsed > 0) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 1.5);
      gl.depthMask(true);
      gl.bufferData(gl.ARRAY_BUFFER, this.triFloats.subarray(0, this.triUsed), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, this.triUsed / 14);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    // --- Полигональные модели: статические VBO, трансформация на GPU
    if (this.staticDraws.length > 0) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 1.5);
      gl.depthMask(true);
      gl.uniform1f(this.uStatic, 1);
      gl.uniform1f(this.uFlipNormal, 1);
      const normalMat = new Float32Array(9);
      for (const d of this.staticDraws) {
        const b = d.obj.basis;
        const ws = d.ws;
        const p = d.obj.pos;
        // M: столбцы r*sx, d*sy, f*sz, позиция (column-major).
        const M = new Float32Array([
          b.r.x * ws.sx, b.r.y * ws.sx, b.r.z * ws.sx, 0,
          b.d.x * ws.sy, b.d.y * ws.sy, b.d.z * ws.sy, 0,
          b.f.x * ws.sz, b.f.y * ws.sz, b.f.z * ws.sz, 0,
          p.x, p.y, p.z, 1,
        ]);
        normalMat[0] = b.r.x; normalMat[1] = b.r.y; normalMat[2] = b.r.z;
        normalMat[3] = b.d.x; normalMat[4] = b.d.y; normalMat[5] = b.d.z;
        normalMat[6] = b.f.x; normalMat[7] = b.f.y; normalMat[8] = b.f.z;
        gl.uniformMatrix4fv(this.uModelMat, false, M);
        gl.uniformMatrix3fv(this.uNormalMat, false, normalMat);
        gl.uniform3f(this.uBaseColor, d.base[0], d.base[1], d.base[2]);
        gl.uniform1f(this.uInvRadius, 1 / Math.max(0.25, d.obj.radius));
        gl.bindVertexArray(d.mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, d.mesh.vertexCount);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      // Вернуть состояние для проходов рёбер/спрайтов (мировые координаты, uMVP = P*V).
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.uniform1f(this.uStatic, 0);
      gl.uniform1f(this.uFlipNormal, 0);
      gl.uniformMatrix4fv(this.uMVP, false, MVP);
    }
    // --- Рёбра и огненные шарики сопел (аддитивное свечение)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.uniform1f(this.uAdditive, 1);
    if (this.lineUsed > 0) {
      gl.bufferData(gl.ARRAY_BUFFER, this.lineFloats.subarray(0, this.lineUsed), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, this.lineUsed / 14);
    }
    if (this.glowUsed > 0) {
      gl.uniform1f(this.uPointSprite, 1);
      gl.bufferData(gl.ARRAY_BUFFER, this.glowFloats.subarray(0, this.glowUsed), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, this.glowUsed / 14);
      gl.uniform1f(this.uPointSprite, 0);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    void dpr;
  }

  /** Статический VBO модели: локальные позиции, tint, нормали, UV и металличность. */
  private getStaticMesh(prepared: PreparedModel): StaticMesh {
    const cached = this.staticMeshes.get(prepared);
    if (cached) return cached;
    const gl = this.gl;
    const id = prepared.model.id;
    const metalness = id === 6 || id === 7 || id === 28 ? 0 : 1;
    const count = prepared.corners.length;
    const data = new Float32Array(count * 14);
    const corners = prepared.corners;
    const lp = prepared.localPos;
    const cu = prepared.cornerU;
    const cv = prepared.cornerV;
    let o = 0;
    for (const f of prepared.faces) {
      for (let k = f.start; k < f.end; k++) {
        const vi = corners[k] * 3;
        data[o++] = lp[vi]; data[o++] = lp[vi + 1]; data[o++] = lp[vi + 2];
        data[o++] = f.tr; data[o++] = f.tg; data[o++] = f.tb; data[o++] = 1.0;
        data[o++] = f.nx; data[o++] = f.ny; data[o++] = f.nz;
        data[o++] = cu[k]; data[o++] = cv[k]; data[o++] = 0; data[o++] = metalness;
      }
    }
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = 14 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 7 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 10 * 4);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    const mesh: StaticMesh = {
      vao,
      vbo,
      vertexCount: count,
      triangleCount: prepared.triangleCount,
    };
    this.staticMeshes.set(prepared, mesh);
    return mesh;
  }

  private buildObject(
    obj: SpaceObject,
    eye: Vec3,
    frame: number,
    focalPx: number,
    viewF: Vec3,
  ): void {
    const model = obj.model;
    const b = obj.basis;
    // Анимация перехода: масштаб по осям и свечение корпуса
    const ws = warpScale(obj);
    // Подготовленная геометрия модели (нормали, UV, индексы углов) кешируется
    // на модель: в кадре только трансформация вершин и запись буфера.
    const prepared = getPreparedModel(model);
    const localRadius = Math.max(0.25, obj.radius);
    // Астероиды каменные, без металлической текстуры.
    const metalness = obj.kind === 'asteroid' ? 0 : 1;
    // Крупные полигональные (двусторонние) модели рисуются статическим VBO:
    // геометрия загружается на GPU один раз, а в кадре — один draw-вызов.
    const useStatic = prepared.triangleCount >= STATIC_MESH_MIN_TRIANGLES && prepared.allTwoSided;

    const factionColor = (): [number, number, number] => {
      if (obj.kind === 'station') return FACTIONS[obj.faction]?.stationColor ?? [0.62, 0.74, 0.9];
      if (obj.kind === 'missile') return [1.0, 0.5, 0.3];
      if (obj.kind === 'cargo') return [0.95, 0.8, 0.35];
      if (obj.kind === 'asteroid') return [0.6, 0.52, 0.44];
      if (obj.hitFlash > 0) return [1.0, 0.85, 0.85];
      return FACTIONS[obj.faction]?.color ?? [0.8, 0.85, 0.95];
    };
    let base = factionColor();
    const hostile = (obj.hostility & 0x04) !== 0;
    if (ws.glow > 0) {
      // Во время гиперперехода/J-режима корпус светится холодным бело-голубым
      const k = Math.min(1, ws.glow);
      base = [
        base[0] * (1 - k * 0.7) + 0.85 * k * 0.7,
        base[1] * (1 - k * 0.7) + 0.92 * k * 0.7,
        base[2] * (1 - k * 0.7) + 1.0 * k * 0.7,
      ];
    }

    if (useStatic) {
      this.staticDraws.push({ mesh: this.getStaticMesh(prepared), obj, ws, base });
    }
    if (!useStatic) {
    // Мировые координаты вершин (с масштабированием вдоль локальных осей).
    const vc = prepared.vertexCount;
    if (this.worldPos.length < vc * 3) this.worldPos = new Float32Array(Math.max(vc * 3, this.worldPos.length * 2));
    const wp = this.worldPos;
    const lp = prepared.localPos;
    const bx = b.r.x, by = b.r.y, bz = b.r.z;
    const dx = b.d.x, dy = b.d.y, dz = b.d.z;
    const fx = b.f.x, fy = b.f.y, fz = b.f.z;
    const ox = obj.pos.x, oy = obj.pos.y, oz = obj.pos.z;
    const sx = ws.sx, sy = ws.sy, sz = ws.sz;
    for (let i = 0, j = 0; i < vc; i++, j += 3) {
      const lx = lp[j] * sx;
      const ly = lp[j + 1] * sy;
      const lz = lp[j + 2] * sz;
      wp[j] = ox + bx * lx + dx * ly + fx * lz;
      wp[j + 1] = oy + by * lx + dy * ly + fy * lz;
      wp[j + 2] = oz + bz * lx + dz * ly + fz * lz;
    }

    // Глаз в локальных координатах модели и обратный радиус — для проверки
    // видимости граней и нормированных текстурных координат.
    const relX = eye.x - ox, relY = eye.y - oy, relZ = eye.z - oz;
    const exL = bx * relX + by * relY + bz * relZ;
    const eyL = dx * relX + dy * relY + dz * relZ;
    const ezL = fx * relX + fy * relY + fz * relZ;
    const invR = 1 / localRadius;

    const faces = prepared.faces;
    const corners = prepared.corners;
    const cu = prepared.cornerU;
    const cv = prepared.cornerV;
    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi];
      // Нормаль в мировых координатах (базис ортонормирован; при варпе — как раньше).
      let nx = bx * f.nx + dx * f.ny + fx * f.nz;
      let ny = by * f.nx + dy * f.ny + fy * f.nz;
      let nz = bz * f.nx + dz * f.ny + fz * f.nz;
      // Знак «нормаль к глазу» в локальных координатах:
      // dot(R*n, eye - pos - R*c) = dot(n, eyeLocal - c*ws).
      const facing = f.nx * (exL - f.cx * sx) + f.ny * (eyL - f.cy * sy) + f.nz * (ezL - f.cz * sz);
      if (f.twoSided) {
        // Двусторонняя грань: нормаль всегда к наблюдателю (иначе импортированная
        // модель с перевёрнутым обходом вершин была бы тёмной с обратной стороны).
        if (facing < 0) { nx = -nx; ny = -ny; nz = -nz; }
      } else if (facing <= 0) {
        continue;
      }
      const cr = base[0] * f.tr;
      const cg = base[1] * f.tg;
      const cb = base[2] * f.tb;
      const startK = f.start, endK = f.end;
      const need = (endK - startK) * 14;
      if (this.triUsed + need > this.triFloats.length) this.growTriFloats(need);
      const out = this.triFloats;
      let o = this.triUsed;
      for (let k = startK; k < endK; k++) {
        const vi = corners[k] * 3;
        out[o] = wp[vi];
        out[o + 1] = wp[vi + 1];
        out[o + 2] = wp[vi + 2];
        out[o + 3] = cr;
        out[o + 4] = cg;
        out[o + 5] = cb;
        out[o + 6] = 1.0;
        out[o + 7] = nx;
        out[o + 8] = ny;
        out[o + 9] = nz;
        out[o + 10] = cu[k] * invR;
        out[o + 11] = cv[k] * invR;
        out[o + 12] = 0;
        out[o + 13] = metalness;
        o += 14;
      }
      this.triUsed = o;
    }

    }

    // Вращающиеся стволы турелей (у крейсера)
    if (obj.turretDirs && model.hardpoints && obj.turretDirs.length > 0) {
      this.buildTurretBarrels(obj, b, base, localRadius);
    }

    // Пламя сопел двигателей (модели с exhausts): мерцающий огненный шарик —
    // круглый точечный спрайт в аддитивном проходе. Чем больше ускорение
    // (и скорость), тем он ярче и крупнее (в разумных пределах).
    if (model.exhausts && model.exhausts.length > 0) {
      const wsScale = (ws.sx + ws.sy + ws.sz) / 3;
      const baseSeed = (obj.slot >= 0 ? obj.slot : 23) * 13.7 + obj.modelId * 0.61;
      model.exhausts.forEach((ex, exIndex) => {
        const flame = exhaustFlameState({
          frame,
          seed: baseSeed + exIndex * 7.3,
          speed: obj.speed,
          acceleration: obj.acceleration,
          shipRadius: obj.radius,
          scale: ex.scale,
        });
        const radius = flame.radius * wsScale;
        if (radius <= 0.001) return;
        const originLocal = { x: ex.pos.x * ws.sx, y: ex.pos.y * ws.sy, z: ex.pos.z * ws.sz };
        const dirWorld = norm(vecToWorld(b, norm(ex.dir)));
        const origin = add(obj.pos, vecToWorld(b, originLocal));
        const center = exhaustFlameCenter(origin, dirWorld, radius);
        const depth = dot(sub(center, eye), viewF);
        if (depth <= 0.05) return;
        // Спрайт покрывает и гало (в 2.2 раза больше ядра), плавный спад внутри шейдера.
        const pixelSize = clamp((focalPx * radius * 2 * 2.2) / depth, 2, 512);
        const alpha = Math.min(1, 0.55 + 0.45 * flame.intensity);
        const col: [number, number, number, number] = [
          Math.min(1, flame.color[0]),
          Math.min(1, flame.color[1]),
          Math.min(1, flame.color[2]),
          alpha,
        ];
        // Один точечный спрайт: позиция, цвет, размер в normal.x, локальные нули.
        this.pushGlowPoint(center, col, pixelSize);
      });
    }

    // Рёбра
    const edgeColor: [number, number, number, number] = ws.glow > 0
      ? [0.82, 0.93, 1.0, 1.0]
      : hostile
        ? [1.0, 0.35, 0.3, 0.9]
        : [base[0], base[1], base[2], 0.8];
    // У текстурированных корпусов рёбра не рисуем: каркасные линии на гранях
    // выглядели как полосы поверх текстуры. Остаются только каменные астероиды
    // без металлической текстуры (и у астероида с шахтой рёбер тоже нет).
    if (!useStatic && metalness < 0.5 && obj.modelId !== MINING_ASTEROID_MODEL_ID) {
      const wv = worldVertices(model, b, obj.pos, ws);
      const faceVisible = computeFaceVisibility(model, b, eye, wv);
      for (const e of model.edges) {
        if (model.faces.length > 0 && !edgeVisible(e, faceVisible)) continue;
        const pa = wv[e.a];
        const pb = wv[e.b];
        if (!pa || !pb) continue;
        this.pushLine(pa, pb, edgeColor);
      }
    }
  }

  /** Стволы турелей: компактные орудия — казённик, сужающийся ствол и дульный срез. */
  private buildTurretBarrels(
    obj: SpaceObject,
    b: { r: Vec3; d: Vec3; f: Vec3 },
    base: [number, number, number],
    localRadius: number,
  ): void {
    const dirs = obj.turretDirs!;
    const hp = obj.model.hardpoints!;
    const len = Math.max(0.18, obj.radius * 0.085);
    const th = Math.max(0.014, obj.radius * 0.0105);
    const col: [number, number, number, number] = [
      Math.min(1, base[0] * 1.15 + 0.05),
      Math.min(1, base[1] * 1.15 + 0.05),
      Math.min(1, base[2] * 1.15 + 0.07),
      1.0,
    ];
    const toWorld = (p: Vec3): Vec3 => add(obj.pos, vecToWorld(b, p));
    const toLocal = (p: Vec3): Vec3 => ({ x: p.x / localRadius, y: p.y / localRadius, z: p.z / localRadius });
    const pushQuad = (a: Vec3, b2: Vec3, c: Vec3, d: Vec3, axisMid: Vec3): void => {
      const e1 = { x: b2.x - a.x, y: b2.y - a.y, z: b2.z - a.z };
      const e2 = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
      let n = norm(cross(e1, e2));
      const qc = { x: (a.x + b2.x + c.x + d.x) / 4, y: (a.y + b2.y + c.y + d.y) / 4, z: (a.z + b2.z + c.z + d.z) / 4 };
      const out = { x: qc.x - axisMid.x, y: qc.y - axisMid.y, z: qc.z - axisMid.z };
      if (dot(n, out) < 0) n = { x: -n.x, y: -n.y, z: -n.z };
      const nw = norm(toWorld(n));
      const wa = toWorld(a), wb = toWorld(b2), wc = toWorld(c), wd = toWorld(d);
      const la = toLocal(a), lb = toLocal(b2), lc = toLocal(c), ld = toLocal(d);
      this.pushTri(wa, wb, wc, la, lb, lc, nw, col, 1);
      this.pushTri(wa, wc, wd, la, lc, ld, nw, col, 1);
    };
    for (let i = 0; i < hp.length && i < dirs.length; i++) {
      const pivot = hp[i];
      const dir = norm(dirs[i]);
      const helper: Vec3 = Math.abs(dir.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      const u = norm(cross(helper, dir));
      const v = norm(cross(dir, u));
      const cornersAt = (origin: Vec3, r: number): [Vec3, Vec3, Vec3, Vec3] => [
        add(origin, add(scale(u, r), scale(v, r))),
        add(origin, add(scale(u, -r), scale(v, r))),
        add(origin, add(scale(u, -r), scale(v, -r))),
        add(origin, add(scale(u, r), scale(v, -r))),
      ];
      // Сегмент орудия: усечённая призма от t0 до t1 с радиусами r0 → r1.
      const segment = (t0: number, t1: number, r0: number, r1: number, capEnd: boolean): void => {
        const p0 = add(pivot, scale(dir, t0));
        const p1 = add(pivot, scale(dir, t1));
        const c0 = cornersAt(p0, r0);
        const c1 = cornersAt(p1, r1);
        const mid = add(pivot, scale(dir, (t0 + t1) / 2));
        for (let k = 0; k < 4; k++) {
          const j = (k + 1) % 4;
          pushQuad(c0[k], c0[j], c1[j], c1[k], mid);
        }
        pushQuad(c0[0], c0[1], c0[2], c0[3], mid);
        if (capEnd) pushQuad(c1[0], c1[1], c1[2], c1[3], mid);
      };
      // Казённик (короткий утолщённый блок), ствол (сужается) и дульный срез.
      segment(0.0, len * 0.30, th * 1.7, th * 1.35, false);
      segment(len * 0.28, len * 0.84, th * 0.95, th * 0.62, false);
      segment(len * 0.82, len, th * 0.78, th * 0.7, true);
    }
  }

  /** Гарантировать место в буфере треугольников (в float). */
  private growTriFloats(extra: number): void {
    const next = new Float32Array(Math.max(this.triFloats.length * 2, this.triUsed + extra + 1024));
    next.set(this.triFloats.subarray(0, this.triUsed));
    this.triFloats = next;
  }

  private pushTri(
    a: Vec3, b: Vec3, c: Vec3,
    la: Vec3, lb: Vec3, lc: Vec3,
    n: Vec3,
    col: [number, number, number, number],
    metalness: number,
  ): void {
    if (this.triUsed + 42 > this.triFloats.length) this.growTriFloats(42);
    const out = this.triFloats;
    let o = this.triUsed;
    const write = (p: Vec3, l: Vec3): void => {
      out[o++] = p.x; out[o++] = p.y; out[o++] = p.z;
      out[o++] = col[0]; out[o++] = col[1]; out[o++] = col[2]; out[o++] = col[3];
      out[o++] = n.x; out[o++] = n.y; out[o++] = n.z;
      out[o++] = l.x; out[o++] = l.y; out[o++] = l.z;
      out[o++] = metalness;
    };
    write(a, la);
    write(b, lb);
    write(c, lc);
    this.triUsed = o;
  }

  private pushLine(a: Vec3, b: Vec3, col: [number, number, number, number]): void {
    if (this.lineUsed + 28 > this.lineFloats.length) {
      const next = new Float32Array(this.lineFloats.length * 2);
      next.set(this.lineFloats.subarray(0, this.lineUsed));
      this.lineFloats = next;
    }
    const out = this.lineFloats;
    let o = this.lineUsed;
    const write = (p: Vec3): void => {
      out[o++] = p.x; out[o++] = p.y; out[o++] = p.z;
      out[o++] = col[0]; out[o++] = col[1]; out[o++] = col[2]; out[o++] = col[3];
      out[o++] = 0; out[o++] = 0; out[o++] = 0;
      out[o++] = 0; out[o++] = 0; out[o++] = 0; out[o++] = 0;
    };
    write(a);
    write(b);
    this.lineUsed = o;
  }

  /** Точечный спрайт аддитивного свечения: размер в пикселях кладётся в normal.x. */
  private pushGlowPoint(p: Vec3, col: [number, number, number, number], pixelSize: number): void {
    if (this.glowUsed + 14 > this.glowFloats.length) {
      const next = new Float32Array(this.glowFloats.length * 2);
      next.set(this.glowFloats.subarray(0, this.glowUsed));
      this.glowFloats = next;
    }
    const out = this.glowFloats;
    let o = this.glowUsed;
    out[o++] = p.x; out[o++] = p.y; out[o++] = p.z;
    out[o++] = col[0]; out[o++] = col[1]; out[o++] = col[2]; out[o++] = col[3];
    out[o++] = pixelSize; out[o++] = 0; out[o++] = 0;
    out[o++] = 0; out[o++] = 0; out[o++] = 0; out[o++] = 0;
    this.glowUsed = o;
  }
}

