// Пламя сопел двигателей: мерцающий огненный шарик, который растёт и ярче
// светится с увеличением ускорения (в разумных пределах). Чистые функции —
// используются и WebGL-рендером игры (src/render/gl.ts), и мини-окном
// «Вид 5 · в игре» в редакторе моделей (src/editor/editor.ts), и тестами.

import type { Vec3 } from '../core/game';

export interface ExhaustFlameInput {
  /** Номер кадра игры (или тик анимации превью) — для мерцания. */
  frame: number;
  /** Семя сопла (номер слота/модели/индекса) — у каждого сопла своё мерцание. */
  seed: number;
  /** Скорость корабля (0..31 у игрока, до ~40 у NPC). */
  speed: number;
  /** Ускорение/тяга: 0 — без тяги, 1 — обычная, 2 — форсаж. */
  acceleration: number;
  /** Радиус корабля в мировых единицах. */
  shipRadius: number;
  /** Относительный размер сопла из модели (по умолчанию 1). */
  scale?: number;
}

export interface ExhaustFlame {
  /** Итоговый радиус огненного шарика в мировых единицах. */
  radius: number;
  /** Множитель размера от ускорения/скорости (0.7..2.4). */
  sizeMul: number;
  /** Яркость 0.3..1.35 (влияет на цвет и прозрачность). */
  intensity: number;
  /** Цвет огня (0..1): от глубокого оранжевого к жёлто-белому. */
  color: [number, number, number];
  /** Коэффициент мерцания 0.66..1.12. */
  flicker: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Минимальный и максимальный радиус шарика относительно корабля. */
export const EXHAUST_BASE_RATIO = 0.04;
export const EXHAUST_SIZE_MUL_MIN = 0.7;
export const EXHAUST_SIZE_MUL_MAX = 2.4;

/** Мерцание сопла: сумма нескольких несинхронных синусов от кадра и семени. */
export function exhaustFlicker(frame: number, seed: number): number {
  const t = frame * 0.17 + seed * 1.37;
  const raw = 0.86
    + 0.10 * Math.sin(t * 2.3)
    + 0.07 * Math.sin(t * 5.1 + 1.3)
    + 0.05 * Math.sin(t * 9.7 + 0.4);
  return clamp(raw, 0.66, 1.12);
}

/** Состояние пламени сопла: размер, яркость и цвет огненного шарика. */
export function exhaustFlameState(input: ExhaustFlameInput): ExhaustFlame {
  const flicker = exhaustFlicker(input.frame, input.seed);
  const speedK = clamp(input.speed / 32, 0, 1);
  const accelK = clamp(input.acceleration / 2, 0, 1);
  const scale = clamp(input.scale ?? 1, 0.2, 4);
  // Яркость: базовая + вклад скорости + основной вклад ускорения, с мерцанием.
  const intensity = clamp((0.42 + 0.20 * speedK + 0.60 * accelK) * flicker, 0.3, 1.35);
  // Размер: растёт с ускорением сильнее, чем со скоростью; ограничен.
  const sizeMul = clamp((0.80 + 0.40 * speedK + 0.90 * accelK) * (0.9 + 0.1 * flicker), EXHAUST_SIZE_MUL_MIN, EXHAUST_SIZE_MUL_MAX);
  // Цвет: глубокий оранжевый → яркий жёлто-белый по мере роста яркости.
  const heat = clamp((intensity - 0.38) / 0.85, 0, 1);
  const color: [number, number, number] = [
    1.0,
    0.42 + 0.50 * heat,
    0.10 + 0.62 * heat * heat,
  ];
  const radius = Math.max(0.012, input.shipRadius * EXHAUST_BASE_RATIO * scale) * sizeMul;
  return { radius, sizeMul, intensity, color, flicker };
}

/** Центр шарика: чуть позади среза сопла вдоль направления выхлопа. */
export function exhaustFlameCenter(origin: Vec3, dir: Vec3, radius: number): Vec3 {
  const k = radius * 0.55;
  return { x: origin.x + dir.x * k, y: origin.y + dir.y * k, z: origin.z + dir.z * k };
}
