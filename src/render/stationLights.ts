// Посадочные огни по углам входного шлюза станции.
// Чистые функции: мировые позиции углов проёма, видимость передней грани
// и последовательность мигания (огоньки «бегут» по кругу).

import type { Basis, Vec3 } from '../core/game';
import { dot, sub } from '../core/game';
import { CORIOLIS_SCALE } from '../core/models';

/** Плоскость передней грани Coriolis в локальных координатах модели (160/256 с учётом масштаба станции). */
export const STATION_GATE_PLANE_Z = (160 / 256) * CORIOLIS_SCALE;

/** Углы прямоугольного проёма шлюза (20×60 в сырых единицах модели, /256). */
export const STATION_GATE_CORNERS: Vec3[] = [
  { x: (10 / 256) * CORIOLIS_SCALE, y: (30 / 256) * CORIOLIS_SCALE, z: STATION_GATE_PLANE_Z }, // правый верхний
  { x: (-10 / 256) * CORIOLIS_SCALE, y: (30 / 256) * CORIOLIS_SCALE, z: STATION_GATE_PLANE_Z }, // левый верхний
  { x: (-10 / 256) * CORIOLIS_SCALE, y: (-30 / 256) * CORIOLIS_SCALE, z: STATION_GATE_PLANE_Z }, // левый нижний
  { x: (10 / 256) * CORIOLIS_SCALE, y: (-30 / 256) * CORIOLIS_SCALE, z: STATION_GATE_PLANE_Z }, // правый нижний
];

/** Период полного цикла мигания огней, с. */
export const LANDING_LIGHT_PERIOD = 1.4;

/**
 * Яркость огня 0..1 в момент времени time (с). Огни мигают попарно:
 * диагональные углы (0, 2) и (1, 3) вспыхивают по очереди — как
 * посадочные огни на полосе.
 */
export function landingLightIntensity(
  time: number,
  index: number,
  count = STATION_GATE_CORNERS.length,
): number {
  if (count <= 0) return 0;
  const group = ((index % 2) + 2) % 2;
  const p = (((time / LANDING_LIGHT_PERIOD) + group * 0.5) % 1 + 1) % 1;
  if (p >= 0.5) return 0;
  const k = Math.sin(Math.PI * (p / 0.5));
  return k * k;
}

/** Мировая позиция угла проёма с учётом вращения станции вокруг оси стыковки. */
export function stationGateCornerWorld(
  basis: Basis,
  pos: Vec3,
  corner: Vec3,
): Vec3 {
  return {
    x: pos.x + basis.r.x * corner.x + basis.d.x * corner.y + basis.f.x * corner.z,
    y: pos.y + basis.r.y * corner.x + basis.d.y * corner.y + basis.f.y * corner.z,
    z: pos.z + basis.r.z * corner.x + basis.d.z * corner.y + basis.f.z * corner.z,
  };
}

/** Виден ли проём с точки eye: передняя грань (нормаль +f) обращена к камере. */
export function stationGateVisible(basis: Basis, pos: Vec3, eye: Vec3): boolean {
  const front = {
    x: pos.x + basis.f.x * STATION_GATE_PLANE_Z,
    y: pos.y + basis.f.y * STATION_GATE_PLANE_Z,
    z: pos.z + basis.f.z * STATION_GATE_PLANE_Z,
  };
  return dot(basis.f, sub(eye, front)) > 0;
}
