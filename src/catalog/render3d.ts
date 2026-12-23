// Общий софтверный 3D-рендерер на Canvas 2D: используется страницей-каталогом
// (objects.html) и редактором моделей (editor.html). Не зависит от DOM/WebGL и
// от игрового цикла: принимает ModelDef, готовит треугольники по граням
// (как это делает игровой WebGL-рендер) и рисует их с плоским освещением.

import type { ModelDef, Vec3 } from '../core/models';

export function addV(a: Vec3, b: Vec3): Vec3 { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
export function subV(a: Vec3, b: Vec3): Vec3 { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
export function scaleV(a: Vec3, k: number): Vec3 { return { x: a.x * k, y: a.y * k, z: a.z * k }; }
export function crossV(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function dotV(a: Vec3, b: Vec3): number { return a.x * b.x + a.y * b.y + a.z * b.z; }
export function lenV(a: Vec3): number { return Math.hypot(a.x, a.y, a.z); }
export function normV(a: Vec3): Vec3 {
  const l = lenV(a);
  return l < 1e-9 ? { x: 0, y: 0, z: 1 } : { x: a.x / l, y: a.y / l, z: a.z / l };
}
export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export interface Dims {
  /** Габарит по X (размах крыльев / ширина). */
  width: number;
  /** Габарит по Y (высота). */
  height: number;
  /** Габарит по Z (длина от кормы до носа). */
  length: number;
  center: Vec3;
}

export interface PreparedTri {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  n: Vec3;
  tint: [number, number, number];
  twoSided: boolean;
}

/** Габариты модели по её вершинам. */
export function measureDims(model: Pick<ModelDef, 'vertices'>): Dims {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const v of model.vertices) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }
  if (!Number.isFinite(minX)) {
    return { width: 0, height: 0, length: 0, center: { x: 0, y: 0, z: 0 } };
  }
  return {
    width: maxX - minX,
    height: maxY - minY,
    length: maxZ - minZ,
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 },
  };
}

/** Подготовить треугольники модели относительно её центра (для проекции). */
export function buildTriangles(model: ModelDef, center: Vec3): PreparedTri[] {
  const tris: PreparedTri[] = [];
  const rel = (v: Vec3): Vec3 => subV(v, center);
  for (const face of model.faces) {
    let normal: Vec3 | null = face.normal ? normV(face.normal) : null;
    const twoSided = normal === null || face.twoSided === true;
    if (!normal) {
      const t0 = face.triangles[0];
      if (!t0) continue;
      const a = model.vertices[t0[0]];
      const b = model.vertices[t0[1]];
      if (!a || !b) continue;
      const c = t0[2] >= 0 ? model.vertices[t0[2]] : null;
      let cc: Vec3;
      if (c) {
        cc = c;
      } else {
        let cx = 0, cy = 0, cz = 0;
        for (const vi of face.vertices) {
          const v = model.vertices[vi];
          cx += v.x; cy += v.y; cz += v.z;
        }
        const n = Math.max(1, face.vertices.length);
        cc = { x: cx / n, y: cy / n, z: cz / n };
      }
      normal = normV(crossV(subV(b, a), subV(cc, a)));
    }
    const n = normal;
    const tint: [number, number, number] = face.tint ? [face.tint[0], face.tint[1], face.tint[2]] : [1, 1, 1];
    if (face.explicit && face.explicit.length > 0) {
      for (const [ia, ib, ic] of face.explicit) {
        const a = model.vertices[ia];
        const b = model.vertices[ib];
        const c = model.vertices[ic];
        if (!a || !b || !c) continue;
        tris.push({ a: rel(a), b: rel(b), c: rel(c), n, tint, twoSided });
      }
      continue;
    }
    // Центр грани — среднее её вершин (веер треугольников оригинальных моделей).
    let cx = 0, cy = 0, cz = 0;
    for (const vi of face.vertices) {
      const v = model.vertices[vi];
      cx += v.x; cy += v.y; cz += v.z;
    }
    const count = Math.max(1, face.vertices.length);
    const centerRel = rel({ x: cx / count, y: cy / count, z: cz / count });
    for (const t of face.triangles) {
      const a = model.vertices[t[0]];
      const b = model.vertices[t[1]];
      if (!a || !b) continue;
      const c = t[2] >= 0 ? model.vertices[t[2]] : null;
      tris.push({
        a: rel(a),
        b: rel(b),
        c: c ? rel(c) : centerRel,
        n,
        tint,
        twoSided,
      });
    }
  }
  return tris;
}

export interface Camera {
  r: Vec3;
  d: Vec3;
  f: Vec3;
  light: Vec3;
  scale: number;
  cx: number;
  cy: number;
  target: Vec3;
}

const VIEW_WORLD_UP: Vec3 = { x: 0, y: -1, z: 0 };

/** Ортографическая камера: yaw/pitch вокруг цели, масштаб px на единицу. */
export function makeCamera(target: Vec3, yaw: number, pitch: number, scale: number, cx: number, cy: number): Camera {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  // Направление от цели к глазу: +Z — перед модели, +X — правый борт, экранный верх — -Y.
  const dir: Vec3 = {
    x: Math.sin(yaw) * cp,
    y: -sp,
    z: Math.cos(yaw) * cp,
  };
  const f = normV(scaleV(dir, -1));
  let r = crossV(f, VIEW_WORLD_UP);
  if (lenV(r) < 1e-5) r = { x: 1, y: 0, z: 0 };
  r = normV(r);
  const d = normV(crossV(f, r));
  // Свет сверху-слева и со стороны камеры.
  const light = normV(addV(scaleV(r, -0.45), addV(scaleV(d, -0.65), scaleV(f, -0.6))));
  return { r, d, f, light, scale, cx, cy, target };
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

export function projectPoint(cam: Camera, p: Vec3): ProjectedPoint {
  const rx = p.x - cam.target.x;
  const ry = p.y - cam.target.y;
  const rz = p.z - cam.target.z;
  return {
    x: cam.cx + (rx * cam.r.x + ry * cam.r.y + rz * cam.r.z) * cam.scale,
    y: cam.cy + (rx * cam.d.x + ry * cam.d.y + rz * cam.d.z) * cam.scale,
    depth: rx * cam.f.x + ry * cam.f.y + rz * cam.f.z,
  };
}

interface ScreenTri {
  x1: number; y1: number; x2: number; y2: number; x3: number; y3: number;
  depth: number;
  color: string;
}

/** Нарисовать подготовленные треугольники модели с плоским освещением. */
export function drawPreparedModel(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  tris: readonly PreparedTri[],
  baseColor: [number, number, number],
  offset: Vec3 = { x: 0, y: 0, z: 0 },
): void {
  const list: ScreenTri[] = [];
  for (const t of tris) {
    let nx = t.n.x, ny = t.n.y, nz = t.n.z;
    const nf = nx * cam.f.x + ny * cam.f.y + nz * cam.f.z;
    if (t.twoSided) {
      if (nf > 0) { nx = -nx; ny = -ny; nz = -nz; }
    } else if (nf >= 0) {
      continue; // грань отвёрнута от камеры
    }
    const ndl = nx * cam.light.x + ny * cam.light.y + nz * cam.light.z;
    const diff = Math.max(0, ndl);
    const shade = 0.34 + 0.72 * diff + 0.08 * Math.pow(diff, 5);
    const pa = projectPoint(cam, { x: t.a.x + offset.x, y: t.a.y + offset.y, z: t.a.z + offset.z });
    const pb = projectPoint(cam, { x: t.b.x + offset.x, y: t.b.y + offset.y, z: t.b.z + offset.z });
    const pc = projectPoint(cam, { x: t.c.x + offset.x, y: t.c.y + offset.y, z: t.c.z + offset.z });
    const r = Math.round(clamp01(baseColor[0] * t.tint[0] * shade) * 255);
    const g = Math.round(clamp01(baseColor[1] * t.tint[1] * shade) * 255);
    const b = Math.round(clamp01(baseColor[2] * t.tint[2] * shade) * 255);
    list.push({
      x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, x3: pc.x, y3: pc.y,
      depth: (pa.depth + pb.depth + pc.depth) / 3,
      color: `rgb(${r},${g},${b})`,
    });
  }
  list.sort((a, b) => b.depth - a.depth);
  for (const t of list) {
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(t.x1, t.y1);
    ctx.lineTo(t.x2, t.y2);
    ctx.lineTo(t.x3, t.y3);
    ctx.closePath();
    ctx.fill();
  }
}

/** Габаритная рамка модели (относительно её центра). */
export function drawBBox(ctx: CanvasRenderingContext2D, cam: Camera, dims: Dims): void {
  const hx = dims.width / 2;
  const hy = dims.height / 2;
  const hz = dims.length / 2;
  const corners: Vec3[] = [
    { x: -hx, y: -hy, z: -hz }, { x: hx, y: -hy, z: -hz },
    { x: hx, y: -hy, z: hz }, { x: -hx, y: -hy, z: hz },
    { x: -hx, y: hy, z: -hz }, { x: hx, y: hy, z: -hz },
    { x: hx, y: hy, z: hz }, { x: -hx, y: hy, z: hz },
  ];
  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const pts = corners.map((p) => projectPoint(cam, p));
  ctx.save();
  ctx.strokeStyle = 'rgba(110, 220, 255, 0.42)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  for (const [a, b] of edges) {
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Масштабная линейка в левом нижнем углу. */
export function drawScaleBar(ctx: CanvasRenderingContext2D, W: number, H: number, scale: number): void {
  void W;
  const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20];
  let step = steps[steps.length - 1];
  for (const s of steps) {
    if (s * scale >= 90) { step = s; break; }
  }
  const len = step * scale;
  const x = 18;
  const y = H - 24;
  ctx.save();
  ctx.fillStyle = 'rgba(5, 9, 20, 0.74)';
  ctx.fillRect(10, y - 26, Math.max(128, len + 40), 36);
  ctx.strokeStyle = 'rgba(140, 220, 255, 0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  ctx.lineTo(x + len, y - 10);
  ctx.stroke();
  ctx.fillStyle = '#cfe8ff';
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`${step} ед.`, x + 2, y - 15);
  ctx.restore();
}

/** Пересечение луча с треугольниками модели (в локальных координатах, относительно center).
 *  Возвращает ближайшую точку попадания и нормаль грани либо null. */
export function raycastModel(
  tris: readonly PreparedTri[],
  origin: Vec3,
  dir: Vec3,
): { point: Vec3; normal: Vec3; distance: number } | null {
  const d = normV(dir);
  let best: { point: Vec3; normal: Vec3; distance: number } | null = null;
  const EPS = 1e-7;
  for (const t of tris) {
    const e1 = subV(t.b, t.a);
    const e2 = subV(t.c, t.a);
    const p = crossV(d, e2);
    const det = dotV(e1, p);
    if (Math.abs(det) < EPS) continue;
    const inv = 1 / det;
    const s = subV(origin, t.a);
    const u = dotV(s, p) * inv;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const q = crossV(s, e1);
    const v = dotV(d, q) * inv;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const dist = dotV(e2, q) * inv;
    if (dist <= 1e-6) continue;
    if (!best || dist < best.distance) {
      const point = addV(origin, scaleV(d, dist));
      best = { point, normal: { ...t.n }, distance: dist };
    }
  }
  return best;
}

// ------------------------------------------------------------------ вид 5 (третье лицо, как в игре)

/** Параметры камеры вида 5 (третье лицо) из игры (src/core/game.ts):
 *  камера позади и выше корабля, смотрит вперёд с наклоном вниз; FOV 48°. */
export const THIRD_PERSON_VIEW = {
  back: 5.5,
  up: 2.2,
  lookAhead: 4,
  fovDeg: 48,
} as const;

export interface PerspectiveCamera {
  eye: Vec3;
  r: Vec3;
  d: Vec3;
  f: Vec3;
  /** Фокусное расстояние в пикселях: (height / 2) / tan(fov / 2). */
  focal: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

/** Перспективная камера вида 5 для модели в начале координат (basis — identity):
 *  корабль в (0,0,0), нос +Z, верх −Y; камера в (0, −up, −back) смотрит в (0, 0, lookAhead). */
export function makeThirdPersonCamera(width: number, height: number): PerspectiveCamera {
  const { back, up, lookAhead, fovDeg } = THIRD_PERSON_VIEW;
  const eye: Vec3 = { x: 0, y: -up, z: -back };
  const look: Vec3 = { x: 0, y: 0, z: lookAhead };
  const f = normV(subV(look, eye));
  const r = normV(crossV({ x: 0, y: 1, z: 0 }, f));
  const d = normV(crossV(f, r));
  const focal = (height / 2) / Math.tan(((fovDeg * Math.PI) / 180) / 2);
  return { eye, r, d, f, focal, cx: width / 2, cy: height / 2, width, height };
}

export interface PerspectivePoint {
  x: number;
  y: number;
  depth: number;
}

/** Проекция точки перспективной камерой (как в WebGL-рендере игры). */
export function projectPerspective(cam: PerspectiveCamera, p: Vec3): PerspectivePoint {
  const rx = p.x - cam.eye.x;
  const ry = p.y - cam.eye.y;
  const rz = p.z - cam.eye.z;
  const depth = rx * cam.f.x + ry * cam.f.y + rz * cam.f.z;
  const z = Math.max(0.001, depth);
  const xr = rx * cam.r.x + ry * cam.r.y + rz * cam.r.z;
  const yd = rx * cam.d.x + ry * cam.d.y + rz * cam.d.z;
  return {
    x: cam.cx + (cam.focal * xr) / z,
    y: cam.cy + (cam.focal * yd) / z,
    depth,
  };
}

/** Нарисовать подготовленные треугольники модели перспективной камерой
 *  (вид 5 в игре): двусторонние грани видны с обеих сторон, ближние
 *  перекрывают дальние, освещение — как в софтверном рендере. */
export function drawPreparedModelPerspective(
  ctx: CanvasRenderingContext2D,
  cam: PerspectiveCamera,
  tris: readonly PreparedTri[],
  baseColor: [number, number, number],
  offset: Vec3 = { x: 0, y: 0, z: 0 },
): void {
  interface ScreenTri {
    x1: number; y1: number; x2: number; y2: number; x3: number; y3: number;
    depth: number;
    color: string;
  }
  // Свет сверху-слева и со стороны камеры (как в основном вьюпорте редактора).
  const light = normV(addV(scaleV(cam.r, -0.45), addV(scaleV(cam.d, -0.65), scaleV(cam.f, -0.6))));
  const list: ScreenTri[] = [];
  for (const t of tris) {
    const a = { x: t.a.x + offset.x, y: t.a.y + offset.y, z: t.a.z + offset.z };
    const b = { x: t.b.x + offset.x, y: t.b.y + offset.y, z: t.b.z + offset.z };
    const c = { x: t.c.x + offset.x, y: t.c.y + offset.y, z: t.c.z + offset.z };
    let nx = t.n.x, ny = t.n.y, nz = t.n.z;
    const cx = (a.x + b.x + c.x) / 3;
    const cy = (a.y + b.y + c.y) / 3;
    const cz = (a.z + b.z + c.z) / 3;
    const vx = cam.eye.x - cx, vy = cam.eye.y - cy, vz = cam.eye.z - cz;
    const facing = nx * vx + ny * vy + nz * vz;
    if (t.twoSided) {
      if (facing < 0) { nx = -nx; ny = -ny; nz = -nz; }
    } else if (facing <= 0) {
      continue; // грань отвёрнута от камеры
    }
    const pa = projectPerspective(cam, a);
    const pb = projectPerspective(cam, b);
    const pc = projectPerspective(cam, c);
    if (pa.depth <= 0.02 || pb.depth <= 0.02 || pc.depth <= 0.02) continue;
    const diff = Math.max(0, nx * light.x + ny * light.y + nz * light.z);
    const shade = 0.34 + 0.72 * diff + 0.08 * Math.pow(diff, 5);
    const r = Math.round(clamp01(baseColor[0] * t.tint[0] * shade) * 255);
    const g = Math.round(clamp01(baseColor[1] * t.tint[1] * shade) * 255);
    const bl = Math.round(clamp01(baseColor[2] * t.tint[2] * shade) * 255);
    list.push({
      x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, x3: pc.x, y3: pc.y,
      depth: (pa.depth + pb.depth + pc.depth) / 3,
      color: `rgb(${r},${g},${bl})`,
    });
  }
  list.sort((p, q) => q.depth - p.depth);
  for (const t of list) {
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(t.x1, t.y1);
    ctx.lineTo(t.x2, t.y2);
    ctx.lineTo(t.x3, t.y3);
    ctx.closePath();
    ctx.fill();
  }
}
