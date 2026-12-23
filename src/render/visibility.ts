// Видимость граней модели: чистая функция, отделённая от WebGL для проверки в тестах.

import type { Basis, Vec3 } from '../core/game';
import { dot, sub, norm, vecToWorld } from '../core/game';
import type { ModelDef } from '../core/models';

export interface WarpScaleLike {
  sx: number;
  sy: number;
  sz: number;
}

/** Мировые координаты вершин модели с учётом базиса, позиции и масштаба перехода. */
export function worldVertices(
  model: Pick<ModelDef, 'vertices'>,
  basis: Basis,
  pos: Vec3,
  s: WarpScaleLike,
): Vec3[] {
  return model.vertices.map((v) => ({
    x: pos.x + basis.r.x * v.x * s.sx + basis.d.x * v.y * s.sy + basis.f.x * v.z * s.sz,
    y: pos.y + basis.r.y * v.x * s.sx + basis.d.y * v.y * s.sy + basis.f.y * v.z * s.sz,
    z: pos.z + basis.r.z * v.x * s.sx + basis.d.z * v.y * s.sy + basis.f.z * v.z * s.sz,
  }));
}

/**
 * Признаки видимости граней по номеру грани (face.normalIndex — он же номер из
 * тетрады ребра таблицы модели). Индекс в массиве model.faces с ним не совпадает:
 * порядок faces задаётся порядком рёбер, поэтому хранить флаги нужно по номеру грани.
 * Грань видна, если её внешняя нормаль направлена к наблюдателю.
 */
export function computeFaceVisibility(
  model: Pick<ModelDef, 'faces' | 'normals'>,
  basis: Basis,
  eye: Vec3,
  wv: Vec3[],
): boolean[] {
  const out: boolean[] = new Array(Math.max(model.normals.length, model.faces.length)).fill(true);
  if (model.faces.length === 0 || model.normals.length === 0) return out;
  for (const face of model.faces) {
    const n = face.normal;
    if (!n || face.twoSided) { out[face.normalIndex] = true; continue; }
    const nw = norm(vecToWorld(basis, n));
    let cx = 0, cy = 0, cz = 0;
    for (const vi of face.vertices) {
      const p = wv[vi];
      cx += p.x; cy += p.y; cz += p.z;
    }
    const inv = 1 / Math.max(1, face.vertices.length);
    const center = { x: cx * inv, y: cy * inv, z: cz * inv };
    const toEye = sub(eye, center);
    out[face.normalIndex] = dot(nw, toEye) > 0;
  }
  return out;
}

/** Видно ли ребро: хотя бы одна из двух соседних граней должна быть видимой. */
export function edgeVisible(edge: { faces: number }, faceVisible: boolean[]): boolean {
  const f1 = edge.faces & 0x0f;
  const f2 = (edge.faces >> 4) & 0x0f;
  if (f1 === 0x0f && f2 === 0x0f) return true;
  const v1 = f1 !== 0x0f ? faceVisible[f1] === true : false;
  const v2 = f2 !== 0x0f ? faceVisible[f2] === true : false;
  return v1 || v2;
}
