// Визуальные трансформации кораблей для анимаций гиперперехода и J-режима.
// Чистая функция: по состоянию объекта возвращает масштабы по осям и силу свечения.

import type { JumpAnim, SpaceObject } from '../core/game';
import { TRAFFIC_DOCK_FRAMES, TRAFFIC_LAUNCH_FRAMES } from '../core/game';

export interface WarpScale {
  sx: number;
  sy: number;
  sz: number;
  /** 0..1 — насколько ярко/бело светится корпус во время перехода. */
  glow: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInCubic(t: number): number {
  const c = clamp01(t);
  return c * c * c;
}

/**
 * Масштаб и свечение корабля в зависимости от анимации перехода:
 * - jumpAnim 'in'/'out' с kind 'hyper' — корабль сжимается в точку/вырастает из точки;
 * - jumpAnim 'in'/'out' с kind 'j' — вытягивается/сжимается вдоль курса (звёздный след);
 * - stationTraffic launch/dock — плавное появление из станции и заход в неё.
 */
export function warpScale(obj: Pick<SpaceObject, 'jumpAnim' | 'trafficStage' | 'trafficTimer'>): WarpScale {
  const anim: JumpAnim | undefined = obj.jumpAnim;
  if (anim) {
    const t = clamp01(anim.elapsed / Math.max(1, anim.duration));
    if (anim.kind === 'hyper') {
      const s = anim.dir === 'in' ? easeOutCubic(t) : 1 - easeInCubic(t);
      const k = 0.04 + 0.96 * s;
      return { sx: k, sy: k, sz: k, glow: 1 };
    }
    // J-режим: вытягивание вдоль продольной оси f
    if (anim.dir === 'in') {
      const k = easeOutCubic(t);
      const perp = 0.12 + 0.88 * k;
      const along = 1 + (1 - k) * 3.4;
      return { sx: perp, sy: perp, sz: along, glow: 1 - 0.4 * k };
    }
    const k = easeInCubic(t);
    const perp = 1 - 0.88 * k;
    const along = 1 + 4.4 * k;
    return { sx: perp, sy: perp, sz: along, glow: 0.6 + 0.4 * clamp01(t * 2) };
  }
  if (obj.trafficStage === 'launch') {
    const timer = obj.trafficTimer ?? 0;
    const k = 1 - clamp01(timer / TRAFFIC_LAUNCH_FRAMES);
    const s = 0.12 + 0.88 * easeOutCubic(k);
    return { sx: s, sy: s, sz: s, glow: 0.85 * (1 - k) };
  }
  if (obj.trafficStage === 'dock') {
    const timer = obj.trafficTimer ?? 0;
    const k = clamp01(timer / TRAFFIC_DOCK_FRAMES);
    const s = Math.max(0.03, easeInCubic(k));
    return { sx: s, sy: s, sz: s, glow: 0.85 * (1 - k) };
  }
  return { sx: 1, sy: 1, sz: 1, glow: 0 };
}
