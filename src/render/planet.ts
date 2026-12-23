// Процедурные планеты: биом, палитра, материки, вода, полярные шапки и облака
// генерируются детерминированно из семени системы (трехмерный fBm-шум).
// Чистая часть (makePlanetMap) не зависит от DOM и тестируется в Node;
// обёртка getPlanetSprite кэширует канвас для рендера.

export interface PlanetBiome {
  name: string;
  kind: 'terrestrial' | 'gas';
  seaMin: number;
  seaMax: number;
  deep: [number, number, number];
  shallow: [number, number, number];
  landLow: [number, number, number];
  landHigh: [number, number, number];
  peak: [number, number, number];
  ice: [number, number, number] | null;
  iceLine: number;
  atmo: [number, number, number];
  clouds: number;
  bandFreq?: number;
  bandColors?: [number, number, number][];
  stormColor?: [number, number, number];
}

export const BIOMES: PlanetBiome[] = [
  {
    name: 'Землеподобная', kind: 'terrestrial', seaMin: 0.45, seaMax: 0.55,
    deep: [16, 48, 110], shallow: [36, 110, 180],
    landLow: [54, 112, 56], landHigh: [104, 132, 66], peak: [150, 138, 104],
    ice: [238, 246, 255], iceLine: 0.78,
    atmo: [120, 170, 255], clouds: 0.55,
  },
  {
    name: 'Океаническая', kind: 'terrestrial', seaMin: 0.6, seaMax: 0.68,
    deep: [8, 36, 86], shallow: [30, 104, 164],
    landLow: [188, 166, 102], landHigh: [140, 132, 86], peak: [220, 214, 186],
    ice: [236, 248, 255], iceLine: 0.84,
    atmo: [90, 160, 255], clouds: 0.65,
  },
  {
    name: 'Пустынная', kind: 'terrestrial', seaMin: 0.42, seaMax: 0.5,
    deep: [26, 68, 86], shallow: [64, 124, 132],
    landLow: [176, 108, 56], landHigh: [208, 150, 82], peak: [238, 206, 150],
    ice: [246, 236, 220], iceLine: 0.9,
    atmo: [255, 186, 110], clouds: 0.15,
  },
  {
    name: 'Ледяная', kind: 'terrestrial', seaMin: 0.45, seaMax: 0.55,
    deep: [18, 52, 86], shallow: [80, 140, 176],
    landLow: [186, 214, 232], landHigh: [226, 240, 250], peak: [255, 255, 255],
    ice: [246, 252, 255], iceLine: 0.52,
    atmo: [170, 220, 255], clouds: 0.4,
  },
  {
    name: 'Вулканическая', kind: 'terrestrial', seaMin: 0.46, seaMax: 0.54,
    deep: [60, 16, 12], shallow: [150, 46, 20],
    landLow: [54, 32, 28], landHigh: [104, 46, 32], peak: [232, 116, 44],
    ice: null, iceLine: 1.1,
    atmo: [255, 110, 70], clouds: 0.25,
  },
  {
    name: 'Токсичная', kind: 'terrestrial', seaMin: 0.45, seaMax: 0.56,
    deep: [22, 60, 40], shallow: [60, 128, 64],
    landLow: [84, 132, 48], landHigh: [148, 176, 66], peak: [206, 224, 112],
    ice: [220, 240, 190], iceLine: 0.9,
    atmo: [150, 230, 120], clouds: 0.45,
  },
  {
    name: 'Джунгли', kind: 'terrestrial', seaMin: 0.44, seaMax: 0.54,
    deep: [12, 62, 74], shallow: [30, 116, 110],
    landLow: [32, 92, 40], landHigh: [72, 130, 52], peak: [156, 150, 92],
    ice: [230, 246, 236], iceLine: 0.88,
    atmo: [120, 220, 160], clouds: 0.6,
  },
  {
    name: 'Скалистая', kind: 'terrestrial', seaMin: 0.38, seaMax: 0.48,
    deep: [24, 40, 58], shallow: [58, 86, 108],
    landLow: [98, 92, 86], landHigh: [144, 134, 122], peak: [198, 190, 178],
    ice: [236, 240, 244], iceLine: 0.84,
    atmo: [180, 186, 200], clouds: 0.1,
  },
  {
    name: 'Аметистовая', kind: 'terrestrial', seaMin: 0.45, seaMax: 0.55,
    deep: [34, 24, 86], shallow: [86, 66, 160],
    landLow: [98, 66, 140], landHigh: [146, 106, 190], peak: [214, 190, 246],
    ice: [240, 230, 255], iceLine: 0.86,
    atmo: [176, 140, 255], clouds: 0.5,
  },
  {
    name: 'Ржавая', kind: 'terrestrial', seaMin: 0.44, seaMax: 0.54,
    deep: [70, 34, 22], shallow: [150, 80, 46],
    landLow: [132, 66, 38], landHigh: [184, 104, 56], peak: [230, 162, 110],
    ice: [244, 224, 206], iceLine: 0.9,
    atmo: [255, 150, 100], clouds: 0.2,
  },
  {
    name: 'Газовый гигант', kind: 'gas', seaMin: 0, seaMax: 0,
    deep: [0, 0, 0], shallow: [0, 0, 0], landLow: [0, 0, 0], landHigh: [0, 0, 0], peak: [0, 0, 0],
    ice: null, iceLine: 1.1, atmo: [240, 200, 150], clouds: 0,
    bandFreq: 9, bandColors: [[214, 178, 128], [236, 212, 168], [176, 124, 84], [246, 232, 200]],
    stormColor: [214, 96, 62],
  },
  {
    name: 'Голубой гигант', kind: 'gas', seaMin: 0, seaMax: 0,
    deep: [0, 0, 0], shallow: [0, 0, 0], landLow: [0, 0, 0], landHigh: [0, 0, 0], peak: [0, 0, 0],
    ice: null, iceLine: 1.1, atmo: [130, 190, 255], clouds: 0,
    bandFreq: 11, bandColors: [[74, 130, 196], [120, 174, 226], [50, 92, 156], [170, 210, 246]],
    stormColor: [236, 240, 255],
  },
  {
    name: 'Бирюзовый гигант', kind: 'gas', seaMin: 0, seaMax: 0,
    deep: [0, 0, 0], shallow: [0, 0, 0], landLow: [0, 0, 0], landHigh: [0, 0, 0], peak: [0, 0, 0],
    ice: null, iceLine: 1.1, atmo: [120, 230, 220], clouds: 0,
    bandFreq: 8, bandColors: [[44, 132, 136], [86, 184, 178], [26, 96, 108], [150, 222, 214]],
    stormColor: [230, 250, 230],
  },
  {
    name: 'Фиолетовый гигант', kind: 'gas', seaMin: 0, seaMax: 0,
    deep: [0, 0, 0], shallow: [0, 0, 0], landLow: [0, 0, 0], landHigh: [0, 0, 0], peak: [0, 0, 0],
    ice: null, iceLine: 1.1, atmo: [190, 140, 255], clouds: 0,
    bandFreq: 10, bandColors: [[88, 62, 132], [132, 98, 180], [64, 44, 104], [180, 150, 222]],
    stormColor: [244, 190, 130],
  },
];

/** Описания биомов для карточек планет (окно списка планет системы). */
const PLANET_BIOME_DESCRIPTIONS: Record<string, string> = {
  'Землеподобная': 'Умеренный мир с океанами, материками и плотной атмосферой; возможна жизнь.',
  'Океаническая': 'Почти вся поверхность покрыта океаном, редкие острова и архипелаги.',
  'Пустынная': 'Сухой жаркий мир с каньонами, дюнами и тонкой атмосферой.',
  'Ледяная': 'Холодный мир, скованный льдом; полярные шапки и ледники.',
  'Вулканическая': 'Раскалённая кора, вулканы и потоки лавы под плотным пеплом.',
  'Токсичная': 'Ядовитая атмосфера и кислотные моря; для человека без защиты смертельна.',
  'Джунгли': 'Тёплый влажный мир, покрытый густыми лесами и болотами.',
  'Скалистая': 'Голый каменистый мир с кратерами и горными хребтами.',
  'Аметистовая': 'Кристаллический мир с фиолетовыми скалами и аномальной атмосферой.',
  'Ржавая': 'Пыльный мир из оксидов железа с ржавыми пустынями и бурями.',
  'Газовый гигант': 'Огромный газовый гигант с полосами облаков и штормами; твёрдой поверхности нет.',
  'Голубой гигант': 'Газовый гигант с холодными голубыми полосами метана.',
  'Бирюзовый гигант': 'Газовый гигант с бирюзовой дымкой и мощными вихрями.',
  'Фиолетовый гигант': 'Газовый гигант с фиолетовыми облаками и высокими штормами.',
};

/** Текстовое описание биома планеты. */
export function planetBiomeDescription(biome: string): string {
  return PLANET_BIOME_DESCRIPTIONS[biome] ?? 'Планета с собственным климатом и рельефом.';
}

/** Краткая сводка планеты для окон выбора (биом, описание, вода/суша, цвет атмосферы). */
export interface PlanetAppearance {
  biome: string;
  kind: 'terrestrial' | 'gas';
  description: string;
  waterFraction: number;
  landFraction: number;
  atmo: [number, number, number];
}

const appearanceCache = new Map<string, PlanetAppearance>();

/** Детерминированная сводка планеты по её семени и зоне (та же генерация, что у спрайта). */
export function getPlanetAppearance(seed: number[], zone?: PlanetBiomeZone): PlanetAppearance {
  const key = `${seed.join(',')}:${zone ?? ''}`;
  const cached = appearanceCache.get(key);
  if (cached) return cached;
  const map = makePlanetMap(seed, 32, zone);
  const biome = BIOMES.find((b) => b.name === map.biome);
  const appearance: PlanetAppearance = {
    biome: map.biome,
    kind: biome?.kind ?? 'terrestrial',
    description: planetBiomeDescription(map.biome),
    waterFraction: map.waterFraction,
    landFraction: map.landFraction,
    atmo: map.atmo,
  };
  appearanceCache.set(key, appearance);
  return appearance;
}

export interface PlanetMapData {
  size: number;
  /** RGBA-пиксели квадратной текстуры (диск планеты, за диском alpha = 0). */
  rgba: Uint8ClampedArray;
  biome: string;
  atmo: [number, number, number];
  waterFraction: number;
  landFraction: number;
}

/** Климатическая зона планеты по удалению от солнца. */
export type PlanetBiomeZone = 'inner' | 'middle' | 'outer';

interface BiomeZoneDef {
  gasChance: number;
  terrestrial: string[];
  gas: string[];
}

const ALL_GAS_NAMES = ['Газовый гигант', 'Голубой гигант', 'Бирюзовый гигант', 'Фиолетовый гигант'];

/** Биомы по зоне: внутренние — жаркие и скалистые, средние — землеподобные,
 *  внешние — холодные и газовые гиганты. */
const BIOME_ZONES: Record<PlanetBiomeZone, BiomeZoneDef> = {
  inner: {
    gasChance: 0.05,
    terrestrial: ['Вулканическая', 'Пустынная', 'Ржавая', 'Скалистая', 'Токсичная'],
    gas: ALL_GAS_NAMES,
  },
  middle: {
    gasChance: 0.18,
    terrestrial: [
      'Землеподобная', 'Океаническая', 'Джунгли', 'Пустынная',
      'Скалистая', 'Токсичная', 'Аметистовая', 'Ржавая',
    ],
    gas: ALL_GAS_NAMES,
  },
  outer: {
    gasChance: 0.65,
    terrestrial: ['Ледяная', 'Скалистая', 'Аметистовая'],
    gas: ALL_GAS_NAMES,
  },
};

function hash32(n: number): number {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x = (x ^ (x >>> 16)) >>> 0;
  return x;
}

function seedNumber(seed: number[]): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ (seed[i] & 0xff), 16777619);
  }
  return hash32(h);
}

/** Детерминированный ГПСЧ (mulberry32). */
function mulberry32(a: number): () => number {
  let t = a >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(xi: number, yi: number, zi: number, seed: number): number {
  let h = seed ^ Math.imul(xi, 374761393) ^ Math.imul(yi, 668265263) ^ Math.imul(zi, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Трёхмерный value-noise 0..1. */
function noise3(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const fz = smooth(z - z0);
  const c000 = hash3(x0, y0, z0, seed);
  const c100 = hash3(x0 + 1, y0, z0, seed);
  const c010 = hash3(x0, y0 + 1, z0, seed);
  const c110 = hash3(x0 + 1, y0 + 1, z0, seed);
  const c001 = hash3(x0, y0, z0 + 1, seed);
  const c101 = hash3(x0 + 1, y0, z0 + 1, seed);
  const c011 = hash3(x0, y0 + 1, z0 + 1, seed);
  const c111 = hash3(x0 + 1, y0 + 1, z0 + 1, seed);
  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;
  const y0v = x00 + (x10 - x00) * fy;
  const y1v = x01 + (x11 - x01) * fy;
  return y0v + (y1v - y0v) * fz;
}

/** Фрактальный шум 0..1 (4 октавы). */
function fbm3(x: number, y: number, z: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    value += amp * noise3(x * freq, y * freq, z * freq, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return value / norm;
}

function mix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

/** Выбор биома планеты: два обращения к ГПСЧ (газ/суша и сам биом из пула зоны). */
function selectPlanetBiome(rnd: () => number, zone?: PlanetBiomeZone): { biome: PlanetBiome; isGas: boolean } {
  // Выбор биома: без зоны — большая часть землеподобные, остальные газовые гиганты;
  // с зоной — пул биомов зависит от удаления от солнца.
  const terrestrial = BIOMES.filter((b) => b.kind === 'terrestrial');
  const gas = BIOMES.filter((b) => b.kind === 'gas');
  const zoned = zone ? BIOME_ZONES[zone] : null;
  const isGas = rnd() < (zoned ? zoned.gasChance : 0.2);
  let pool: PlanetBiome[];
  if (zoned) {
    const names = isGas ? zoned.gas : zoned.terrestrial;
    pool = BIOMES.filter((b) => names.includes(b.name) && (isGas ? b.kind === 'gas' : b.kind === 'terrestrial'));
  } else {
    pool = isGas ? gas : terrestrial;
  }
  const biome = pool[Math.floor(rnd() * pool.length)];
  return { biome, isGas };
}

/**
 * Генерация текстуры планеты из семени системы.
 * Для разных семян получаются разные биомы, палитры и распределение материков/воды.
 */
export function makePlanetMap(seed: number[], size = 256, zone?: PlanetBiomeZone): PlanetMapData {
  const s = seedNumber(seed);
  const rnd = mulberry32(s);
  const { biome, isGas } = selectPlanetBiome(rnd, zone);

  const seaLevel = isGas ? 0 : biome.seaMin + rnd() * (biome.seaMax - biome.seaMin);
  const noiseSeed = Math.floor(rnd() * 0xffffffff);
  const cloudSeed = Math.floor(rnd() * 0xffffffff);
  const offX = rnd() * 100;
  const offY = rnd() * 100;
  const offZ = rnd() * 100;
  const scale = 1.6 + rnd() * 0.9; // масштаб материков
  const bandFreq = biome.bandFreq ?? 9;
  const bandPhase = rnd() * Math.PI * 2;
  const stormLat = (rnd() - 0.5) * 1.1;
  const stormLon = rnd() * Math.PI * 2;
  const stormR = 0.18 + rnd() * 0.12;
  const cloudAmt = biome.clouds;
  const iceLine = biome.iceLine - rnd() * 0.06;

  const rgba = new Uint8ClampedArray(size * size * 4);
  let waterCount = 0;
  let landCount = 0;

  for (let py = 0; py < size; py++) {
    const ny = ((py + 0.5) / size) * 2 - 1;
    for (let px = 0; px < size; px++) {
      const nx = ((px + 0.5) / size) * 2 - 1;
      const r2 = nx * nx + ny * ny;
      const idx = (py * size + px) * 4;
      if (r2 > 1) {
        rgba[idx + 3] = 0;
        continue;
      }
      const nz = Math.sqrt(1 - r2);
      const wx = nx * scale + offX;
      const wy = ny * scale + offY;
      const wz = nz * scale + offZ;

      let col: [number, number, number];
      let isWater = false;

      if (biome.kind === 'gas') {
        // Газовый гигант: полосы по широте с турбулентностью и вихрем.
        const turb = (fbm3(wx * 0.8, wy * 0.8, wz * 0.8, noiseSeed, 3) - 0.5) * 1.4;
        const band = Math.sin(ny * bandFreq + bandPhase + turb * 2.2) * 0.5 + 0.5;
        const bands = biome.bandColors!;
        const t = band * (bands.length - 1);
        const i0 = Math.floor(t);
        const i1 = Math.min(bands.length - 1, i0 + 1);
        const frac = t - i0;
        col = mix(bands[i0], bands[i1], frac);
        // светлая зона у экватора и затемнение полюсов
        const latShade = 1 - Math.min(0.35, Math.abs(ny) * 0.35);
        col = [col[0] * latShade, col[1] * latShade, col[2] * latShade];
        // большой вихрь-шторм
        if (biome.stormColor) {
          const lon = Math.atan2(nx, nz);
          const dLat = ny - stormLat;
          let dLon = lon - stormLon;
          while (dLon > Math.PI) dLon -= Math.PI * 2;
          while (dLon < -Math.PI) dLon += Math.PI * 2;
          const sd = Math.sqrt(dLat * dLat + dLon * dLon * 0.6) / stormR;
          if (sd < 1.2) {
            const swirl = fbm3(wx * 2.5, wy * 2.5, wz * 2.5, noiseSeed + 7, 2);
            const k = Math.max(0, 1 - sd / 1.2) * (0.55 + swirl * 0.45);
            col = mix(col, biome.stormColor, k);
          }
        }
      } else {
        const h = fbm3(wx, wy, wz, noiseSeed, 5);
        // Континенты: растягиваем шум к краям диапазона, чтобы и океаны, и массивы
        // суши были выраженными, и добавляем небольшой широтный градиент.
        const stretched = Math.max(0, Math.min(1, (h - 0.47) * 1.35 + 0.5));
        const latBias = Math.cos(ny * 1.4) * 0.035;
        const height = stretched + latBias;
        if (height < seaLevel) {
          isWater = true;
          const depth = Math.max(0, Math.min(1, (seaLevel - height) / 0.28));
          col = mix(biome.shallow, biome.deep, depth);
        } else {
          const t = Math.max(0, Math.min(1, (height - seaLevel) / (1 - seaLevel + 0.0001)));
          if (t < 0.45) col = mix(biome.landLow, biome.landHigh, t / 0.45);
          else col = mix(biome.landHigh, biome.peak, (t - 0.45) / 0.55);
          // береговая линия чуть светлее
          if (t < 0.06) col = mix(col, [220, 210, 170], 0.12);
        }
        // Полярные ледяные шапки
        if (biome.ice) {
          const iceNoise = (fbm3(wx * 1.3, wy * 1.3, wz * 1.3, noiseSeed + 51, 3) - 0.5) * 0.12;
          const polar = Math.abs(ny) + iceNoise;
          if (polar > iceLine) {
            const t = Math.min(1, (polar - iceLine) / 0.1);
            col = mix(col, biome.ice, t * 0.9);
            isWater = false;
          }
        }
      }

      // Облака поверх планеты (не для газовых гигантов)
      if (cloudAmt > 0) {
        const cx = wx * 1.9 + 13.7;
        const cy = wy * 1.9 + 4.1;
        const cz = wz * 1.9 - 8.3;
        const c = fbm3(cx, cy, cz, cloudSeed, 4);
        const threshold = 0.72 - cloudAmt * 0.28;
        if (c > threshold) {
          const k = Math.min(0.85, ((c - threshold) / (1 - threshold)) * 1.5) * (0.55 + cloudAmt * 0.45);
          col = mix(col, [245, 250, 255], k);
        }
      }

      if (isWater) waterCount++;
      else landCount++;
      rgba[idx] = Math.max(0, Math.min(255, Math.round(col[0])));
      rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(col[1])));
      rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(col[2])));
      rgba[idx + 3] = 255;
    }
  }

  const total = Math.max(1, waterCount + landCount);
  return {
    size,
    rgba,
    biome: biome.name,
    atmo: biome.atmo,
    waterFraction: waterCount / total,
    landFraction: landCount / total,
  };
}

// ---------------------------------------------------------------- кэш спрайтов
export interface PlanetSprite {
  canvas: HTMLCanvasElement;
  atmo: [number, number, number];
  biome: string;
}

const spriteCache = new Map<string, PlanetSprite>();

/** Получить (и закэшировать) канвас-текстуру планеты для семени. */
export function getPlanetSprite(seed: number[], size = 256, zone?: PlanetBiomeZone): PlanetSprite {
  const key = `${seed.join(',')}:${size}:${zone ?? ''}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;
  const map = makePlanetMap(seed, size, zone);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = new ImageData(new Uint8ClampedArray(map.rgba), size, size);
  ctx.putImageData(img, 0, 0);
  const sprite: PlanetSprite = { canvas, atmo: map.atmo, biome: map.biome };
  spriteCache.set(key, sprite);
  return sprite;
}
