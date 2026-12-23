// Импорт пользовательских 3D-моделей (OBJ, STL, родной .ship.json) в ModelDef.
// Чистые функции без DOM: парсеры, нормализация (ориентация, центрирование,
// масштаб), сборка граней по треугольнику (как их ждёт игровой WebGL-рендер).

import {
  CUSTOM_MODEL_ID_BASE,
  modelRadius,
  type CustomModelMeta,
  type ExhaustPoint,
  type ModelDef,
  type ModelEdge,
  type ModelFace,
  type Vec3,
} from './models';

export interface ImportedMesh {
  /** Позиции вершин в исходных координатах файла. */
  positions: Vec3[];
  /** Треугольники — индексы в positions. */
  triangles: Array<[number, number, number]>;
}

export interface MeshBounds {
  min: Vec3;
  max: Vec3;
  width: number;
  height: number;
  length: number;
  center: Vec3;
}

export function meshBounds(positions: readonly Vec3[]): MeshBounds {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const p of positions) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  if (!Number.isFinite(minX)) {
    return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 }, width: 0, height: 0, length: 0, center: { x: 0, y: 0, z: 0 } };
  }
  return {
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
    width: maxX - minX,
    height: maxY - minY,
    length: maxZ - minZ,
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 },
  };
}

function sub(a: Vec3, b: Vec3): Vec3 { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  return l < 1e-12 ? { x: 0, y: 0, z: 1 } : { x: a.x / l, y: a.y / l, z: a.z / l };
}

/** Разбор текстового Wavefront OBJ: вершины (`v`) и грани (`f`, любые полигоны
 *  триангулируются веером; индексы 1-based и отрицательные; `vt`/`vn`/прочее
 *  игнорируются). */
export function parseObj(text: string): ImportedMesh {
  const positions: Vec3[] = [];
  const triangles: Array<[number, number, number]> = [];
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const tag = parts[0];
    if (tag === 'v') {
      const x = Number(parts[1]);
      const y = Number(parts[2]);
      const z = Number(parts[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      positions.push({ x, y, z });
    } else if (tag === 'f') {
      const idx: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const token = parts[i].split('/')[0];
        const raw = Number(token);
        if (!Number.isInteger(raw) || raw === 0) continue;
        const n = positions.length;
        const resolved = raw > 0 ? raw - 1 : n + raw;
        if (resolved < 0 || resolved >= n) continue;
        idx.push(resolved);
      }
      for (let k = 1; k + 1 < idx.length; k++) {
        const a = idx[0], b = idx[k], c = idx[k + 1];
        if (a !== b && b !== c && a !== c) triangles.push([a, b, c]);
      }
    }
  }
  if (positions.length === 0 || triangles.length === 0) {
    throw new Error('В OBJ не найдено вершин или граней');
  }
  return { positions, triangles };
}

/** Разбор STL: бинарный (80 байт заголовка, uint32 число треугольников,
 *  50 байт на треугольник) или ASCII (`solid ... facet normal ... vertex ...`). */
export function parseStl(data: ArrayBuffer | Uint8Array): ImportedMesh {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength < 15) throw new Error('Файл STL слишком короткий');
  const binary = isBinaryStl(bytes);
  return binary ? parseBinaryStl(bytes) : parseAsciiStl(decodeText(bytes));
}

function isBinaryStl(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 84) return false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = dv.getUint32(80, true);
  const expected = 84 + count * 50;
  if (expected === bytes.byteLength) return true;
  // Некоторые ASCII-STL начинаются с "solid"; бинарный с "solid" в заголовке
  // всё равно совпадёт по размеру выше.
  const head = decodeText(bytes.subarray(0, Math.min(64, bytes.byteLength))).trim().toLowerCase();
  if (head.startsWith('solid') && bytes.byteLength !== expected) return false;
  return false;
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function parseBinaryStl(bytes: Uint8Array): ImportedMesh {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = dv.getUint32(80, true);
  if (84 + count * 50 > bytes.byteLength) throw new Error('Повреждённый бинарный STL');
  const positions: Vec3[] = [];
  const triangles: Array<[number, number, number]> = [];
  let off = 84;
  for (let i = 0; i < count; i++) {
    off += 12; // нормаль грани — пересчитаем сами
    const a: Vec3 = { x: dv.getFloat32(off, true), y: dv.getFloat32(off + 4, true), z: dv.getFloat32(off + 8, true) };
    const b: Vec3 = { x: dv.getFloat32(off + 12, true), y: dv.getFloat32(off + 16, true), z: dv.getFloat32(off + 20, true) };
    const c: Vec3 = { x: dv.getFloat32(off + 24, true), y: dv.getFloat32(off + 28, true), z: dv.getFloat32(off + 32, true) };
    off += 36 + 2; // вершины + attribute byte count
    const base = positions.length;
    positions.push(a, b, c);
    triangles.push([base, base + 1, base + 2]);
  }
  if (triangles.length === 0) throw new Error('В STL нет треугольников');
  return { positions, triangles };
}

function parseAsciiStl(text: string): ImportedMesh {
  const tokens = text.toLowerCase().split(/\s+/).filter(Boolean);
  const positions: Vec3[] = [];
  const triangles: Array<[number, number, number]> = [];
  let i = 0;
  while (i < tokens.length) {
    if (tokens[i] === 'vertex') {
      const x = Number(tokens[i + 1]);
      const y = Number(tokens[i + 2]);
      const z = Number(tokens[i + 3]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        positions.push({ x, y, z });
      }
      i += 4;
    } else {
      i++;
    }
  }
  if (positions.length < 3 || positions.length % 3 !== 0) {
    throw new Error('В ASCII STL не найдено треугольников');
  }
  for (let k = 0; k < positions.length; k += 3) {
    triangles.push([k, k + 1, k + 2]);
  }
  return { positions, triangles };
}

/** Автоопределение формата по имени файла/содержимому. */
export function parseMeshFile(fileName: string, data: ArrayBuffer | Uint8Array | string): ImportedMesh {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.obj')) {
    return parseObj(typeof data === 'string' ? data : decodeText(data instanceof Uint8Array ? data : new Uint8Array(data)));
  }
  if (lower.endsWith('.stl')) {
    return parseStl(typeof data === 'string' ? new TextEncoder().encode(data) : data);
  }
  throw new Error(`Неподдерживаемый формат файла: ${fileName} (нужен .obj или .stl)`);
}

export type ModelOrientation = 'y-up' | 'z-up' | 'identity';

/** Преобразование из системы файла в систему игры (+X вправо, +Y вниз, +Z нос):
 *  - y-up (OBJ/glTF/большинство STL): (x, y, z) → (x, -y, z);
 *  - z-up (STL для 3D-печати): (x, y, z) → (x, -z, y);
 *  - identity: без изменений. */
export function orientPoint(p: Vec3, orientation: ModelOrientation): Vec3 {
  if (orientation === 'y-up') return { x: p.x, y: -p.y, z: p.z };
  if (orientation === 'z-up') return { x: p.x, y: -p.z, z: p.y };
  return { x: p.x, y: p.y, z: p.z };
}

/** Поворот вершины вокруг оси на угол (радианы). */
export function rotatePoint(p: Vec3, axis: 'x' | 'y' | 'z', angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  if (axis === 'x') return { x: p.x, y: p.y * c - p.z * s, z: p.y * s + p.z * c };
  if (axis === 'y') return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c };
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c, z: p.z };
}

export interface CustomModelParams {
  id?: number;
  title: string;
  name: string;
  description: string;
  faction: CustomModelMeta['faction'];
  role: CustomModelMeta['role'];
  /** Радиус модели в игровых единицах (по нему масштабируется меш). */
  radius: number;
  maxSpeed: number;
  maxEnergy: number;
  laserChance: number;
  /** Радиус столкновения в игровых единицах (в ModelDef хранится ×256). */
  collisionWorld: number;
  rating: number;
  bounty: number;
  cargo: number;
  launchMask: number;
  orientation?: ModelOrientation;
  flipNormals?: boolean;
  sourceFile?: string;
  exhausts?: ExhaustPoint[];
  hardpoints?: Vec3[];
  hangarBays?: Vec3[];
  beacons?: Vec3[];
}

export const MAX_IMPORT_TRIANGLES = 40000;

/** Собрать ModelDef из импортированного меша: ориентация → центрирование →
 *  масштаб на радиус → грани-треугольники с нормалями → метаданные. */
export function buildModelFromMesh(mesh: ImportedMesh, params: CustomModelParams): ModelDef {
  if (mesh.triangles.length === 0) throw new Error('В модели нет треугольников');
  if (mesh.triangles.length > MAX_IMPORT_TRIANGLES) {
    throw new Error(`Слишком много треугольников: ${mesh.triangles.length} (максимум ${MAX_IMPORT_TRIANGLES})`);
  }
  const orientation = params.orientation ?? 'y-up';
  const oriented = mesh.positions.map((p) => orientPoint(p, orientation));
  const bounds = meshBounds(oriented);
  const center = bounds.center;
  let maxR = 0;
  const centered = oriented.map((p) => ({ x: p.x - center.x, y: p.y - center.y, z: p.z - center.z }));
  for (const p of centered) maxR = Math.max(maxR, Math.hypot(p.x, p.y, p.z));
  if (!(maxR > 1e-9)) throw new Error('Модель вырождена: все вершины в одной точке');
  const targetRadius = Math.max(0.05, Math.min(6, params.radius));
  const k = targetRadius / maxR;

  // Сварка совпадающих вершин после масштабирования с точностью 1e-5 радиуса.
  const welded: Vec3[] = [];
  const remap = new Map<string, number>();
  const indices: number[] = [];
  const q = Math.max(1e-5, targetRadius * 1e-4);
  for (const p of centered) {
    const x = p.x * k, y = p.y * k, z = p.z * k;
    const key = `${Math.round(x / q)}|${Math.round(y / q)}|${Math.round(z / q)}`;
    let idx = remap.get(key);
    if (idx === undefined) {
      idx = welded.length;
      welded.push({ x, y, z });
      remap.set(key, idx);
    }
    indices.push(idx);
  }

  const vertices: Vec3[] = welded;
  const normals: Vec3[] = [];
  const faces: ModelFace[] = [];
  const edges: ModelEdge[] = [];
  const edgeMap = new Map<string, number>();
  const addEdge = (a: number, b: number, faceIdx: number): void => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = `${lo}-${hi}`;
    const existing = edgeMap.get(key);
    if (existing === undefined) {
      edgeMap.set(key, edges.length);
      edges.push({ a: lo, b: hi, threshold: 31, faces: (faceIdx & 0x0f) });
    } else {
      const e = edges[existing];
      const f1 = e.faces & 0x0f;
      const f2 = (e.faces >> 4) & 0x0f;
      if (f1 === (faceIdx & 0x0f) || f2 === (faceIdx & 0x0f)) return;
      e.faces = (e.faces & 0x0f) | (((faceIdx & 0x0f)) << 4);
    }
  };

  // Y-up → Y-down — отражение (определитель −1): меняет обход вершин, поэтому
  // для него переворачиваем порядок b/c, чтобы внешние нормали остались внешними.
  const reflected = orientation === 'y-up';
  for (const [ia, ib0, ic0] of mesh.triangles) {
    const ib = reflected ? ic0 : ib0;
    const ic = reflected ? ib0 : ic0;
    const a = indices[ia], b = indices[ib], c = indices[ic];
    if (a === undefined || b === undefined || c === undefined) continue;
    if (a === b || b === c || a === c) continue;
    const pa = vertices[a], pb = vertices[b], pc = vertices[c];
    if (!pa || !pb || !pc) continue;
    const e1 = sub(pb, pa);
    const e2 = sub(pc, pa);
    let n = cross(e1, e2);
    if (Math.hypot(n.x, n.y, n.z) < 1e-12) continue; // вырожденный треугольник
    n = norm(n);
    if (params.flipNormals) n = { x: -n.x, y: -n.y, z: -n.z };
    const normalIndex = normals.length;
    normals.push(n);
    faces.push({
      normalIndex,
      normal: n,
      triangles: [[a, b, c]],
      vertices: [a, b, c],
      explicit: [[a, b, c]],
      twoSided: true,
    });
    addEdge(a, b, normalIndex);
    addEdge(b, c, normalIndex);
    addEdge(c, a, normalIndex);
  }
  if (faces.length === 0) throw new Error('Все треугольники вырождены');

  const id = params.id ?? nextCustomModelId();
  const custom: CustomModelMeta = {
    faction: params.faction,
    role: params.role,
    sourceFile: params.sourceFile,
    createdAt: Date.now(),
  };
  const model: ModelDef = {
    id,
    name: params.name.trim() || `Custom${id}`,
    title: params.title.trim() || params.name.trim() || 'Пользовательский корабль',
    description: params.description.trim() || 'Пользовательская модель, загруженная через редактор.',
    class: 0,
    catalogFlags: 0,
    cargo: Math.max(0, Math.round(params.cargo)),
    collision: Math.max(16, Math.min(255, Math.round(params.collisionWorld * 256))),
    laserChance: Math.max(0, Math.min(255, Math.round(params.laserChance))),
    vertexCount: vertices.length,
    edgeCount: edges.length,
    normalCount: normals.length,
    maxSpeed: Math.max(0, Math.min(255, Math.round(params.maxSpeed))),
    maxEnergy: Math.max(20, Math.min(254, Math.round(params.maxEnergy))),
    bounty: Math.max(0, Math.round(params.bounty)),
    launchMask: Math.max(0, Math.min(7, Math.round(params.launchMask))),
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: Math.max(0, Math.round(params.rating)),
    vertices,
    edges,
    normals,
    faces,
    hardpoints: params.hardpoints ?? [],
    hangarBays: params.hangarBays ?? [],
    beacons: params.beacons ?? [],
    exhausts: params.exhausts ?? [],
    custom,
  };
  return model;
}

/** Скопировать геометрию (и по желанию точки) из source в существующий объект
 *  target, не меняя его id, название, описание и характеристики. Если задан
 *  radius, геометрия масштабируется под этот радиус. */
export function copyGeometryInto(
  target: ModelDef,
  source: ModelDef,
  opts: { radius?: number; copyMarkers?: boolean } = {},
): void {
  const src: ModelDef = {
    ...source,
    vertices: source.vertices.map((v) => ({ ...v })),
    edges: source.edges.map((e) => ({ ...e })),
    normals: source.normals.map((n) => ({ ...n })),
    faces: source.faces.map((f) => ({
      ...f,
      normal: f.normal ? { ...f.normal } : null,
      triangles: f.triangles.map((t) => [t[0], t[1], t[2]] as [number, number, number]),
      vertices: [...f.vertices],
      explicit: f.explicit
        ? f.explicit.map((t) => [t[0], t[1], t[2]] as [number, number, number])
        : undefined,
      tint: f.tint ? ([f.tint[0], f.tint[1], f.tint[2]] as [number, number, number]) : undefined,
    })),
    hardpoints: source.hardpoints?.map((p) => ({ ...p })),
    hangarBays: source.hangarBays?.map((p) => ({ ...p })),
    beacons: source.beacons?.map((p) => ({ ...p })),
    exhausts: source.exhausts?.map((e) => ({ ...e, pos: { ...e.pos }, dir: { ...e.dir } })),
  };
  if (opts.radius && opts.radius > 0) {
    const current = modelRadius(src);
    if (current > 1e-9) {
      const k = opts.radius / current;
      transformModelGeometry(src, (p) => ({ x: p.x * k, y: p.y * k, z: p.z * k }));
    }
  }
  target.vertices = src.vertices;
  target.edges = src.edges;
  target.normals = src.normals;
  target.faces = src.faces;
  target.vertexCount = src.vertices.length;
  target.edgeCount = src.edges.length;
  target.normalCount = src.normals.length;
  if (opts.copyMarkers) {
    target.exhausts = src.exhausts ?? [];
    target.hardpoints = src.hardpoints ?? [];
    target.hangarBays = src.hangarBays ?? [];
    target.beacons = src.beacons ?? [];
  } else {
    target.exhausts = [];
    target.hardpoints = [];
    target.hangarBays = [];
    target.beacons = [];
  }
}

export interface ReplaceGeometryOptions {
  orientation?: ModelOrientation;
  radius?: number;
  flipNormals?: boolean;
  sourceFile?: string;
  /** Сохранить старые точки (сопла, турели, ангары, маячки) — по умолчанию нет. */
  keepMarkers?: boolean;
}

/** Заменить геометрию существующего объекта моделью из файла (OBJ/STL):
 *  id, название, описание и характеристики объекта сохраняются. */
export function replaceModelGeometryWithMesh(
  target: ModelDef,
  mesh: ImportedMesh,
  opts: ReplaceGeometryOptions = {},
): void {
  const radius = opts.radius ?? Math.max(0.05, modelRadius(target));
  const built = buildModelFromMesh(mesh, {
    id: target.id,
    title: target.title,
    name: target.name,
    description: target.description,
    faction: 'trade',
    role: 'trader',
    radius,
    maxSpeed: target.maxSpeed,
    maxEnergy: target.maxEnergy,
    laserChance: target.laserChance,
    collisionWorld: Math.max(0.06, target.collision / 256),
    rating: target.rating,
    bounty: target.bounty,
    cargo: target.cargo,
    launchMask: target.launchMask,
    orientation: opts.orientation,
    flipNormals: opts.flipNormals,
    sourceFile: opts.sourceFile,
  });
  copyGeometryInto(target, built, { copyMarkers: opts.keepMarkers === true });
}

/** Единичный вектор по метке оси («+X», «-Y», …) — для выбора верха/носа модели. */
export function axisVectorFromKey(key: string): Vec3 | null {
  switch (key.trim().toUpperCase()) {
    case '+X': return { x: 1, y: 0, z: 0 };
    case '-X': return { x: -1, y: 0, z: 0 };
    case '+Y': return { x: 0, y: 1, z: 0 };
    case '-Y': return { x: 0, y: -1, z: 0 };
    case '+Z': return { x: 0, y: 0, z: 1 };
    case '-Z': return { x: 0, y: 0, z: -1 };
    default: return null;
  }
}

/** Применить линейное преобразование ко всей геометрии модели: вершины, нормали,
 *  грани и точки (сопла, турели, ангары, маячки). Направления нормализуются. */
export function transformModelGeometry(model: ModelDef, transform: (p: Vec3) => Vec3): void {
  for (const v of model.vertices) {
    const r = transform(v);
    v.x = r.x; v.y = r.y; v.z = r.z;
  }
  for (const n of model.normals) {
    const r = norm(transform(n));
    n.x = r.x; n.y = r.y; n.z = r.z;
  }
  for (const f of model.faces) {
    if (f.normal) f.normal = norm(transform(f.normal));
  }
  for (const e of model.exhausts ?? []) {
    const p = transform(e.pos);
    const d = norm(transform(e.dir));
    e.pos.x = p.x; e.pos.y = p.y; e.pos.z = p.z;
    e.dir.x = d.x; e.dir.y = d.y; e.dir.z = d.z;
  }
  for (const list of [model.hardpoints, model.hangarBays, model.beacons]) {
    if (!list) continue;
    for (const p of list) {
      const r = transform(p);
      p.x = r.x; p.y = r.y; p.z = r.z;
    }
  }
}

/**
 * Выровнять модель по осям игры: «верх» модели (up) должен смотреть вверх
 * экрана/игры (ось −Y), «нос» (forward) — вперёд (+Z). Возвращает false, если
 * оси не перпендикулярны (верх и нос вдоль одной оси).
 */
export function alignModelOrientation(model: ModelDef, up: Vec3, forward: Vec3): boolean {
  const u = norm(up);
  const fwdRaw = norm(forward);
  // Проекция носа на плоскость, перпендикулярную верху.
  const f = sub(fwdRaw, {
    x: u.x * (fwdRaw.x * u.x + fwdRaw.y * u.y + fwdRaw.z * u.z),
    y: u.y * (fwdRaw.x * u.x + fwdRaw.y * u.y + fwdRaw.z * u.z),
    z: u.z * (fwdRaw.x * u.x + fwdRaw.y * u.y + fwdRaw.z * u.z),
  });
  if (Math.hypot(f.x, f.y, f.z) < 0.05) return false;
  const fn = norm(f);
  // Правая ось: right = forward × up (для игры: (0,0,1) × (0,-1,0) = +X).
  const right = norm(cross(fn, u));
  const transform = (p: Vec3): Vec3 => ({
    x: p.x * right.x + p.y * right.y + p.z * right.z,
    y: -(p.x * u.x + p.y * u.y + p.z * u.z),
    z: p.x * fn.x + p.y * fn.y + p.z * fn.z,
  });
  transformModelGeometry(model, transform);
  return true;
}

/** Следующий свободный id пользовательской модели (начиная с 1000). */
let nextCustomId = CUSTOM_MODEL_ID_BASE;
export function nextCustomModelId(): number {
  return nextCustomId++;
}
export function setNextCustomModelId(id: number): void {
  if (Number.isFinite(id) && id >= CUSTOM_MODEL_ID_BASE) nextCustomId = Math.floor(id);
}

/** Текстовое описание модели для экспорта (.ship.json). */
export function serializeCustomModel(model: ModelDef): string {
  return JSON.stringify({ format: 'elite3-ship', version: 1, model }, null, 1);
}

/** Разбор .ship.json, проверка и регистрация формы (id при необходимости новый). */
export function deserializeCustomModel(text: string, forceNewId = false): ModelDef {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Некорректный JSON файла модели');
  }
  const obj = parsed as { format?: string; model?: Partial<ModelDef> } | Partial<ModelDef> | null;
  if (!obj || typeof obj !== 'object') throw new Error('Пустой файл модели');
  const raw = ('model' in obj && obj.model) ? obj.model : (obj as Partial<ModelDef>);
  const verts = raw.vertices;
  const faces = raw.faces;
  if (!Array.isArray(verts) || !Array.isArray(faces) || verts.length === 0 || faces.length === 0) {
    throw new Error('В файле модели нет вершин или граней');
  }
  for (const v of verts) {
    if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
      throw new Error('Некорректные координаты вершин');
    }
  }
  const id = forceNewId || !Number.isInteger(raw.id as number) || (raw.id as number) < CUSTOM_MODEL_ID_BASE
    ? nextCustomModelId()
    : (raw.id as number);
  const norms = Array.isArray(raw.normals) && raw.normals.length > 0
    ? raw.normals.map((n) => norm(n))
    : faces.map((f) => norm(f.normal ?? { x: 0, y: 0, z: 1 }));
  const custom: CustomModelMeta = {
    faction: raw.custom?.faction === 'empire' || raw.custom?.faction === 'pirates' ? raw.custom.faction : 'trade',
    role: raw.custom?.role === 'combat' || raw.custom?.role === 'explorer' || raw.custom?.role === 'liner' ? raw.custom.role : 'trader',
    sourceFile: raw.custom?.sourceFile,
    createdAt: raw.custom?.createdAt ?? Date.now(),
  };
  const model: ModelDef = {
    id,
    name: String(raw.name ?? `Custom${id}`),
    title: String(raw.title ?? 'Пользовательский корабль'),
    description: String(raw.description ?? 'Пользовательская модель.'),
    class: 0,
    catalogFlags: 0,
    cargo: Number(raw.cargo) || 0,
    collision: Math.max(16, Math.min(255, Number(raw.collision) || 90)),
    laserChance: Math.max(0, Math.min(255, Number(raw.laserChance) || 120)),
    vertexCount: verts.length,
    edgeCount: Array.isArray(raw.edges) ? raw.edges.length : 0,
    normalCount: norms.length,
    maxSpeed: Math.max(0, Math.min(255, Number(raw.maxSpeed) || 24)),
    maxEnergy: Math.max(20, Math.min(254, Number(raw.maxEnergy) || 120)),
    bounty: Math.max(0, Number(raw.bounty) || 0),
    launchMask: Math.max(0, Math.min(7, Number(raw.launchMask) || 0)),
    dotDistance: 31,
    flags: 0,
    normalScale: 1,
    laserVertex: 0,
    rating: Math.max(0, Number(raw.rating) || 0),
    vertices: verts.map((v) => ({ x: v.x, y: v.y, z: v.z })),
    edges: Array.isArray(raw.edges) ? raw.edges.map((e) => ({ a: e.a, b: e.b, threshold: e.threshold ?? 31, faces: e.faces ?? 0x0f })) : [],
    normals: norms,
    faces: faces.map((f, i) => ({
      normalIndex: typeof f.normalIndex === 'number' ? f.normalIndex : i,
      normal: f.normal ?? norms[i] ?? { x: 0, y: 0, z: 1 },
      triangles: Array.isArray(f.triangles) ? f.triangles : [],
      vertices: Array.isArray(f.vertices) ? f.vertices : [],
      explicit: f.explicit,
      tint: f.tint,
      twoSided: f.twoSided ?? true,
    })),
    hardpoints: Array.isArray(raw.hardpoints) ? raw.hardpoints : [],
    hangarBays: Array.isArray(raw.hangarBays) ? raw.hangarBays : [],
    beacons: Array.isArray(raw.beacons) ? raw.beacons : [],
    exhausts: Array.isArray(raw.exhausts) ? raw.exhausts.map((e) => ({ pos: { ...e.pos }, dir: norm(e.dir), scale: e.scale ?? 1 })) : [],
    custom,
  };
  return model;
}

/** Габариты и производные параметры готовой модели (для формы редактора). */
export function modelSummary(model: ModelDef): {
  vertices: number; faces: number; triangles: number; width: number; height: number; length: number; radius: number;
} {
  let triangles = 0;
  for (const f of model.faces) triangles += f.explicit ? f.explicit.length : f.triangles.length;
  let radius = 0;
  for (const v of model.vertices) radius = Math.max(radius, Math.hypot(v.x, v.y, v.z));
  const b = meshBounds(model.vertices);
  return {
    vertices: model.vertices.length,
    faces: model.faces.length,
    triangles,
    width: b.width,
    height: b.height,
    length: b.length,
    radius,
  };
}
