// Подготовленные данные модели для WebGL-рендера: статическая часть (нормали граней,
// касательные для текстурных координат, локальные координаты и индексы углов
// треугольников) считается один раз на модель и кешируется, а в кадре остаётся
// только трансформация вершин и запись плоского буфера. Для полигональных
// моделей (тысячи треугольников) это убирает пересчёт нормалей/UV и создание
// объектов в каждом кадре.

import { modelRadius, type ModelDef, type Vec3 } from '../core/models';

export interface PreparedFace {
  /** Единичная нормаль грани в локальных координатах модели. */
  nx: number;
  ny: number;
  nz: number;
  /** Центр грани (среднее её вершин) в локальных координатах. */
  cx: number;
  cy: number;
  cz: number;
  /** Двусторонняя грань (импортированные модели): нормаль разворачивается к глазу. */
  twoSided: boolean;
  /** Множитель цвета грани (tint). */
  tr: number;
  tg: number;
  tb: number;
  /** Диапазон в углах (corners): [start, end), кратно 3. */
  start: number;
  end: number;
}

export interface PreparedModel {
  model: ModelDef;
  /** Локальные позиции вершин (3 float на вершину); для веерных граней в конец
   *  добавлены виртуальные центральные вершины. */
  localPos: Float32Array;
  /** Число вершин в localPos (включая виртуальные центры). */
  vertexCount: number;
  faces: PreparedFace[];
  /** Индекс вершины в localPos для каждого угла треугольника. */
  corners: Uint32Array;
  /** Текстурные координаты угла до деления на локальный радиус (u = v·t1, v = v·t2). */
  cornerU: Float32Array;
  cornerV: Float32Array;
  /** Радиус модели (по вершинам). */
  radius: number;
  /** Число треугольников (углов / 3). */
  triangleCount: number;
  /** Все грани двусторонние (импортированные модели): можно рисовать статическим
   *  VBO без отсечения и с разворотом нормали в шейдере. */
  allTwoSided: boolean;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  return l < 1e-12 ? { x: 0, y: 0, z: 1 } : { x: a.x / l, y: a.y / l, z: a.z / l };
}

/** Построить подготовленные данные модели (чистая функция, без кеша). */
export function prepareModelGeometry(model: ModelDef): PreparedModel {
  const verts = model.vertices;
  const baseCount = verts.length;
  const localList: number[] = new Array(baseCount * 3);
  for (let i = 0; i < baseCount; i++) {
    const v = verts[i];
    localList[i * 3] = v.x;
    localList[i * 3 + 1] = v.y;
    localList[i * 3 + 2] = v.z;
  }
  const faces: PreparedFace[] = [];
  const cornerList: number[] = [];
  const uList: number[] = [];
  const vList: number[] = [];

  for (const face of model.faces) {
    if (!face.normal) continue;
    const n = norm(face.normal);
    // Касательная пара для плоскостных текстурных координат (как в старом рендере).
    const helper: Vec3 = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const t1 = norm(cross(helper, n));
    const t2 = norm(cross(n, t1));
    let cx = 0, cy = 0, cz = 0;
    for (const vi of face.vertices) {
      const p = verts[vi];
      cx += p.x; cy += p.y; cz += p.z;
    }
    const inv = 1 / Math.max(1, face.vertices.length);
    cx *= inv; cy *= inv; cz *= inv;

    const start = cornerList.length;
    const uvOf = (p: Vec3): [number, number] => [dot(p, t1), dot(p, t2)];
    const pushCorner = (index: number, p: Vec3): void => {
      cornerList.push(index);
      const uv = uvOf(p);
      uList.push(uv[0]);
      vList.push(uv[1]);
    };

    if (face.explicit && face.explicit.length > 0) {
      for (const [a, b, c] of face.explicit) {
        const pa = verts[a], pb = verts[b], pc = verts[c];
        if (!pa || !pb || !pc) continue;
        pushCorner(a, pa);
        pushCorner(b, pb);
        pushCorner(c, pc);
      }
    } else {
      // Веер от виртуального центра грани: добавляем центр как отдельную вершину.
      const centerIndex = localList.length / 3;
      localList.push(cx, cy, cz);
      const center: Vec3 = { x: cx, y: cy, z: cz };
      for (const [a, bIdx] of face.triangles) {
        const pa = verts[a];
        if (!pa) continue;
        const pb = bIdx >= 0 ? verts[bIdx] : center;
        if (!pb) continue;
        pushCorner(a, pa);
        pushCorner(bIdx >= 0 ? bIdx : centerIndex, pb);
        pushCorner(centerIndex, center);
      }
    }
    const end = cornerList.length;
    if (end === start) continue;
    faces.push({
      nx: n.x, ny: n.y, nz: n.z,
      cx, cy, cz,
      twoSided: face.twoSided === true,
      tr: face.tint ? face.tint[0] : 1,
      tg: face.tint ? face.tint[1] : 1,
      tb: face.tint ? face.tint[2] : 1,
      start,
      end,
    });
  }

  return {
    model,
    localPos: new Float32Array(localList),
    vertexCount: localList.length / 3,
    faces,
    corners: new Uint32Array(cornerList),
    cornerU: new Float32Array(uList),
    cornerV: new Float32Array(vList),
    radius: modelRadius(model),
    triangleCount: cornerList.length / 3,
    allTwoSided: faces.length > 0 && faces.every((f) => f.twoSided),
  };
}

const cache = new WeakMap<ModelDef, PreparedModel>();

/** Подготовленные данные модели из кеша (строятся один раз на объект модели). */
export function getPreparedModel(model: ModelDef): PreparedModel {
  let prepared = cache.get(model);
  if (!prepared) {
    prepared = prepareModelGeometry(model);
    cache.set(model, prepared);
  }
  return prepared;
}
