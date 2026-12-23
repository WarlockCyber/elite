// Мигающий маячок на большом астероиде с шахтой.
// Чистые функции: яркость вспышки по времени и мировая точка маячка.

import type { ModelDef } from '../core/models';
import type { SpaceObject, Vec3 } from '../core/game';
import { add, vecToWorld } from '../core/game';

/** Период мигания маячка, с. */
export const ASTEROID_BEACON_PERIOD = 1.3;
/** Длительность яркой вспышки внутри периода (доля периода). */
export const ASTEROID_BEACON_FLASH = 0.18;

/** Яркость маячка 0..1 в момент времени time (с): короткая вспышка и тьма. */
export function asteroidBeaconIntensity(time: number, phase = 0): number {
  const p = (((time / ASTEROID_BEACON_PERIOD + phase) % 1) + 1) % 1;
  if (p >= ASTEROID_BEACON_FLASH) return 0;
  return Math.sin((p / ASTEROID_BEACON_FLASH) * Math.PI);
}

/** Локальная точка маячка на модели (верх антенны), если она не задана. */
export function asteroidBeaconLocal(model: ModelDef, radius: number): Vec3 {
  const first = model.beacons && model.beacons.length > 0 ? model.beacons[0] : null;
  if (first) return first;
  return { x: 0, y: -radius * 0.9, z: 0 };
}

/** Мировая позиция маячка астероида с учётом его поворота. */
export function asteroidBeaconWorld(obj: SpaceObject): Vec3 {
  return add(obj.pos, vecToWorld(obj.basis, asteroidBeaconLocal(obj.model, obj.radius)));
}
