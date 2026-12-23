// Описания и геометрия 23 моделей Elite 3 (из TypedModelInitializers + ModelGeometry).

import rawModels from '../data/models.json';
import { ED_SHIP_SPECS, type EdShipFaction, type EdShipSpec } from './edShips';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ModelEdge {
  a: number;
  b: number;
  threshold: number;
  faces: number;
}

export interface ModelFace {
  normalIndex: number;
  normal: Vec3 | null;
  triangles: Array<[number, number, number]>;
  vertices: number[];
  /** Если задано — рендерятся именно эти треугольники (индексы вершин модели),
   *  а не веер от центра грани (нужно для граней с вырезом, например шлюза станции). */
  explicit?: Array<[number, number, number]>;
  /** Множитель базового цвета грани (тёмный тоннель, яркие огни и т.п.). */
  tint?: [number, number, number];
  /** Двусторонняя грань: видна с обеих сторон (импортированные модели, STL с
   *  произвольным обходом вершин). Освещение использует нормаль к наблюдателю. */
  twoSided?: boolean;
}

export interface ModelDef {
  id: number;
  name: string;
  title: string;
  description: string;
  class: number;
  catalogFlags: number;
  cargo: number;
  collision: number;
  laserChance: number;
  vertexCount: number;
  edgeCount: number;
  normalCount: number;
  maxSpeed: number;
  maxEnergy: number;
  bounty: number;
  launchMask: number;
  dotDistance: number;
  flags: number;
  normalScale: number;
  laserVertex: number;
  rating: number;
  vertices: Vec3[];
  edges: ModelEdge[];
  normals: Vec3[];
  faces: ModelFace[];
  /** Точки установки турелей/орудий (локальные координаты модели). */
  hardpoints?: Vec3[];
  /** Точки вылета из шлюза/ангара (локальные координаты модели). */
  hangarBays?: Vec3[];
  /** Точки мигающих маячков (локальные координаты модели). */
  beacons?: Vec3[];
  /** Сопла двигателей: позиция и направление истечения (локальные координаты). */
  exhausts?: ExhaustPoint[];
  /** Метаданные пользовательской модели (загруженной через редактор). */
  custom?: CustomModelMeta;
}

/** Сопло двигателя: точка на корпусе и направление выхлопа (локальные координаты). */
export interface ExhaustPoint {
  pos: Vec3;
  dir: Vec3;
  /** Относительный размер факела (1 — обычный). */
  scale?: number;
}

/** Метаданные пользовательской модели (редактор моделей). */
export interface CustomModelMeta {
  faction: 'empire' | 'trade' | 'pirates';
  role: 'trader' | 'combat' | 'explorer' | 'liner';
  sourceFile?: string;
  createdAt?: number;
}

export const MODEL_IDS = {
  Coriolis: 0,
  Missile: 1,
  EscapePod: 2,
  Alloys: 3,
  Cargo: 4,
  Minerals: 5,
  Asteroid: 6,
  AsteroidArmed: 7,
  Viper: 8,
  CobraTrader: 9,
  PythonTrader: 10,
  PythonPirate: 11,
  CobraPirate: 12,
  Asp: 13,
  FerDeLance: 14,
  Thargoid: 15,
  Sidewinder: 16,
  Adder: 17,
  Tharglet: 18,
  Thargoid6: 19,
  Fighter1: 20,
  Fighter2: 21,
  Krait: 22,
  PoliceCruiser: 23,
  MilitaryTransport: 24,
  ImperialBattleship: 25,
  ImperialFighter: 26,
  ThargoidDreadnought: 27,
  MiningAsteroid: 28,
  PirateCarrier: 29,
} as const;

/** Множитель размера станции Coriolis (модель 0) относительно исходной геометрии. */
export const CORIOLIS_SCALE = 4;

function normalize(v: Vec3): Vec3 | null {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) return null;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Состыковочный шлюз станции Coriolis (модель 0): вырез в передней грани
 * (нормаль +Z, грань 8) и углублённый тоннель — стены, тёмный торец и
 * световой портал в конце. Координаты — в «сырых» единицах модели (1/256).
 */
function addCoriolisTunnel(vertices: Vec3[], faces: ModelFace[], normals: Vec3[]): void {
  const V = (x: number, y: number, z: number): number => {
    vertices.push({ x: x / 256, y: y / 256, z: z / 256 });
    return vertices.length - 1;
  };
  // Внутренние углы тоннеля на глубине z=40 (вход — z=160)
  const i16 = V(10, -30, 40);
  const i17 = V(10, 30, 40);
  const i18 = V(-10, 30, 40);
  const i19 = V(-10, -30, 40);
  // Средние углы (z=100): деление стен на две секции даёт градиент глубины
  const m24 = V(10, -30, 100);
  const m25 = V(10, 30, 100);
  const m26 = V(-10, 30, 100);
  const m27 = V(-10, -30, 100);
  // Световой портал чуть впереди торца
  const p20 = V(4, -12, 41);
  const p21 = V(4, 12, 41);
  const p22 = V(-4, 12, 41);
  const p23 = V(-4, -12, 41);

  // Передняя грань 8 (ромб z=160) — с прямоугольным вырезом под шлюз.
  // Вершины модели: 8 (0,160), 0 (160,0), 10 (0,-160), 2 (-160,0),
  // 13 (10,30), 12 (10,-30), 15 (-10,-30), 14 (-10,30).
  const front = faces.find((f) => f.normalIndex === 8);
  if (front) {
    const ring: Array<[number, number, number]> = [
      [8, 0, 13], [8, 13, 14],
      [0, 12, 13], [0, 10, 12],
      [10, 15, 12], [10, 2, 15],
      [2, 14, 15], [2, 8, 14],
    ];
    front.explicit = ring;
    front.triangles = ring.map(([a, b]) => [a, b, -1] as [number, number, number]);
    front.vertices = [8, 0, 10, 2, 13, 12, 15, 14];
  }

  let normalIndex = normals.length;
  const addFace = (
    normal: Vec3,
    explicit: Array<[number, number, number]>,
    tint?: [number, number, number],
  ): void => {
    faces.push({
      normalIndex: normalIndex++,
      normal,
      triangles: explicit.map(([a, b]) => [a, b, -1] as [number, number, number]),
      vertices: [...new Set(explicit.flat())],
      explicit,
      tint,
    });
  };
  const wallNear: [number, number, number] = [0.88, 0.94, 1.08];
  const wallFar: [number, number, number] = [0.48, 0.54, 0.68];
  // Стены тоннеля (нормали внутрь — к оси шлюза), две секции по глубине
  if (front) {
    addFace({ x: -1, y: 0, z: 0 }, [[12, 13, m25], [12, m25, m24]], wallNear);
    addFace({ x: -1, y: 0, z: 0 }, [[m24, m25, i17], [m24, i17, i16]], wallFar);
    addFace({ x: 1, y: 0, z: 0 }, [[15, 14, m26], [15, m26, m27]], wallNear);
    addFace({ x: 1, y: 0, z: 0 }, [[m27, m26, i18], [m27, i18, i19]], wallFar);
    addFace({ x: 0, y: -1, z: 0 }, [[13, 14, m26], [13, m26, m25]], wallNear);
    addFace({ x: 0, y: -1, z: 0 }, [[m25, m26, i18], [m25, i18, i17]], wallFar);
    addFace({ x: 0, y: 1, z: 0 }, [[12, 15, m27], [12, m27, m24]], wallNear);
    addFace({ x: 0, y: 1, z: 0 }, [[m24, m27, i19], [m24, i19, i16]], wallFar);
    // Тёмный торец и яркий портал в конце тоннеля
    addFace({ x: 0, y: 0, z: 1 }, [[i16, i17, i18], [i16, i18, i19]], [0.22, 0.26, 0.36]);
    addFace({ x: 0, y: 0, z: 1 }, [[p20, p21, p22], [p20, p22, p23]], [2.6, 2.2, 1.4]);
  }
}

interface StationHullBase {
  vertices: Vec3[];
  faces: ModelFace[];
  normals: Vec3[];
}

function buildModels(): ModelDef[] {
  const list = rawModels as unknown as Array<Record<string, unknown>>;
  let stationHull: StationHullBase | null = null;
  const models: ModelDef[] = list.map((m) => {
    const rawVerts = m.vertices as Array<{ x: number; y: number; z: number }>;
    const rawEdges = m.edges as Array<{ a: number; b: number; threshold: number; faces: number }>;
    const rawNormals = m.normals as Array<{ x: number; y: number; z: number }>;
    const normals = rawNormals.map((n) => normalize({ x: n.x, y: n.y, z: n.z }) ?? { x: 0, y: 0, z: 1 });

    // Масштаб: 1 игровая единица = 256 "сырых" единиц модели
    const vertices: Vec3[] = rawVerts.map((v) => ({
      x: v.x / 256,
      y: v.y / 256,
      z: v.z / 256,
    }));

    const edges: ModelEdge[] = rawEdges.map((e) => ({
      a: e.a, b: e.b, threshold: e.threshold, faces: e.faces,
    }));

    // Группируем рёбра по граням и строим треугольные «веера» от центра грани
    const faceEdges = new Map<number, Array<[number, number]>>();
    for (const e of edges) {
      const f1 = e.faces & 0x0f;
      const f2 = (e.faces >> 4) & 0x0f;
      // Если обе тетрады указывают на одну грань (детальные рёбра),
      // ребро учитывается один раз.
      const faceIds = f1 === f2 ? [f1] : [f1, f2];
      for (const f of faceIds) {
        if (f === 0x0f) continue;
        if (!faceEdges.has(f)) faceEdges.set(f, []);
        faceEdges.get(f)!.push([e.a, e.b]);
      }
    }

    const faces: ModelFace[] = [];
    for (const [f, es] of faceEdges) {
      const idxSet = new Set<number>();
      for (const [a, b] of es) {
        idxSet.add(a);
        idxSet.add(b);
      }
      const verts = [...idxSet];
      const center = { x: 0, y: 0, z: 0 };
      for (const vi of verts) {
        center.x += vertices[vi].x;
        center.y += vertices[vi].y;
        center.z += vertices[vi].z;
      }
      center.x /= verts.length;
      center.y /= verts.length;
      center.z /= verts.length;
      const centerIndex = vertices.length + faces.length; // вычисляется в рендере отдельно
      void centerIndex;
      const triangles: Array<[number, number, number]> = es.map(([a, b]) => [a, b, -1]); // -1 = центр грани
      faces.push({
        normalIndex: f,
        normal: f < normals.length ? normals[f] : null,
        triangles,
        vertices: verts,
      });
    }

    // Состыковочный шлюз станции Coriolis (модель 0): проём в передней грани
    // (нормаль +Z, грань 8) с углублённым тоннелем — стены, тёмный торец и
    // световой портал в конце. Без выреза грань рисовалась бы просто
    // прямоугольником на плоскости.
    if ((m.id as number) === 0 && faces.some((f) => f.normalIndex === 8)) {
      // Исходный замкнутый корпус станции (до выреза шлюза) — основа для
      // модели астероида с шахтой.
      stationHull = {
        vertices: vertices.map((v) => ({ ...v })),
        faces: faces.map((f) => ({
          normalIndex: f.normalIndex,
          normal: f.normal ? { ...f.normal } : null,
          triangles: f.triangles.map((t) => [...t] as [number, number, number]),
          vertices: [...f.vertices],
          explicit: f.explicit ? f.explicit.map((t) => [...t] as [number, number, number]) : undefined,
          tint: f.tint ? ([...f.tint] as [number, number, number]) : undefined,
        })),
        normals: normals.map((n) => ({ ...n })),
      };
      addCoriolisTunnel(vertices, faces, normals);
      // Станция Coriolis (и корпус-основа таргонской базы) вчетверо больше исходной геометрии.
      for (const v of vertices) {
        v.x *= CORIOLIS_SCALE;
        v.y *= CORIOLIS_SCALE;
        v.z *= CORIOLIS_SCALE;
      }
    }

    const modelId = m.id as number;
    return {
      id: modelId,
      name: m.name as string,
      title: m.title as string,
      description: m.description as string,
      class: m.class as number,
      catalogFlags: m.catalogFlags as number,
      cargo: m.cargo as number,
      collision: (m.collision as number) * (modelId === 0 ? CORIOLIS_SCALE : 1),
      laserChance: m.laserChance as number,
      vertexCount: m.vertexCount as number,
      edgeCount: m.edgeCount as number,
      normalCount: m.normalCount as number,
      maxSpeed: m.maxSpeed as number,
      maxEnergy: m.maxEnergy as number,
      bounty: m.bounty as number,
      launchMask: m.launchMask as number,
      dotDistance: m.dotDistance as number,
      flags: m.flags as number,
      normalScale: m.normalScale as number,
      laserVertex: m.laserVertex as number,
      rating: m.rating as number,
      vertices,
      edges,
      normals,
      faces,
    } satisfies ModelDef;
  });
  // Новые (сгенерированные) корабли добавляются после оригинальных 23 моделей.
  const cobra = models.find((m) => m.id === 9) ?? models[0];
  models.push(buildPoliceCruiserModel(modelRadius(cobra) * 10));
  models.push(buildMilitaryTransportModel(modelRadius(cobra) * 6));
  models.push(buildImperialBattleshipModel(modelRadius(cobra) * 12));
  models.push(buildImperialFighterModel(modelRadius(cobra) * 1.15));
  models.push(buildThargoidDreadnoughtModel(modelRadius(cobra) * 10));
  const station = models.find((m) => m.id === 0) ?? models[0];
  models.push(buildMiningAsteroidModel(stationHull!, modelRadius(station)));
  models.push(buildPirateCarrierModel(modelRadius(cobra) * 8));
  // Корабли Elite Dangerous (модели 30–60): процедурная геометрия по спецификации.
  for (const spec of ED_SHIP_SPECS) models.push(buildEdShipModel(spec));
  return models;
}

/**
 * Собирает модель из набора выпуклых многогранников (полигонов) в «сырых»
 * координатах (1/256 мировой единицы). Норнали ориентируются наружу от центра
 * каждого многогранника, рёбра строятся автоматически (всегда видимые —
 * скрытые сзади отсекаются z-буфером), итоговый размер нормируется на
 * заданный радиус (мировые единицы).
 */
interface SolidFace {
  loop: number[];
  tint?: [number, number, number];
  /** Явная нормаль (для внутренних стенок тоннеля); иначе — наружу от центра. */
  normal?: Vec3;
}

interface Solid {
  verts: Vec3[];
  faces: SolidFace[];
}

function makeBoxSolid(
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  tint?: [number, number, number],
): Solid {
  const verts: Vec3[] = [
    { x: x0, y: y0, z: z0 }, { x: x1, y: y0, z: z0 },
    { x: x1, y: y0, z: z1 }, { x: x0, y: y0, z: z1 },
    { x: x0, y: y1, z: z0 }, { x: x1, y: y1, z: z0 },
    { x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 },
  ];
  const loops = [
    [0, 1, 2, 3], [4, 7, 6, 5],
    [0, 4, 5, 1], [3, 2, 6, 7],
    [0, 3, 7, 4], [1, 5, 6, 2],
  ];
  return { verts, faces: loops.map((loop) => ({ loop, tint })) };
}

function newellNormal(pts: Vec3[]): Vec3 {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  return normalize({ x: nx, y: ny, z: nz }) ?? { x: 0, y: 1, z: 0 };
}

function averagePoints(pts: Vec3[]): Vec3 {
  let x = 0, y = 0, z = 0;
  for (const p of pts) { x += p.x; y += p.y; z += p.z; }
  const n = Math.max(1, pts.length);
  return { x: x / n, y: y / n, z: z / n };
}

function buildSolidModel(
  targetRadius: number,
  solids: Solid[],
  meta: Partial<ModelDef> & { id: number; name: string; title: string },
  extras?: { hardpoints?: Vec3[]; hangarBays?: Vec3[]; beacons?: Vec3[] },
): ModelDef {
  const rawVerts: Vec3[] = [];
  const faces: ModelFace[] = [];
  const normals: Vec3[] = [];
  for (const solid of solids) {
    const center = averagePoints(solid.verts);
    const offset = rawVerts.length;
    for (const v of solid.verts) rawVerts.push({ ...v });
    for (const face of solid.faces) {
      const pts = face.loop.map((i) => solid.verts[i]);
      let n: Vec3;
      if (face.normal) {
        // Явная нормаль (стенки/торец тоннеля): направление задаётся вручную.
        n = normalize({ ...face.normal }) ?? { x: 0, y: 1, z: 0 };
      } else {
        n = newellNormal(pts);
        const fc = averagePoints(pts);
        const out = (fc.x - center.x) * n.x + (fc.y - center.y) * n.y + (fc.z - center.z) * n.z;
        if (out < 0) n = { x: -n.x, y: -n.y, z: -n.z };
      }
      const indices = face.loop.map((i) => i + offset);
      const explicit: Array<[number, number, number]> = [];
      for (let k = 1; k + 1 < indices.length; k++) {
        explicit.push([indices[0], indices[k], indices[k + 1]]);
      }
      const normalIndex = faces.length;
      faces.push({
        normalIndex,
        normal: n,
        triangles: explicit,
        vertices: indices,
        explicit,
        tint: face.tint,
      });
      normals.push(n);
    }
  }
  let maxRaw = 0;
  for (const v of rawVerts) maxRaw = Math.max(maxRaw, Math.hypot(v.x, v.y, v.z));
  const k = maxRaw > 1e-6 ? targetRadius / maxRaw : 1;
  const vertices: Vec3[] = rawVerts.map((v) => ({ x: v.x * k, y: v.y * k, z: v.z * k }));
  const toModel = (v: Vec3): Vec3 => ({ x: v.x * k, y: v.y * k, z: v.z * k });
  const hardpoints = extras?.hardpoints?.map(toModel);
  const hangarBays = extras?.hangarBays?.map(toModel);
  const beacons = extras?.beacons?.map(toModel);
  const edgeMap = new Map<string, { a: number; b: number }>();
  for (const face of faces) {
    const vs = face.vertices;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i], b = vs[(i + 1) % vs.length];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!edgeMap.has(key)) edgeMap.set(key, { a, b });
    }
  }
  const edges: ModelEdge[] = [...edgeMap.values()].map((e) => ({
    a: e.a, b: e.b, threshold: 31, faces: 0x0f,
  }));
  return {
    id: meta.id,
    name: meta.name,
    title: meta.title,
    description: meta.description ?? '',
    class: meta.class ?? 0,
    catalogFlags: meta.catalogFlags ?? 0,
    cargo: meta.cargo ?? 0,
    collision: meta.collision ?? 255,
    laserChance: meta.laserChance ?? 0,
    vertexCount: vertices.length,
    edgeCount: edges.length,
    normalCount: normals.length,
    maxSpeed: meta.maxSpeed ?? 16,
    maxEnergy: meta.maxEnergy ?? 255,
    bounty: meta.bounty ?? 0,
    launchMask: meta.launchMask ?? 0,
    dotDistance: meta.dotDistance ?? 31,
    flags: meta.flags ?? 0,
    normalScale: meta.normalScale ?? 1,
    laserVertex: meta.laserVertex ?? 0,
    rating: meta.rating ?? 0,
    vertices,
    edges,
    normals,
    faces,
    hardpoints,
    hangarBays,
    beacons,
  };
}

/** Усечённая пирамида (призма с прямоугольными основаниями) для надстроек. */
function makeFrustumSolid(
  bottom: { x0: number; x1: number; y: number; z0: number; z1: number },
  top: { x0: number; x1: number; y: number; z0: number; z1: number },
  tint?: [number, number, number],
): Solid {
  const bottomLoop: Vec3[] = [
    { x: bottom.x0, y: bottom.y, z: bottom.z0 },
    { x: bottom.x1, y: bottom.y, z: bottom.z0 },
    { x: bottom.x1, y: bottom.y, z: bottom.z1 },
    { x: bottom.x0, y: bottom.y, z: bottom.z1 },
  ];
  const topLoop: Vec3[] = [
    { x: top.x0, y: top.y, z: top.z0 },
    { x: top.x1, y: top.y, z: top.z0 },
    { x: top.x1, y: top.y, z: top.z1 },
    { x: top.x0, y: top.y, z: top.z1 },
  ];
  const verts = [...bottomLoop, ...topLoop];
  const n = bottomLoop.length;
  const faces: SolidFace[] = [
    { loop: bottomLoop.map((_, i) => i), tint },
    { loop: topLoop.map((_, i) => i + n), tint },
  ];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ loop: [i, j, n + j, n + i], tint });
  }
  return { verts, faces };
}

/** Насколько крейсер толще по вертикали (ось Y) относительно исходных пропорций. */
const CRUISER_THICKNESS = 4 / 3;

/**
 * Турельная установка: неподвижное основание на грани корпуса. Стволы
 * рисуются динамически и вращаются вслед за целью (см. gl.ts buildTurrets).
 * Возвращает точку вращения (pivot) в локальных координатах модели.
 */
function makeTurretBase(
  cx: number, cy: number, cz: number,
  out: { pivot: Vec3 },
): Solid {
  // Компактная орудийная тумба: небольшой короб на грани, ось вращения — вверху.
  out.pivot = { x: cx, y: cy - 16, z: cz };
  return makeBoxSolid(cx - 24, cx + 24, cy - 20, cy + 10, cz - 28, cz + 28);
}

/**
 * Полицейский крейсер Галактической империи (модель 23): гранёный клин в духе
 * звёздного разрушителя (Imperial One) — призматический корпус с продольным
 * гребнем по верху и килем по низу, ступенчатая надстройка с рубкой и двумя
 * куполами генераторов щита, три двигателя в корме. Снизу — шлюз-ангар с
 * вырезом и тоннелем (как у станции), из которого вылетают полицейские
 * корабли. По два орудийных турели на каждом борту (4 всего). Размер — 10×
 * радиуса базовой Cobra Mk III (модель 9), толщина +1/3.
 */
function buildPoliceCruiserModel(targetRadius: number): ModelDef {
  const solids: Solid[] = [];
  const rawHardpoints: Vec3[] = [];
  const rawBays: Vec3[] = [];

  // Корпус: призматический клин с шестиугольным сечением — гребень сверху,
  // боковые грани и киль снизу. Нос-остриё к +Z, расширение к корме.
  interface HullSection { z: number; hw: number; xr: number; yT: number; yU: number; yL: number; yB: number; }
  const secA: HullSection = { z: 2350, hw: 210, xr: 120, yT: -55, yU: -28, yL: -8, yB: 45 };
  const secB: HullSection = { z: 850, hw: 680, xr: 450, yT: -115, yU: -65, yL: -30, yB: 105 };
  const secC: HullSection = { z: -1400, hw: 1250, xr: 820, yT: -160, yU: -85, yL: -35, yB: 130 };
  const interpSection = (z: number): HullSection => {
    const t = (secB.z - z) / (secB.z - secC.z);
    return {
      z,
      hw: secB.hw + (secC.hw - secB.hw) * t,
      xr: secB.xr + (secC.xr - secB.xr) * t,
      yT: secB.yT + (secC.yT - secB.yT) * t,
      yU: secB.yU + (secC.yU - secB.yU) * t,
      yL: secB.yL + (secC.yL - secB.yL) * t,
      yB: secB.yB + (secC.yB - secB.yB) * t,
    };
  };
  // Параметры выреза-ангара в днище (до масштабирования толщины).
  const bayFrontZ = 560;   // передняя кромка выреза (ближе к носу)
  const bayBackZ = -140;   // задняя кромка
  const bayHalfW = 92;     // полуширина проёма по X
  const bayCeilY = -30;    // потолок ниши (внутри корпуса, вверх от киля)
  const bayPortalHalfW = 42;
  const bayPortalHalfL = 120;
  const bayPortalZc = (bayFrontZ + bayBackZ) / 2;

  const sections: HullSection[] = [secA, secB, interpSection(bayFrontZ), interpSection(bayBackZ), secC];
  const hullVerts: Vec3[] = [{ x: 0, y: -14, z: 3000 }]; // остриё носа
  const loops: number[][] = [];
  for (const st of sections) {
    const base = hullVerts.length;
    hullVerts.push({ x: 0, y: st.yT, z: st.z }); // гребень
    hullVerts.push({ x: st.xr, y: st.yU, z: st.z }); // верх правая грань
    hullVerts.push({ x: st.hw, y: st.yL, z: st.z }); // правый борт
    hullVerts.push({ x: 0, y: st.yB, z: st.z }); // киль
    hullVerts.push({ x: -st.hw, y: st.yL, z: st.z }); // левый борт
    hullVerts.push({ x: -st.xr, y: st.yU, z: st.z }); // верх левая грань
    loops.push([base, base + 1, base + 2, base + 3, base + 4, base + 5]);
  }
  const bayFrontIdx = 2; // индекс сечения среза bayFrontZ в loops
  const bayBackIdx = 3;
  const hullFaces: SolidFace[] = [];
  // Нос: веер треугольников от острия к первому сечению.
  for (let i = 0; i < 6; i++) {
    hullFaces.push({ loop: [0, loops[0][i], loops[0][(i + 1) % 6]] });
  }
  // Борта между сечениями (призматические грани); в полосе выреза нижние
  // грани (i=2 — правый скат, i=3 — левый скат) не рисуются — там проём.
  for (let k = 0; k + 1 < loops.length; k++) {
    const a = loops[k];
    const b = loops[k + 1];
    for (let i = 0; i < 6; i++) {
      if (k === bayFrontIdx && (i === 2 || i === 3)) continue;
      const j = (i + 1) % 6;
      hullFaces.push({ loop: [a[i], a[j], b[j], b[i]] });
    }
  }
  // Остатки нижних скатов в полосе выреза (по сторонам от проёма).
  const addHullVert = (x: number, y: number, z: number): number => {
    hullVerts.push({ x, y, z });
    return hullVerts.length - 1;
  };
  const rimY = (st: HullSection, x: number): number => st.yB + (Math.abs(x) / st.hw) * (st.yL - st.yB);
  const fwdSec = sections[bayFrontIdx]; // bayFrontZ (ближе к носу, z больше)
  const backSec = sections[bayBackIdx];
  // Внимание: в loops порядок сечений — [secA(+Z), secB, bayFront, bayBack, secC].
  const rimRF = addHullVert(bayHalfW, rimY(fwdSec, bayHalfW), bayFrontZ);
  const rimRB = addHullVert(bayHalfW, rimY(backSec, bayHalfW), bayBackZ);
  const rimLF = addHullVert(-bayHalfW, rimY(fwdSec, bayHalfW), bayFrontZ);
  const rimLB = addHullVert(-bayHalfW, rimY(backSec, bayHalfW), bayBackZ);
  const loopF = loops[bayFrontIdx];
  const loopB = loops[bayBackIdx];
  // правый скат: борт - борт - кромка проёма - кромка проёма
  hullFaces.push({ loop: [loopF[2], loopB[2], rimRB, rimRF] });
  // левый скат
  hullFaces.push({ loop: [loopF[4], rimLF, rimLB, loopB[4]] });
  // Кормовой срез.
  hullFaces.push({ loop: [...loops[loops.length - 1]] });
  solids.push({ verts: hullVerts, faces: hullFaces });

  // Внутренность выреза: стенки, потолок и светящийся портал уходят внутрь
  // корпуса (вверх, к отрицательным Y) — это именно ниша в днище, а не
  // навесной короб.
  const yRF = rimY(fwdSec, bayHalfW);
  const yRB = rimY(backSec, bayHalfW);
  const yKF = fwdSec.yB;
  const yKB = backSec.yB;
  const recessVerts: Vec3[] = [
    { x: -bayHalfW, y: yRF, z: bayFrontZ }, // 0 rim L front
    { x: 0, y: yKF, z: bayFrontZ },         // 1 keel front
    { x: bayHalfW, y: yRF, z: bayFrontZ },  // 2 rim R front
    { x: -bayHalfW, y: bayCeilY, z: bayFrontZ }, // 3 ceil L front
    { x: 0, y: bayCeilY, z: bayFrontZ },         // 4 ceil M front
    { x: bayHalfW, y: bayCeilY, z: bayFrontZ },  // 5 ceil R front
    { x: -bayHalfW, y: yRB, z: bayBackZ },  // 6 rim L back
    { x: 0, y: yKB, z: bayBackZ },          // 7 keel back
    { x: bayHalfW, y: yRB, z: bayBackZ },   // 8 rim R back
    { x: -bayHalfW, y: bayCeilY, z: bayBackZ }, // 9 ceil L back
    { x: 0, y: bayCeilY, z: bayBackZ },         // 10 ceil M back
    { x: bayHalfW, y: bayCeilY, z: bayBackZ },  // 11 ceil R back
  ];
  // Потолок в переднем сечении тоже на bayCeilY.
  recessVerts[3] = { x: -bayHalfW, y: bayCeilY, z: bayFrontZ };
  recessVerts[4] = { x: 0, y: bayCeilY, z: bayFrontZ };
  recessVerts[5] = { x: bayHalfW, y: bayCeilY, z: bayFrontZ };
  const wallTint: [number, number, number] = [0.55, 0.62, 0.78];
  const recessFaces: SolidFace[] = [
    // боковые стенки (нормали внутрь ниши: к оси X=0)
    { loop: [0, 6, 9, 3], tint: wallTint, normal: { x: 1, y: 0, z: 0 } },
    { loop: [2, 5, 11, 8], tint: wallTint, normal: { x: -1, y: 0, z: 0 } },
    // передняя стенка (z=bayFrontZ, нормаль внутрь — к -Z)
    { loop: [4, 3, 0], tint: wallTint, normal: { x: 0, y: 0, z: -1 } },
    { loop: [4, 0, 1], tint: wallTint, normal: { x: 0, y: 0, z: -1 } },
    { loop: [4, 1, 2], tint: wallTint, normal: { x: 0, y: 0, z: -1 } },
    { loop: [4, 2, 5], tint: wallTint, normal: { x: 0, y: 0, z: -1 } },
    // задняя стенка (z=bayBackZ, нормаль внутрь — к +Z)
    { loop: [10, 11, 8], tint: wallTint, normal: { x: 0, y: 0, z: 1 } },
    { loop: [10, 8, 7], tint: wallTint, normal: { x: 0, y: 0, z: 1 } },
    { loop: [10, 7, 6], tint: wallTint, normal: { x: 0, y: 0, z: 1 } },
    { loop: [10, 6, 9], tint: wallTint, normal: { x: 0, y: 0, z: 1 } },
    // потолок ниши (смотрит вниз, +Y)
    { loop: [3, 4, 5, 11, 10, 9], tint: [0.3, 0.36, 0.5], normal: { x: 0, y: 1, z: 0 } },
  ];
  solids.push({ verts: recessVerts, faces: recessFaces });
  // Светящийся портал в глубине ниши (чуть ниже потолка, к проёму).
  const portalTint: [number, number, number] = [7.0, 5.8, 3.6];
  const portalY = bayCeilY + 5;
  const portalVerts: Vec3[] = [
    { x: -bayPortalHalfW, y: portalY, z: bayPortalZc + bayPortalHalfL },
    { x: bayPortalHalfW, y: portalY, z: bayPortalZc + bayPortalHalfL },
    { x: bayPortalHalfW, y: portalY, z: bayPortalZc - bayPortalHalfL },
    { x: -bayPortalHalfW, y: portalY, z: bayPortalZc - bayPortalHalfL },
  ];
  solids.push({
    verts: portalVerts,
    faces: [{ loop: [0, 1, 2, 3], tint: portalTint, normal: { x: 0, y: 1, z: 0 } }],
  });

  // Ступенчатая надстройка (трапециевидные ярусы) на верхней палубе у кормы.
  solids.push(makeFrustumSolid(
    { x0: -470, x1: 470, y: -125, z0: -1240, z1: -520 },
    { x0: -360, x1: 360, y: -420, z0: -1140, z1: -620 },
  ));
  solids.push(makeFrustumSolid(
    { x0: -300, x1: 300, y: -420, z0: -1120, z1: -660 },
    { x0: -230, x1: 230, y: -570, z0: -1070, z1: -720 },
  ));
  // Башня рубки: узкая шея и расширяющийся мостик.
  solids.push(makeFrustumSolid(
    { x0: -150, x1: 150, y: -570, z0: -1050, z1: -780 },
    { x0: -155, x1: 155, y: -760, z0: -1030, z1: -800 },
  ));
  solids.push(makeFrustumSolid(
    { x0: -160, x1: 160, y: -760, z0: -1040, z1: -790 },
    { x0: -290, x1: 290, y: -850, z0: -1080, z1: -760 },
  ));
  // Два купола генераторов щита на мостике (пирамиды).
  for (const cx of [-180, 180]) {
    const baseY = -850;
    const apexY = -975;
    const h = 75;
    const zc = -960;
    solids.push({
      verts: [
        { x: cx - h, y: baseY, z: zc - h },
        { x: cx + h, y: baseY, z: zc - h },
        { x: cx + h, y: baseY, z: zc + h },
        { x: cx - h, y: baseY, z: zc + h },
        { x: cx, y: apexY, z: zc },
      ],
      faces: [
        { loop: [0, 1, 4] }, { loop: [1, 2, 4] },
        { loop: [2, 3, 4] }, { loop: [3, 0, 4] },
      ],
    });
  }
  // Три двигателя в корме (светящиеся блоки).
  const engineTint: [number, number, number] = [1.6, 1.7, 2.0];
  solids.push(makeBoxSolid(-170, 170, -25, 75, -1470, -1340, engineTint));
  solids.push(makeBoxSolid(-760, -400, -25, 75, -1470, -1340, engineTint));
  solids.push(makeBoxSolid(400, 760, -25, 75, -1470, -1340, engineTint));

  // Орудийные турели: по две на каждом борту (на верхних наклонных гранях).
  // Точка на верхней грани корпуса между сечениями z=850 и z=-1400.
  const facePoint = (z: number): { x: number; y: number } => {
    const t = (850 - z) / (850 + 1400);
    const xr = 450 + (820 - 450) * t;
    const yT = -115 + (-160 + 115) * t;
    const yU = -65 + (-85 + 65) * t;
    const f = 0.55;
    return { x: xr * f, y: yT + (yU - yT) * f };
  };
  for (const z of [500, -200]) {
    const p = facePoint(z);
    for (const side of [1, -1] as const) {
      const tOut = { pivot: { x: 0, y: 0, z: 0 } };
      solids.push(makeTurretBase(side * p.x, p.y - 22, z, tOut));
      rawHardpoints.push({ ...tOut.pivot });
    }
  }

  // Точки вылета полиции — вдоль кромки выреза в днище.
  const bayMid = (bayFrontZ + bayBackZ) / 2;
  const baySpread = (bayFrontZ - bayBackZ) * 0.28;
  for (const dz of [-baySpread, 0, baySpread]) {
    const z = bayMid + dz;
    const sec = interpSection(z);
    rawBays.push({ x: 0, y: sec.yB + 6, z });
  }

  // На треть толще: растягиваем всё по локальной оси Y.
  for (const solid of solids) {
    for (const v of solid.verts) v.y *= CRUISER_THICKNESS;
  }
  for (const h of rawHardpoints) h.y *= CRUISER_THICKNESS;
  for (const b of rawBays) b.y *= CRUISER_THICKNESS;

  return buildSolidModel(targetRadius, solids, {
    id: 23,
    name: 'PoliceCruiser',
    title: 'Полицейский крейсер',
    description:
      'Полицейский крейсер Галактической империи — носитель полицейских кораблей. ' +
      'Дежурит рядом со станциями, не принадлежащими пиратам.',
    class: 0,
    catalogFlags: 0,
    cargo: 0,
    collision: 255,
    laserChance: 0,
    maxSpeed: 16,
    maxEnergy: 255,
    bounty: 0,
    launchMask: 0,
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: 0,
  }, { hardpoints: rawHardpoints, hangarBays: rawBays });
}


/** Сечение корпуса транспорта для призматической оболочки (сырые единицы модели). */
interface TransportSection {
  z: number;
  hwTop: number;
  hwBot: number;
  yTop: number;
  yBot: number;
}

/** Призматический корпус из сечений вдоль оси Z (нос — наибольший z). */
function makeSectionSolid(sections: TransportSection[], tint?: [number, number, number]): Solid {
  const verts: Vec3[] = [];
  const loops: number[][] = [];
  for (const s of sections) {
    const b = verts.length;
    verts.push(
      { x: -s.hwTop, y: s.yTop, z: s.z },
      { x: s.hwTop, y: s.yTop, z: s.z },
      { x: s.hwBot, y: s.yBot, z: s.z },
      { x: -s.hwBot, y: s.yBot, z: s.z },
    );
    loops.push([b, b + 1, b + 2, b + 3]);
  }
  const faces: SolidFace[] = [];
  faces.push({ loop: [...loops[0]].reverse(), tint });
  faces.push({ loop: [...loops[loops.length - 1]], tint });
  for (let k = 0; k + 1 < loops.length; k++) {
    const a = loops[k];
    const b = loops[k + 1];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      faces.push({ loop: [a[i], a[j], b[j], b[i]], tint });
    }
  }
  return { verts, faces };
}

/**
 * Военный транспорт Галактической империи (модель 24): бронированный
 * тяжёлый транспорт-носитель. Призматический корпус с широким килем,
 * две боковые гондолы двигателей, хвостовые стабилизаторы, надстройка
 * с мостиком. Снизу — грузовой отсек-колыбель со светящимся порталом,
 * куда поднимается корабль игрока при переброске к месту битвы.
 */
function buildMilitaryTransportModel(targetRadius: number): ModelDef {
  const solids: Solid[] = [];
  const hullTint: [number, number, number] = [0.82, 0.88, 0.96];
  const armorTint: [number, number, number] = [0.56, 0.62, 0.72];
  const darkTint: [number, number, number] = [0.3, 0.35, 0.46];
  const engineTint: [number, number, number] = [1.5, 1.85, 2.3];
  const portalTint: [number, number, number] = [2.6, 2.2, 1.5];

  // Основной корпус: широкий киль, скошенные борта, вытянутый нос.
  solids.push(makeSectionSolid([
    { z: 2650, hwTop: 70, hwBot: 95, yTop: -40, yBot: 70 },
    { z: 1950, hwTop: 360, hwBot: 540, yTop: -250, yBot: 310 },
    { z: 800, hwTop: 620, hwBot: 900, yTop: -430, yBot: 560 },
    { z: -900, hwTop: 700, hwBot: 980, yTop: -460, yBot: 600 },
    { z: -1800, hwTop: 620, hwBot: 860, yTop: -420, yBot: 520 },
    { z: -2350, hwTop: 480, hwBot: 640, yTop: -320, yBot: 420 },
  ], hullTint));

  // Броневые спонсоны по бортам.
  solids.push(makeBoxSolid(930, 1080, -170, 330, -1250, 950, armorTint));
  solids.push(makeBoxSolid(-1080, -930, -170, 330, -1250, 950, armorTint));

  // Боковые двигательные гондолы с соплами.
  for (const side of [-1, 1] as const) {
    const x0 = side > 0 ? 1000 : -1360;
    const x1 = side > 0 ? 1360 : -1000;
    solids.push(makeBoxSolid(x0, x1, -200, 380, -2100, -450, armorTint));
    const ex0 = side > 0 ? 1060 : -1320;
    const ex1 = side > 0 ? 1320 : -1060;
    solids.push(makeBoxSolid(ex0, ex1, -110, 300, -2270, -2100, engineTint));
    // Носовые обтекатели гондол.
    solids.push(makeBoxSolid(x0 + 40, x1 - 40, -140, 320, -450, -160, hullTint));
  }

  // Главный двигатель в корме.
  solids.push(makeBoxSolid(-430, 430, -160, 360, -2370, -2340, engineTint));

  // Хвостовые стабилизаторы (приподнятые над корпусом).
  solids.push(makeFrustumSolid(
    { x0: 520, x1: 860, y: -430, z0: -2320, z1: -1400 },
    { x0: 720, x1: 920, y: -860, z0: -2230, z1: -1720 },
    armorTint,
  ));
  solids.push(makeFrustumSolid(
    { x0: -860, x1: -520, y: -430, z0: -2320, z1: -1400 },
    { x0: -920, x1: -720, y: -860, z0: -2230, z1: -1720 },
    armorTint,
  ));

  // Надстройка и ходовой мостик на верхней палубе.
  solids.push(makeFrustumSolid(
    { x0: -430, x1: 430, y: -460, z0: -1650, z1: -550 },
    { x0: -300, x1: 300, y: -700, z0: -1500, z1: -720 },
    hullTint,
  ));
  solids.push(makeFrustumSolid(
    { x0: -280, x1: 280, y: -700, z0: -1440, z1: -760 },
    { x0: -190, x1: 190, y: -880, z0: -1370, z1: -820 },
    armorTint,
  ));
  // Огни ходового мостика.
  solids.push(makeBoxSolid(-200, 200, -900, -870, -1300, -880, [1.2, 1.9, 2.4]));

  // Грузовой отсек-колыбель снизу: корпус отсека, боковые балки и портал.
  solids.push(makeBoxSolid(-430, 430, 560, 760, -950, 520, darkTint));
  solids.push(makeBoxSolid(430, 610, 600, 800, -820, 400, armorTint));
  solids.push(makeBoxSolid(-610, -430, 600, 800, -820, 400, armorTint));
  solids.push(makeBoxSolid(-610, 610, 600, 760, 400, 520, armorTint));
  solids.push(makeBoxSolid(-610, 610, 600, 760, -950, -820, armorTint));
  // Светящийся портал в днище отсека (смотрит вниз, +Y).
  solids.push({
    verts: [
      { x: -260, y: 762, z: 300 },
      { x: 260, y: 762, z: 300 },
      { x: 260, y: 762, z: -620 },
      { x: -260, y: 762, z: -620 },
    ],
    faces: [{ loop: [0, 1, 2, 3], tint: portalTint, normal: { x: 0, y: 1, z: 0 } }],
  });
  // Навигационные огни на законцовках стабилизаторов.
  solids.push(makeBoxSolid(880, 950, -880, -820, -1760, -1700, [4.0, 0.6, 0.5]));
  solids.push(makeBoxSolid(-950, -880, -880, -820, -1760, -1700, [0.6, 3.6, 1.4]));

  return buildSolidModel(targetRadius, solids, {
    id: 24,
    name: 'MilitaryTransport',
    title: 'Военный транспорт',
    description:
      'Военный транспорт Галактической империи. Перебрасывает корабли ' +
      'к месту битвы за пограничную систему и возвращает их обратно.',
    class: 0,
    catalogFlags: 0,
    cargo: 0,
    collision: 255,
    laserChance: 0,
    maxSpeed: 20,
    maxEnergy: 255,
    bounty: 0,
    launchMask: 0,
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: 0,
  });
}


/** Верхняя грань корпуса вдоль Z по массиву сечений (для установки турелей). */
function sectionTopAt(z: number, sections: TransportSection[]): { yTop: number; hwTop: number } {
  if (z >= sections[0].z) return { yTop: sections[0].yTop, hwTop: sections[0].hwTop };
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i];
    const b = sections[i + 1];
    if (z <= a.z && z >= b.z) {
      const t = (a.z - z) / Math.max(1e-6, a.z - b.z);
      return {
        yTop: a.yTop + (b.yTop - a.yTop) * t,
        hwTop: a.hwTop + (b.hwTop - a.hwTop) * t,
      };
    }
  }
  const last = sections[sections.length - 1];
  return { yTop: last.yTop, hwTop: last.hwTop };
}

/**
 * Линейный корабль Галактической империи (модель 25): тяжёлый корабль
 * линии — вытянутый призматический корпус с броневыми спонсонами по бортам,
 * боковыми двигательными гондолами, надстройкой с мостиком и четырьмя
 * орудийными турелями на верхней палубе (по две на борт).
 */
function buildImperialBattleshipModel(targetRadius: number): ModelDef {
  const solids: Solid[] = [];
  const rawHardpoints: Vec3[] = [];
  const hullTint: [number, number, number] = [0.72, 0.8, 0.93];
  const armorTint: [number, number, number] = [0.5, 0.58, 0.72];
  const darkTint: [number, number, number] = [0.28, 0.33, 0.46];
  const engineTint: [number, number, number] = [1.5, 1.85, 2.4];
  const windowTint: [number, number, number] = [1.2, 1.9, 2.4];

  const sections: TransportSection[] = [
    { z: 3300, hwTop: 70, hwBot: 110, yTop: -35, yBot: 75 },
    { z: 2400, hwTop: 380, hwBot: 560, yTop: -220, yBot: 330 },
    { z: 1000, hwTop: 720, hwBot: 1000, yTop: -420, yBot: 600 },
    { z: -1000, hwTop: 800, hwBot: 1100, yTop: -460, yBot: 650 },
    { z: -2100, hwTop: 680, hwBot: 940, yTop: -410, yBot: 560 },
    { z: -2700, hwTop: 500, hwBot: 680, yTop: -310, yBot: 420 },
  ];
  solids.push(makeSectionSolid(sections, hullTint));

  // Броневые спонсоны и боковые двигательные гондолы.
  for (const side of [-1, 1] as const) {
    const xs0 = side > 0 ? 1020 : -1260;
    const xs1 = side > 0 ? 1260 : -1020;
    solids.push(makeBoxSolid(xs0, xs1, -120, 460, -1800, 1300, armorTint));
    const ng0 = side > 0 ? 1080 : -1440;
    const ng1 = side > 0 ? 1440 : -1080;
    solids.push(makeBoxSolid(ng0, ng1, -220, 380, -2500, -900, armorTint));
    const eg0 = side > 0 ? 1140 : -1380;
    const eg1 = side > 0 ? 1380 : -1140;
    solids.push(makeBoxSolid(eg0, eg1, -120, 300, -2680, -2500, engineTint));
  }

  // Надстройка и ходовой мостик.
  solids.push(makeFrustumSolid(
    { x0: -480, x1: 480, y: -460, z0: -1600, z1: -300 },
    { x0: -340, x1: 340, y: -760, z0: -1420, z1: -480 },
    hullTint,
  ));
  solids.push(makeFrustumSolid(
    { x0: -260, x1: 260, y: -760, z0: -1350, z1: -700 },
    { x0: -200, x1: 200, y: -920, z0: -1250, z1: -780 },
    armorTint,
  ));
  solids.push(makeBoxSolid(-180, 180, -950, -925, -1180, -830, windowTint));

  // Киль и главный двигатель.
  solids.push(makeBoxSolid(-130, 130, 650, 760, -1800, 1200, darkTint));
  solids.push(makeBoxSolid(-280, 280, -120, 320, -2790, -2700, engineTint));

  // Четыре орудийные турели на верхней палубе: по две на борт.
  for (const z of [800, -650]) {
    const top = sectionTopAt(z, sections);
    for (const side of [1, -1] as const) {
      const cx = side * Math.min(top.hwTop - 120, 560);
      const cy = top.yTop - 10;
      const tOut = { pivot: { x: 0, y: 0, z: 0 } };
      solids.push(makeTurretBase(cx, cy, z, tOut));
      rawHardpoints.push({ ...tOut.pivot });
    }
  }

  // Навигационные огни на законцовках гондол.
  solids.push(makeBoxSolid(1380, 1450, -180, -120, -1760, -1700, [4.0, 0.6, 0.5]));
  solids.push(makeBoxSolid(-1450, -1380, -180, -120, -1760, -1700, [0.6, 3.6, 1.4]));

  return buildSolidModel(targetRadius, solids, {
    id: 25,
    name: 'ImperialBattleship',
    title: 'Линейный корабль',
    description:
      'Линейный корабль Галактической империи: тяжёлый бронированный ' +
      'корабль линии с четырьмя орудийными турелями. Сражается в битвах ' +
      'за пограничные системы против таргонов.',
    class: 0,
    catalogFlags: 0,
    cargo: 0,
    collision: 200,
    laserChance: 175,
    maxSpeed: 18,
    maxEnergy: 250,
    bounty: 0,
    launchMask: 0,
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: 0,
  }, { hardpoints: rawHardpoints });
}

/**
 * Имперский истребитель (модель 26): компактный стреловидный перехватчик —
 * узкий фюзеляж, крылья с пушечными гондолами на концах, два двигателя и
 * фонарь кабины. Лёгкий и быстрый, идёт в бой вместе с линейными кораблями.
 */
function buildImperialFighterModel(targetRadius: number): ModelDef {
  const solids: Solid[] = [];
  const hullTint: [number, number, number] = [0.76, 0.84, 0.96];
  const armorTint: [number, number, number] = [0.52, 0.6, 0.74];
  const darkTint: [number, number, number] = [0.3, 0.34, 0.45];
  const engineTint: [number, number, number] = [1.4, 1.8, 2.3];
  const canopyTint: [number, number, number] = [0.35, 0.85, 1.15];

  // Фюзеляж-стрела: узкий нос, расширение к корме.
  solids.push(makeSectionSolid([
    { z: 1650, hwTop: 35, hwBot: 45, yTop: -18, yBot: 34 },
    { z: 900, hwTop: 200, hwBot: 240, yTop: -92, yBot: 138 },
    { z: -250, hwTop: 290, hwBot: 330, yTop: -124, yBot: 184 },
    { z: -1250, hwTop: 175, hwBot: 205, yTop: -88, yBot: 126 },
  ], hullTint));

  // Крылья с пушечными гондолами на законцовках.
  for (const side of [-1, 1] as const) {
    const w0 = side > 0 ? 260 : -1080;
    const w1 = side > 0 ? 1080 : -260;
    solids.push(makeBoxSolid(w0, w1, -28, 64, -820, -40, armorTint));
    const g0 = side > 0 ? 980 : -1110;
    const g1 = side > 0 ? 1110 : -980;
    solids.push(makeBoxSolid(g0, g1, -40, 80, -980, 420, darkTint));
    const lt = side > 0 ? [4.0, 0.6, 0.5] : [0.6, 3.6, 1.4];
    solids.push(makeBoxSolid(g0 + 20, g1 - 20, -28, 68, 420, 500, lt as [number, number, number]));
  }

  // Фонарь кабины.
  solids.push(makeFrustumSolid(
    { x0: -80, x1: 80, y: -110, z0: 120, z1: 720 },
    { x0: -46, x1: 46, y: -170, z0: 180, z1: 560 },
    canopyTint,
  ));

  // Два двигателя.
  for (const side of [-1, 1] as const) {
    const e0 = side > 0 ? 80 : -230;
    const e1 = side > 0 ? 230 : -80;
    solids.push(makeBoxSolid(e0, e1, -60, 96, -1370, -1230, engineTint));
  }

  return buildSolidModel(targetRadius, solids, {
    id: 26,
    name: 'ImperialFighter',
    title: 'Имперский истребитель',
    description:
      'Лёгкий имперский истребитель-перехватчик. Прикрывает линейные ' +
      'корабли и атакует корабли таргонов в битвах за пограничные системы.',
    class: 0,
    catalogFlags: 0,
    cargo: 0,
    collision: 45,
    laserChance: 160,
    maxSpeed: 36,
    maxEnergy: 85,
    bounty: 0,
    launchMask: 0,
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: 0,
  });
}


/**
 * Таргонский линкор (модель 27): тяжёлый корабль улья. Органический
 * гранёный корпус с боковыми лопастями-крыльями, передними клешнями,
 * светящимися ядром и двигателями; на верхней палубе — четыре орудийные
 * турели. Крепче обычных таргонов и ведёт огонь на большей дистанции.
 */
function buildThargoidDreadnoughtModel(targetRadius: number): ModelDef {
  const solids: Solid[] = [];
  const rawHardpoints: Vec3[] = [];
  const hullTint: [number, number, number] = [0.62, 0.9, 0.52];
  const armorTint: [number, number, number] = [0.38, 0.6, 0.34];
  const darkTint: [number, number, number] = [0.22, 0.34, 0.22];
  const glowTint: [number, number, number] = [0.7, 2.6, 1.0];

  const sections: TransportSection[] = [
    { z: 3050, hwTop: 60, hwBot: 85, yTop: -30, yBot: 50 },
    { z: 2100, hwTop: 380, hwBot: 490, yTop: -180, yBot: 250 },
    { z: 350, hwTop: 880, hwBot: 1050, yTop: -360, yBot: 430 },
    { z: -1400, hwTop: 820, hwBot: 980, yTop: -340, yBot: 410 },
    { z: -2350, hwTop: 560, hwBot: 700, yTop: -250, yBot: 300 },
    { z: -2720, hwTop: 380, hwBot: 480, yTop: -160, yBot: 200 },
  ];
  solids.push(makeSectionSolid(sections, hullTint));

  // Боковые лопасти-крылья (симметрично).
  for (const side of [-1, 1] as const) {
    const bx0 = side > 0 ? 760 : -1520;
    const bx1 = side > 0 ? 1520 : -760;
    solids.push(makeFrustumSolid(
      { x0: bx0, x1: bx1, y: 300, z0: -1500, z1: 650 },
      { x0: side > 0 ? 900 : -1240, x1: side > 0 ? 1240 : -900, y: -230, z0: -1200, z1: 300 },
      armorTint,
    ));
    // Передние клешни-шипы.
    const cx0 = side > 0 ? 330 : -520;
    const cx1 = side > 0 ? 520 : -330;
    solids.push(makeBoxSolid(cx0, cx1, -40, 90, 1500, 2850, darkTint));
    // Боковые сопла тяги.
    const nx0 = side > 0 ? 980 : -1300;
    const nx1 = side > 0 ? 1300 : -980;
    solids.push(makeBoxSolid(nx0, nx1, 60, 300, -1620, -1480, glowTint));
  }

  // Светящееся ядро-улей на верхней палубе.
  solids.push(makeBoxSolid(-300, 300, -420, -372, -320, 480, glowTint));
  // Сегменты-пластины вокруг ядра.
  solids.push(makeBoxSolid(-540, -300, -398, -345, -150, 320, armorTint));
  solids.push(makeBoxSolid(300, 540, -398, -345, -150, 320, armorTint));
  // Задние двигатели.
  solids.push(makeBoxSolid(-230, 230, -90, 190, -2750, -2700, glowTint));
  solids.push(makeBoxSolid(330, 620, -70, 160, -2560, -2450, glowTint));
  solids.push(makeBoxSolid(-620, -330, -70, 160, -2560, -2450, glowTint));

  // Четыре турели на верхней палубе (по две на борт).
  for (const z of [650, -800]) {
    const top = sectionTopAt(z, sections);
    for (const side of [1, -1] as const) {
      const cx = side * Math.min(top.hwTop - 120, 560);
      const cy = top.yTop - 12;
      const tOut = { pivot: { x: 0, y: 0, z: 0 } };
      solids.push(makeTurretBase(cx, cy, z, tOut));
      rawHardpoints.push({ ...tOut.pivot });
    }
  }

  return buildSolidModel(targetRadius, solids, {
    id: 27,
    name: 'ThargoidDreadnought',
    title: 'Таргонский линкор',
    description:
      'Тяжёлый линейный корабль таргонов. Крепкий гранёный корпус улья ' +
      'с четырьмя орудийными турелями; сражается в битвах за пограничные ' +
      'системы на стороне таргонов.',
    class: 0,
    catalogFlags: 0,
    cargo: 0,
    collision: 220,
    laserChance: 190,
    maxSpeed: 18,
    maxEnergy: 250,
    bounty: 0,
    launchMask: 0,
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: 0,
  }, { hardpoints: rawHardpoints });
}


/**
 * Пиратская матка (модель 29): тяжёлый корабль-носитель рейдеров. Тёмный
 * ржаво-красный корпус с двумя носовыми фермами-ангарами и центральным
 * шлюзом, боковыми двигательными гондолами, мостиком-надстройкой и
 * светящимися порталами, откуда вылетают рейдеры. Вооружения на корпусе нет:
 * матка только доставляет и выпускает рейдеров и уходит в гипер, когда они
 * уничтожены.
 */
function buildPirateCarrierModel(targetRadius: number): ModelDef {
  const solids: Solid[] = [];
  const rawBays: Vec3[] = [];
  const hullTint: [number, number, number] = [0.46, 0.27, 0.24];
  const armorTint: [number, number, number] = [0.31, 0.18, 0.17];
  const darkTint: [number, number, number] = [0.17, 0.11, 0.11];
  const engineTint: [number, number, number] = [2.4, 0.85, 0.35];
  const bayTint: [number, number, number] = [2.9, 1.6, 0.55];
  const windowTint: [number, number, number] = [2.2, 1.5, 0.7];

  // Основной корпус: длинная плоская палуба с утолщением к корме.
  solids.push(makeSectionSolid([
    { z: 3300, hwTop: 90, hwBot: 130, yTop: -50, yBot: 70 },
    { z: 2400, hwTop: 640, hwBot: 800, yTop: -170, yBot: 250 },
    { z: 800, hwTop: 1500, hwBot: 1750, yTop: -300, yBot: 420 },
    { z: -1200, hwTop: 1750, hwBot: 2050, yTop: -340, yBot: 470 },
    { z: -2600, hwTop: 1300, hwBot: 1550, yTop: -300, yBot: 400 },
    { z: -3250, hwTop: 650, hwBot: 800, yTop: -230, yBot: 300 },
  ], hullTint));

  // Носовые фермы-ангары: две вынесенные вперёд площадки по бортам.
  for (const side of [-1, 1] as const) {
    const x0 = side > 0 ? 760 : -1320;
    const x1 = side > 0 ? 1320 : -760;
    solids.push(makeBoxSolid(x0, x1, -250, 230, 900, 2780, armorTint));
    // Светящийся портал в торце фермы (нормаль +Z, к носу).
    const px0 = side > 0 ? 860 : -1220;
    const px1 = side > 0 ? 1220 : -860;
    solids.push({
      verts: [
        { x: px0, y: -160, z: 2792 },
        { x: px1, y: -160, z: 2792 },
        { x: px1, y: 150, z: 2792 },
        { x: px0, y: 150, z: 2792 },
      ],
      faces: [{ loop: [0, 1, 2, 3], tint: bayTint, normal: { x: 0, y: 0, z: 1 } }],
    });
    rawBays.push({ x: side * 1040, y: 0, z: 2810 });
    // Навигационный огонь на законцовке фермы.
    solids.push(makeBoxSolid(
      side > 0 ? 1240 : -1340, side > 0 ? 1340 : -1240,
      -300, -220, 2250, 2500,
      side > 0 ? [3.6, 0.5, 0.4] : [0.5, 3.4, 1.2],
    ));

    // Боковые двигательные гондолы и сопла.
    const gx0 = side > 0 ? 1760 : -2300;
    const gx1 = side > 0 ? 2300 : -1760;
    solids.push(makeBoxSolid(gx0, gx1, -220, 430, -2800, -850, armorTint));
    const ex0 = side > 0 ? 1820 : -2240;
    const ex1 = side > 0 ? 2240 : -1820;
    solids.push(makeBoxSolid(ex0, ex1, -110, 330, -3010, -2800, engineTint));
    solids.push(makeBoxSolid(gx0 + 20, gx1 - 20, -260, 470, -850, -520, hullTint));
  }

  // Центральный носовой ангар: короб с ярким порталом.
  solids.push(makeBoxSolid(-560, 560, -190, 200, 2500, 3260, darkTint));
  solids.push({
    verts: [
      { x: -420, y: -120, z: 3272 },
      { x: 420, y: -120, z: 3272 },
      { x: 420, y: 140, z: 3272 },
      { x: -420, y: 140, z: 3272 },
    ],
    faces: [{ loop: [0, 1, 2, 3], tint: bayTint, normal: { x: 0, y: 0, z: 1 } }],
  });
  rawBays.push({ x: 0, y: 10, z: 3290 });

  // Броневые плиты и рёбра на верхней палубе.
  solids.push(makeBoxSolid(-1250, 1250, -360, -300, -900, 700, armorTint));
  for (const z of [-400, 100, 600]) {
    solids.push(makeBoxSolid(-1500, 1500, -390, -350, z - 70, z + 70, darkTint));
  }

  // Надстройка и мостик со светящимися окнами.
  solids.push(makeFrustumSolid(
    { x0: -560, x1: 560, y: -340, z0: -2300, z1: -900 },
    { x0: -380, x1: 380, y: -720, z0: -2100, z1: -1150 },
    hullTint,
  ));
  solids.push(makeFrustumSolid(
    { x0: -330, x1: 330, y: -720, z0: -2000, z1: -1250 },
    { x0: -230, x1: 230, y: -950, z0: -1900, z1: -1380 },
    armorTint,
  ));
  solids.push(makeBoxSolid(-190, 190, -985, -950, -1840, -1430, windowTint));
  // Мачта с огнём.
  solids.push(makeBoxSolid(-30, 30, -1150, -950, -1710, -1650, darkTint));
  solids.push(makeBoxSolid(-45, 45, -1210, -1140, -1725, -1635, [3.2, 0.5, 0.4]));

  // Кормовые двигатели: три сопла.
  solids.push(makeBoxSolid(-260, 260, -140, 260, -3390, -3250, engineTint));
  solids.push(makeBoxSolid(-620, -260, -90, 210, -3330, -3220, engineTint));
  solids.push(makeBoxSolid(260, 620, -90, 210, -3330, -3220, engineTint));

  // Бортовые огни вдоль палубы.
  for (const z of [-2200, -1400, -600, 200, 1000]) {
    for (const side of [-1, 1] as const) {
      solids.push(makeBoxSolid(
        side > 0 ? 1730 : -1810, side > 0 ? 1810 : -1730,
        -345, -285, z - 30, z + 30, [2.8, 0.8, 0.35],
      ));
    }
  }

  return buildSolidModel(targetRadius, solids, {
    id: 29,
    name: 'PirateCarrier',
    title: 'Пиратская матка',
    description:
      'Пиратский корабль-матка — носитель рейдеров. Выходит из гиперпространства, ' +
      'выпускает рейдеров из носовых ангаров и уходит в гиперпрыжок, когда все ' +
      'рейдеры уничтожены.',
    class: 0,
    catalogFlags: 0,
    cargo: 0,
    collision: 255,
    laserChance: 0,
    maxSpeed: 8,
    maxEnergy: 240,
    bounty: 300,
    launchMask: 0,
    dotDistance: 31,
    flags: 0x04,
    normalScale: 1,
    laserVertex: 0,
    rating: 1200,
  }, { hangarBays: rawBays });
}

/** Палитры новых кораблей Elite Dangerous (тонируют цвет фракции в рендере). */
const ED_PALETTES: Record<EdShipFaction, {
  hull: [number, number, number]; armor: [number, number, number]; dark: [number, number, number];
  engine: [number, number, number]; canopy: [number, number, number];
}> = {
  trade: { hull: [0.84, 0.9, 0.96], armor: [0.5, 0.57, 0.68], dark: [0.26, 0.3, 0.4], engine: [1.5, 1.9, 2.4], canopy: [0.45, 0.95, 1.3] },
  empire: { hull: [0.92, 0.95, 1.0], armor: [0.58, 0.66, 0.8], dark: [0.28, 0.33, 0.46], engine: [1.7, 2.0, 2.5], canopy: [0.45, 0.9, 1.25] },
  pirates: { hull: [0.8, 0.46, 0.38], armor: [0.5, 0.29, 0.24], dark: [0.24, 0.14, 0.13], engine: [2.6, 1.05, 0.45], canopy: [1.3, 0.7, 0.35] },
};

/** Плоское трапециевидное крыло: 8 вершин, выпуклая плита с разной стреловидностью
 *  корня и законцовки. */
function makeFlatWing(
  xIn: number, xOut: number, y: number, thick: number,
  zRootFront: number, zRootBack: number,
  zTipFront: number, zTipBack: number,
  tint?: [number, number, number],
): Solid {
  const verts: Vec3[] = [
    { x: xIn, y: y - thick, z: zRootFront },
    { x: xIn, y: y + thick, z: zRootFront },
    { x: xIn, y: y - thick, z: zRootBack },
    { x: xIn, y: y + thick, z: zRootBack },
    { x: xOut, y: y - thick, z: zTipFront },
    { x: xOut, y: y + thick, z: zTipFront },
    { x: xOut, y: y - thick, z: zTipBack },
    { x: xOut, y: y + thick, z: zTipBack },
  ];
  const faces: SolidFace[] = [
    { loop: [0, 4, 6, 2], tint },
    { loop: [1, 3, 7, 5], tint },
    { loop: [0, 1, 5, 4], tint },
    { loop: [2, 6, 7, 3], tint },
    { loop: [0, 2, 3, 1], tint },
    { loop: [4, 5, 7, 6], tint },
  ];
  return { verts, faces };
}

/**
 * Корабль Elite Dangerous (модели 30–60): процедурный корпус из сечений,
 * крылья (дельта/прямые/стреловидные/двухблочные Krait), гондолы и надстройка,
 * двигатели, кабина и навигационные огни. Силуэт задаётся полями form в
 * спецификации (src/core/edShips.ts), размер — spec.radius.
 */
function buildEdShipModel(spec: EdShipSpec): ModelDef {
  const f = spec.form;
  const base = ED_PALETTES[spec.faction];
  const hullTint: [number, number, number] = spec.role === 'liner'
    ? [1.0, 0.97, 0.9]
    : spec.role === 'explorer'
      ? [0.78, 0.86, 0.82]
      : base.hull;
  const armorTint: [number, number, number] = spec.role === 'liner' ? [0.64, 0.6, 0.54] : base.armor;
  const darkTint = base.dark;
  const engineTint = base.engine;
  const canopyTint: [number, number, number] = base.canopy;
  const navLights: Record<1 | -1, [number, number, number]> = {
    1: [3.8, 0.6, 0.5],
    [-1]: [0.6, 3.4, 1.2],
  };

  const solids: Solid[] = [];
  const L = f.length;
  const W = f.width;
  const H = f.height;

  // Корпус: 5 сечений от острого/тупого носа к корме.
  const sec = [
    { z: 0.5 * L, w: f.noseW, t: 0.42, b: 0.32 },
    { z: 0.28 * L, w: 0.84, t: 0.8, b: 0.72 },
    { z: 0.02 * L, w: 1.0, t: 1.0, b: 1.0 },
    { z: -0.25 * L, w: 0.94, t: 0.94, b: 0.94 },
    { z: -0.48 * L, w: f.tailW, t: 0.68, b: 0.68 },
  ];
  solids.push(makeSectionSolid(sec.map((q) => ({
    z: q.z,
    hwTop: W * q.w * 0.84,
    hwBot: W * q.w,
    yTop: H * f.top * q.t,
    yBot: H * f.bot * q.b,
  })), hullTint));

  // Кабина со светящимся стеклом в носовой части сверху.
  const canW = W * 0.24 * Math.max(0.6, f.canopy);
  solids.push(makeFrustumSolid(
    { x0: -canW, x1: canW, y: H * f.top * 0.94, z0: 0.02 * L, z1: 0.26 * L },
    { x0: -canW * 0.62, x1: canW * 0.62, y: H * f.top * 1.16, z0: 0.08 * L, z1: 0.2 * L },
    canopyTint,
  ));

  // Надстройка/мостик у транспортников и лайнеров.
  if (f.bridge) {
    solids.push(makeFrustumSolid(
      { x0: -W * 0.5, x1: W * 0.5, y: H * f.top * 0.96, z0: -0.4 * L, z1: -0.08 * L },
      { x0: -W * 0.32, x1: W * 0.32, y: H * f.top * 1.36, z0: -0.32 * L, z1: -0.14 * L },
      armorTint,
    ));
    solids.push(makeBoxSolid(
      -W * 0.24, W * 0.24,
      H * f.top * 1.39, H * f.top * 1.33,
      -0.29 * L, -0.18 * L,
      canopyTint,
    ));
  }

  // Крылья и законцовки с пушками/огнями.
  const thick = Math.max(14, H * 0.22);
  if (f.wing === 'delta' || f.wing === 'straight' || f.wing === 'swept') {
    for (const side of [-1, 1] as const) {
      const xIn = side * W * 0.55;
      const xOut = side * f.span;
      let zRF: number, zRB: number, zTF: number, zTB: number;
      if (f.wing === 'delta') {
        zRF = 0.28 * L; zRB = -0.3 * L; zTF = -0.08 * L; zTB = -0.44 * L;
      } else if (f.wing === 'straight') {
        zRF = 0.14 * L; zRB = -0.18 * L; zTF = 0.1 * L; zTB = -0.22 * L;
      } else {
        zRF = 0.22 * L; zRB = -0.28 * L; zTF = -0.12 * L; zTB = -0.4 * L;
      }
      solids.push(makeFlatWing(xIn, xOut, 0, thick, zRF, zRB, zTF, zTB, armorTint));
      // Законцовка: орудийная гондола и навигационный огонь.
      const gx0 = side > 0 ? f.span - 70 : -f.span - 20;
      const gx1 = side > 0 ? f.span + 20 : -f.span + 70;
      solids.push(makeBoxSolid(gx0, gx1, -thick * 1.4, thick * 1.4, -0.34 * L, 0.06 * L, darkTint));
      solids.push(makeBoxSolid(
        gx0 + 12, gx1 - 12,
        -thick * 1.55, -thick * 1.22,
        0.02 * L, 0.1 * L,
        navLights[side],
      ));
    }
  }

  // Двухблочная схема Krait: две длинные балки и перемычка-крыло.
  if (f.wing === 'twin') {
    for (const side of [-1, 1] as const) {
      const x0 = side > 0 ? W * 0.55 : -f.span;
      const x1 = side > 0 ? f.span : -W * 0.55;
      solids.push(makeBoxSolid(x0, x1, -H * 0.6, H * 0.6, -0.47 * L, 0.32 * L, hullTint));
      solids.push(makeBoxSolid(
        x0 + 20, x1 - 20,
        -H * 0.45, H * 0.45,
        0.32 * L, 0.38 * L,
        darkTint,
      ));
      solids.push(makeBoxSolid(
        x0 + 15, x1 - 15,
        -H * 0.3, H * 0.35,
        -0.53 * L, -0.46 * L,
        engineTint,
      ));
      solids.push(makeBoxSolid(
        side > 0 ? x1 - 40 : x0 + 10,
        side > 0 ? x1 - 10 : x0 + 40,
        -H * 0.7, -H * 0.62,
        0.12 * L, 0.22 * L,
        navLights[side],
      ));
    }
    for (const side of [-1, 1] as const) {
      solids.push(makeFlatWing(
        side * W * 0.45, side * f.span, 0, thick * 0.8,
        -0.1 * L, -0.34 * L, -0.12 * L, -0.36 * L,
        armorTint,
      ));
    }
  }

  // Боковые гондолы/спонсоны (федеральные и альянсовские корабли).
  if (f.pods) {
    for (const side of [-1, 1] as const) {
      const x0 = side > 0 ? W * 0.82 : -W * 1.2;
      const x1 = side > 0 ? W * 1.2 : -W * 0.82;
      solids.push(makeBoxSolid(x0, x1, -H * 0.55, H * 0.55, -0.28 * L, 0.22 * L, armorTint));
      solids.push(makeBoxSolid(
        x0 + 25, x1 - 25,
        -H * 0.35, H * 0.35,
        0.22 * L, 0.29 * L,
        darkTint,
      ));
    }
  }

  // Длинные носовые/бортовые гондолы имперских кораблей.
  if (f.nacelles) {
    for (const side of [-1, 1] as const) {
      const x0 = side > 0 ? f.span * 0.68 : -f.span * 0.96;
      const x1 = side > 0 ? f.span * 0.96 : -f.span * 0.68;
      solids.push(makeBoxSolid(x0, x1, -H * 0.56, H * 0.56, -0.46 * L, 0.12 * L, armorTint));
      solids.push(makeBoxSolid(
        x0 + 15, x1 - 15,
        -H * 0.34, H * 0.34,
        0.12 * L, 0.2 * L,
        darkTint,
      ));
      solids.push(makeBoxSolid(
        x0 + 12, x1 - 12,
        -H * 0.28, H * 0.32,
        -0.53 * L, -0.45 * L,
        engineTint,
      ));
    }
  }

  // Киль/хвостовой стабилизатор сверху.
  if (f.fin) {
    const th = Math.max(16, W * 0.055);
    solids.push(makeBoxSolid(-th, th, H * f.top * 2.1, H * f.top * 0.8, -0.47 * L, -0.17 * L, armorTint));
    solids.push(makeBoxSolid(-th * 1.2, th * 1.2, H * f.top * 2.26, H * f.top * 2.06, -0.36 * L, -0.27 * L, [3.2, 0.5, 0.4]));
  }

  // Двигатели в корме: 2 или 4 сопла.
  const eBack = -0.55 * L;
  const eFront = -0.46 * L;
  const eHalf = Math.max(W * 0.14, 40);
  const eY0 = -H * 0.16;
  const eY1 = H * (f.bot > 0 ? 0.32 * f.bot : 0.32);
  const engineCx = f.engines === 2
    ? [-W * 0.42, W * 0.42]
    : [-W * 0.64, -W * 0.22, W * 0.22, W * 0.64];
  for (const cx of engineCx) {
    solids.push(makeBoxSolid(cx - eHalf, cx + eHalf, eY0, eY1, eBack, eFront, engineTint));
  }

  // Бортовые навигационные огни.
  for (const side of [-1, 1] as const) {
    const x0 = side > 0 ? W * 0.97 : -W * 1.03;
    const x1 = side > 0 ? W * 1.03 : -W * 0.97;
    solids.push(makeBoxSolid(
      x0, x1,
      -H * 0.12, H * 0.12,
      -0.16 * L, -0.08 * L,
      navLights[side],
    ));
  }

  return buildSolidModel(spec.radius, solids, {
    id: spec.id,
    name: spec.name,
    title: spec.title,
    description: spec.description,
    class: 0,
    catalogFlags: 0,
    cargo: spec.cargoDrop,
    collision: spec.collision,
    laserChance: spec.laserChance,
    maxSpeed: spec.maxSpeed,
    maxEnergy: spec.maxEnergy,
    bounty: spec.bounty,
    launchMask: spec.launchMask,
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: spec.rating,
  });
}

/** Детерминированный хэш 0..1 для неровностей камня (без Math.random). */
function rockHash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Верхние грани корпуса станции, на которых стоят оборонительные турели. */
const MINING_TURRET_FACES = [0, 3, 4, 5];
/** Верхняя грань корпуса станции для маячка. */
const MINING_BEACON_FACE = 10;

/**
 * Астероид с шахтой (модель 28): берём корпус станции Coriolis (модель 0),
 * добавляем по новой вершине в центр каждой грани (выпуклости и впадины —
 * камень), слегка искажаем по оси Y и ставим турели/маячок прямо на вершины
 * граней, чтобы они не висели в воздухе.
 */
function buildMiningAsteroidModel(stationHull: StationHullBase, targetRadius: number): ModelDef {
  const hullVerts: Vec3[] = stationHull.vertices.slice(0, 12).map((v) => ({ ...v }));
  const rawR = Math.max(...hullVerts.map((v) => Math.hypot(v.x, v.y, v.z)));

  interface HullFace {
    normalIndex: number;
    normal: Vec3;
    ring: number[];
    centerIndex: number;
  }
  const hullFaces: HullFace[] = [];
  const verts: Vec3[] = hullVerts.map((v) => ({ ...v }));

  for (const f of stationHull.faces) {
    if (f.normalIndex > 13) continue;
    let idxs: number[];
    if (f.normalIndex === 8) {
      // Передняя грань +Z: закрываем шлюзовой вырез полным квадратом.
      idxs = [0, 2, 8, 10];
    } else {
      idxs = [...new Set(f.vertices.filter((i) => i < 12))];
    }
    if (idxs.length < 3) continue;
    const n = normalize(f.normal ?? stationHull.normals[f.normalIndex] ?? { x: 0, y: 1, z: 0 })
      ?? { x: 0, y: 1, z: 0 };
    const centroid = averagePoints(idxs.map((i) => hullVerts[i]));
    const helper: Vec3 = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const u = normalize(cross3(helper, n)) ?? { x: 1, y: 0, z: 0 };
    const w = normalize(cross3(n, u)) ?? { x: 0, y: 1, z: 0 };
    const angleOf = (i: number): number => {
      const d = sub3(hullVerts[i], centroid);
      return Math.atan2(dot3(d, w), dot3(d, u));
    };
    const ring = [...idxs].sort((a, b) => angleOf(a) - angleOf(b));
    // Новая вершина в центре грани: выпуклость (или впадина) камня.
    const h = rockHash(f.normalIndex * 1.73 + 0.41);
    const out = f.normalIndex % 4 === 3 ? -(0.10 + 0.06 * h) : (0.12 + 0.20 * h);
    const bump = rawR * out;
    const centerIndex = verts.length;
    verts.push({
      x: centroid.x + n.x * bump,
      y: centroid.y + n.y * bump,
      z: centroid.z + n.z * bump,
    });
    hullFaces.push({ normalIndex: f.normalIndex, normal: n, ring, centerIndex });
  }

  // Лёгкое искажение вдоль оси Y: растяжение с плавной неоднородностью.
  for (const v of verts) {
    const k = 1.10 + 0.08 * Math.sin(v.x * 10 + v.z * 8 + 0.6);
    v.y *= k;
  }
  const maxR = Math.max(...verts.map((v) => Math.hypot(v.x, v.y, v.z))) || 1;
  const scale = targetRadius / maxR;
  for (const v of verts) {
    v.x *= scale;
    v.y *= scale;
    v.z *= scale;
  }

  const faces: ModelFace[] = [];
  const normals: Vec3[] = [];
  const edgeMap = new Map<string, { a: number; b: number }>();
  const addEdge = (a: number, b: number): void => {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (!edgeMap.has(key)) edgeMap.set(key, { a, b });
  };
  for (const hf of hullFaces) {
    const ci = hf.centerIndex;
    for (let i = 0; i < hf.ring.length; i++) {
      const a = hf.ring[i];
      const b = hf.ring[(i + 1) % hf.ring.length];
      let n = normalize(cross3(sub3(verts[b], verts[a]), sub3(verts[ci], verts[a]))) ?? hf.normal;
      const triCenter = averagePoints([verts[a], verts[b], verts[ci]]);
      if (dot3(n, triCenter) < 0) n = { x: -n.x, y: -n.y, z: -n.z };
      const normalIndex = faces.length;
      faces.push({
        normalIndex,
        normal: n,
        triangles: [[a, b, ci]],
        vertices: [a, b, ci],
        explicit: [[a, b, ci]],
      });
      normals.push(n);
      addEdge(a, b);
      addEdge(b, ci);
      addEdge(ci, a);
    }
  }

  // Турели и маячок — точно на новых вершинах граней (на поверхности камня).
  const faceCenterVertex = (normalIndex: number): Vec3 | null => {
    const hf = hullFaces.find((f) => f.normalIndex === normalIndex);
    return hf ? { ...verts[hf.centerIndex] } : null;
  };
  const hardpoints = MINING_TURRET_FACES
    .map((idx) => faceCenterVertex(idx))
    .filter((v): v is Vec3 => !!v);
  const beacon = faceCenterVertex(MINING_BEACON_FACE) ?? { x: 0, y: -targetRadius, z: 0 };
  // Точка стыковки — центр передней грани (на поверхности камня).
  const dockBay = faceCenterVertex(8) ?? { x: 0, y: 0, z: targetRadius };

  const edges: ModelEdge[] = [...edgeMap.values()].map((e) => ({
    a: e.a, b: e.b, threshold: 31, faces: 0x0f,
  }));

  return {
    id: 28,
    name: 'MiningAsteroid',
    title: 'Шахта на астероиде',
    description:
      'Большой астероид с шахтным комплексом, четырьмя оборонительными лазерными ' +
      'турелями и мигающим маячком. Неразрушим; столкновение с ним уничтожает ' +
      'корабль. Каждая шахта добывает свой вид ресурсов.',
    class: 0,
    catalogFlags: 0,
    cargo: 0,
    collision: 255,
    laserChance: 0,
    maxSpeed: 0,
    maxEnergy: 255,
    bounty: 0,
    launchMask: 0,
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: 0,
    vertexCount: verts.length,
    edgeCount: edges.length,
    normalCount: normals.length,
    vertices: verts,
    edges,
    normals,
    faces,
    hardpoints,
    hangarBays: [dockBay],
    beacons: [beacon],
  } as ModelDef;
}

export const MODELS: ModelDef[] = buildModels();

/** Пользовательские модели (из редактора): id с 1000, не пересекаются с 0–60. */
const customModels = new Map<number, ModelDef>();
/** Начальный id пользовательских моделей. */
export const CUSTOM_MODEL_ID_BASE = 1000;

export function registerCustomModel(model: ModelDef): void {
  // Импортированные пользовательские модели могут иметь произвольный обход
  // вершин — делаем их грани двусторонними (в т.ч. для ранее сохранённых
  // моделей без флага). У переопределений встроенных объектов (id 0–60)
  // сохраняем исходную одностороннюю геометрию, если она не менялась.
  if (model.id >= CUSTOM_MODEL_ID_BASE) {
    for (const face of model.faces) {
      if (face.twoSided === undefined) face.twoSided = true;
    }
  }
  customModels.set(model.id, model);
}

export function unregisterCustomModel(id: number): void {
  customModels.delete(id);
}

export function clearCustomModels(): void {
  customModels.clear();
}

export function getCustomModels(): ModelDef[] {
  return [...customModels.values()].sort((a, b) => a.id - b.id);
}

/** Встроенная модель (id 0–60)? */
export function isBuiltInModelId(id: number): boolean {
  return Number.isInteger(id) && id >= 0 && id < MODELS.length;
}

/** Исходная встроенная модель по id (до подмены пользовательской). */
export function getBuiltInModel(id: number): ModelDef {
  return MODELS.find((m) => m.id === id) ?? MODELS[id] ?? MODELS[0];
}

/** Встроенный объект заменён пользовательской моделью из редактора? */
export function isModelOverridden(id: number): boolean {
  return isBuiltInModelId(id) && customModels.has(id);
}

/** Все модели: встроенные (0–60) с учётом замен и пользовательские (id с 1000). */
export function allModels(): ModelDef[] {
  const customs = getCustomModels();
  const overrides = new Map<number, ModelDef>();
  const extra: ModelDef[] = [];
  for (const m of customs) {
    if (isBuiltInModelId(m.id)) overrides.set(m.id, m);
    else extra.push(m);
  }
  const list = MODELS.map((m) => overrides.get(m.id) ?? m);
  for (const m of extra) list.push(m);
  return list;
}

/** Пользовательская модель из редактора (id с 1000), а не замена встроенной. */
export function isCustomModel(id: number): boolean {
  return id >= CUSTOM_MODEL_ID_BASE && customModels.has(id);
}

export function hasModel(id: number): boolean {
  return customModels.has(id) || (Number.isInteger(id) && id >= 0 && id < MODELS.length);
}

export function getModel(id: number): ModelDef {
  return customModels.get(id) ?? getBuiltInModel(id);
}

/** Глубокая копия модели (для редактирования без изменения встроенного оригинала). */
export function cloneModelDef(model: ModelDef): ModelDef {
  return {
    ...model,
    vertices: model.vertices.map((v) => ({ ...v })),
    edges: model.edges.map((e) => ({ ...e })),
    normals: model.normals.map((n) => ({ ...n })),
    faces: model.faces.map((f) => ({
      ...f,
      normal: f.normal ? { ...f.normal } : null,
      triangles: f.triangles.map((t) => [t[0], t[1], t[2]] as [number, number, number]),
      vertices: [...f.vertices],
      explicit: f.explicit
        ? f.explicit.map((t) => [t[0], t[1], t[2]] as [number, number, number])
        : undefined,
      tint: f.tint ? ([f.tint[0], f.tint[1], f.tint[2]] as [number, number, number]) : undefined,
    })),
    hardpoints: model.hardpoints?.map((p) => ({ ...p })),
    hangarBays: model.hangarBays?.map((p) => ({ ...p })),
    beacons: model.beacons?.map((p) => ({ ...p })),
    exhausts: model.exhausts?.map((e) => ({ ...e, pos: { ...e.pos }, dir: { ...e.dir } })),
    custom: model.custom ? { ...model.custom } : undefined,
  };
}

export function modelFaceCenter(model: ModelDef, face: ModelFace): Vec3 {
  let x = 0, y = 0, z = 0;
  for (const vi of face.vertices) {
    x += model.vertices[vi].x;
    y += model.vertices[vi].y;
    z += model.vertices[vi].z;
  }
  const n = face.vertices.length || 1;
  return { x: x / n, y: y / n, z: z / n };
}

/** Радиус модели в мировых единицах (по вершинам). */
export function modelRadius(model: ModelDef): number {
  let r = 0;
  for (const v of model.vertices) r = Math.max(r, Math.hypot(v.x, v.y, v.z));
  return r;
}
