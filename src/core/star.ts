// Спектральные классы звёзд систем: детерминированно из семени системы.
// От звезды зависят цвет, спектр, яркость и видимый размер светила.

export interface StarInfo {
  /** Спектральный класс: O, B, A, F, G, K, M или компактный остаток. */
  cls: string;
  /** Человекочитаемое название класса. */
  name: string;
  /** Основной цвет светила (0..1). */
  color: [number, number, number];
  /** Цвет ядра (почти белый с оттенком). */
  core: [number, number, number];
  /** Цвет внешнего свечения. */
  glow: [number, number, number];
  /** Относительная яркость 0.55..1.35. */
  bright: number;
  /** Множитель видимого радиуса 0.7..1.35. */
  radiusScale: number;
  /** Эффективная температура, К (справочно). */
  temperature: number;
}

interface StarClassDef {
  cls: string;
  name: string;
  color: [number, number, number];
  glow: [number, number, number];
  temperature: number;
  weight: number;
  brightBase: number;
}

const CLASSES: StarClassDef[] = [
  { cls: 'O', name: 'Голубой гигант', color: [0.62, 0.74, 1.0], glow: [0.35, 0.55, 1.0], temperature: 35000, weight: 0.03, brightBase: 1.25 },
  { cls: 'B', name: 'Бело-голубая', color: [0.78, 0.86, 1.0], glow: [0.45, 0.65, 1.0], temperature: 18000, weight: 0.08, brightBase: 1.15 },
  { cls: 'A', name: 'Белая', color: [0.95, 0.96, 1.0], glow: [0.7, 0.8, 1.0], temperature: 9000, weight: 0.16, brightBase: 1.05 },
  { cls: 'F', name: 'Жёлто-белая', color: [1.0, 0.97, 0.86], glow: [1.0, 0.9, 0.65], temperature: 6800, weight: 0.2, brightBase: 0.95 },
  { cls: 'G', name: 'Жёлтая (как Солнце)', color: [1.0, 0.88, 0.56], glow: [1.0, 0.72, 0.32], temperature: 5700, weight: 0.24, brightBase: 0.85 },
  { cls: 'K', name: 'Оранжевый карлик', color: [1.0, 0.68, 0.36], glow: [1.0, 0.48, 0.18], temperature: 4200, weight: 0.2, brightBase: 0.72 },
  { cls: 'M', name: 'Красный карлик', color: [1.0, 0.46, 0.32], glow: [0.9, 0.26, 0.14], temperature: 3000, weight: 0.09, brightBase: 0.55 },
];

function hash32(n: number): number {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x = (x ^ (x >>> 16)) >>> 0;
  return x;
}

function hashSeed(seed: number[], salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ (seed[i] & 0xff), 16777619);
  }
  return hash32(h);
}

/** ГПСЧ mulberry32 из числа. */
function mulberry32(a: number): () => number {
  let t = a >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function mix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Звезда системы по её семени: класс, цвет, яркость и размер. */
export function starFromSeed(seed: number[]): StarInfo {
  const s = hashSeed(seed, 0x57a2);
  const rnd = mulberry32(s);

  // Выбор спектрального класса по весам
  const totalWeight = CLASSES.reduce((acc, c) => acc + c.weight, 0);
  let pick = rnd() * totalWeight;
  let def = CLASSES[CLASSES.length - 1];
  for (const c of CLASSES) {
    pick -= c.weight;
    if (pick <= 0) { def = c; break; }
  }

  // Вариация внутри класса: сдвиг температуры и небольшой оттенок
  const tVar = rnd();
  const adjacentIndex = CLASSES.indexOf(def);
  let color = def.color;
  let glow = def.glow;
  let temperature = def.temperature;
  let cls = def.cls;
  let name = def.name;
  if (tVar < 0.18 && adjacentIndex < CLASSES.length - 1) {
    // немного холоднее -> сдвиг к следующему классу
    color = mix(def.color, CLASSES[adjacentIndex + 1].color, 0.35);
    glow = mix(def.glow, CLASSES[adjacentIndex + 1].glow, 0.35);
    temperature = Math.round(def.temperature * 0.82);
    cls = `${def.cls}${adjacentIndex + 1 > 6 ? '' : '+'}${adjacentIndex < CLASSES.length - 1 ? CLASSES[adjacentIndex + 1].cls : ''}`;
    name = `${def.name} (тёплая)`;
  } else if (tVar > 0.82 && adjacentIndex > 0) {
    // горячее -> сдвиг к предыдущему классу
    color = mix(def.color, CLASSES[adjacentIndex - 1].color, 0.35);
    glow = mix(def.glow, CLASSES[adjacentIndex - 1].glow, 0.35);
    temperature = Math.round(def.temperature * 1.22);
    cls = `${def.cls}${CLASSES[adjacentIndex - 1].cls}`;
    name = `${def.name} (горячая)`;
  }

  // Небольшая персональная вариация насыщенности/оттенка
  const tint = (rnd() - 0.5) * 0.1;
  const sat = 1 + (rnd() - 0.5) * 0.16;
  const gray = 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2];
  color = [
    clamp01((gray + (color[0] - gray) * sat) + tint),
    clamp01(gray + (color[1] - gray) * sat),
    clamp01((gray + (color[2] - gray) * sat) - tint),
  ];
  glow = [clamp01(glow[0] * 0.9 + 0.1), clamp01(glow[1] * 0.9 + 0.1), clamp01(glow[2] * 0.9 + 0.1)];

  const bright = def.brightBase * (0.8 + rnd() * 0.35);
  const radiusScale = (0.72 + rnd() * 0.6) * (def.cls === 'O' || def.cls === 'M' ? 1.08 : 1);
  const core = mix(color, [1, 1, 1], 0.72);

  return {
    cls,
    name,
    color,
    core,
    glow,
    bright,
    radiusScale,
    temperature,
  };
}
