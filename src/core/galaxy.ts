// Галактика Elite 3: семена систем, имена, свойства, расстояния и топливо.
// Алгоритмы повторяют оригинал (GenerateSystemName, DeriveSystemProperties,
// FindNearestSystem, SquaredDistanceToTarget, DistanceMetricToFuel).

import galaxyData from '../data/galaxy.json';
import {
  GalaxyRng,
  advanceSystemSeed,
  advanceGalaxySeed,
  type Seed,
} from './rng';
import {
  distanceMetricToFuel,
  multiplyBytes,
  onesComplementDifference as ocd,
} from './math';

export const SYLLABLES: string[] = galaxyData.syllables;
export const INITIAL_GALAXY_SEED: Seed = galaxyData.galaxySeed;
export const INITIAL_SYSTEM_SEED: Seed = galaxyData.defaultSystemSeed;

export interface SystemSeedFields {
  nameBits: number;
  y: number;
  govBits: number;
  x: number;
  mixLow: number;
  syllable: number;
}

export function seedFields(seed: Seed): SystemSeedFields {
  return {
    nameBits: seed[0],
    y: seed[1],
    govBits: seed[2],
    x: seed[3],
    mixLow: seed[4],
    syllable: seed[5],
  };
}

export function makeSeed(f: Partial<SystemSeedFields> & Seed): Seed {
  return [f[0], f[1], f[2], f[3], f[4], f[5]];
}

export function seedCoords(seed: Seed): { x: number; y: number } {
  return { x: seed[3], y: seed[1] };
}

/** GenerateSystemName: 3 или 4 слога, затем 4 шага генератора. Возвращает имя и новое семя. */
export function generateSystemName(seed: Seed): { name: string; seed: Seed } {
  const rng = GalaxyRng.fromSeed(seed);
  const longName = (seed[0] & 0x40) !== 0; // SEED_LONG_BIT
  const letters: string[] = [];

  const appendSyllable = () => {
    const bytes = rng.bytes();
    const idx = bytes[5] & 0x1f; // Syllable = старший байт третьего слова
    if (idx !== 0) {
      const pair = SYLLABLES[idx];
      letters.push(pair[0]);
      if (pair[1] !== '?') letters.push(pair[1]);
    }
    rng.next();
  };

  appendSyllable();
  appendSyllable();
  appendSyllable();
  if (longName) appendSyllable();
  else rng.next();

  return { name: letters.join(''), seed: rng.bytes() };
}

export function systemName(seed: Seed): string {
  return generateSystemName(seed).name;
}

/** Отображаемое имя: первая заглавная, остальные строчные (как в Manual). */
export function prettySystemName(raw: string): string {
  if (!raw) return '';
  return raw[0].toUpperCase() + raw.slice(1).toLowerCase();
}

export interface SystemProperties {
  seed: Seed;
  name: string;
  economy: number;
  government: number;
  technology: number;
  population: number;
  productivity: number;
  x: number;
  y: number;
}

/** DeriveSystemProperties: экономика, правительство, технология, население, производительность. */
export function deriveSystemProperties(seed: Seed): SystemProperties {
  const f = seedFields(seed);
  let economy = f.y & 7;
  const government = (f.govBits >> 3) & 7;
  if (government < 2) economy |= 2;

  // Технология: (economy^7) + (x&3) + ceil(gov/2), побайтово с переносами как в оригинале
  let add = ((economy ^ 7) + (f.x & 3));
  const lowSum = add & 0xff;
  let carry = add > 0xff ? 1 : 0;
  void carry;
  // SRL A (gov): A=gov>>1, перенос = gov&1; затем ADC A,B
  const techFull = (government >> 1) + lowSum + (government & 1);
  const technology = techFull & 0xff;

  // Население: 4*tech + economy + government + 1 с переносами ADC
  let a4 = (technology << 1) & 0xff;
  let c = ((technology << 1) > 0xff) ? 1 : 0;
  c = ((a4 << 1) > 0xff) ? 1 : 0;
  a4 = (a4 << 1) & 0xff;
  let popFull = economy + a4 + c;
  let pc = popFull > 0xff ? 1 : 0;
  popFull = (popFull & 0xff) + government + pc;
  pc = popFull > 0xff ? 1 : 0;
  popFull = (popFull & 0xff) + 1 + pc;
  const population = popFull & 0xff;

  // Производительность
  let p1 = (economy ^ 7) + 3;
  const carry1 = p1 > 0xff ? 1 : 0;
  const d1 = p1 & 0xff;
  let p2 = government + 4 + carry1;
  const a2 = p2 & 0xff;
  let prod = multiplyBytes(d1, a2);
  const dLow = prod & 0xff;
  prod = multiplyBytes(dLow, population);
  prod = (prod * 8) & 0xffff;

  return {
    seed,
    name: systemName(seed),
    economy,
    government,
    technology,
    population,
    productivity: prod,
    x: f.x,
    y: f.y,
  };
}

/**
 * SquaredDistanceToTarget (метрика карты): dx^2 + floor(dy/2)^2.
 * dx = OnesComplementDifference(TargetX, X) — асимметричная разность.
 */
export function squaredDistance(
  x: number,
  y: number,
  targetX: number,
  targetY: number,
): { metric: number; overflow: boolean } {
  const dx = ocd(targetX, x);
  const dy = ocd(targetY, y) >> 1;
  const sum = dx * dx + dy * dy;
  return { metric: sum & 0xffff, overflow: sum > 0xffff };
}

export function fuelCostBetween(
  x: number,
  y: number,
  targetX: number,
  targetY: number,
): number {
  const { metric, overflow } = squaredDistance(x, y, targetX, targetY);
  return distanceMetricToFuel(overflow ? 0xffff : metric);
}

export interface NearestResult {
  seed: Seed;
  props: SystemProperties;
  /** Расстояние от текущей системы (в десятых светового года) */
  fuel: number;
  /** Квадратичная метрика до курсора */
  metric: number;
}

/**
 * FindNearestSystem: перебор 256 систем галактики, ближайшая к курсору (TargetX/TargetY).
 * Равная метрика заменяет кандидата (побеждает более поздняя запись).
 * Затем расстояние считается от текущей системы.
 */
export function findNearestSystem(
  galaxySeed: Seed,
  targetX: number,
  targetY: number,
  currentX: number,
  currentY: number,
): NearestResult {
  const rng = GalaxyRng.fromSeed(galaxySeed);
  let nearest = 0xffff;
  let saved: Seed | null = null;
  let exact = false;
  let iterations = 0;
  for (let i = 0; i < 256; i++) {
    const seed = rng.bytes();
    const x = seed[3];
    const y = seed[1];
    if (x === targetX && y === targetY) {
      nearest = 0;
      saved = seed;
      exact = true;
      break;
    }
    const { metric, overflow } = squaredDistance(x, y, targetX, targetY);
    if (!overflow && metric <= nearest) {
      nearest = metric;
      saved = seed;
    }
    advanceInPlace(rng);
    iterations++;
  }
  void iterations;
  void exact;
  if (!saved) {
    // все метрики переполнены — берём первую систему
    const first = GalaxyRng.fromSeed(galaxySeed).bytes();
    saved = first;
    nearest = 0xffff;
  }
  const fuel = fuelCostBetween(currentX, currentY, targetX, targetY);
  const props = deriveSystemProperties(saved);
  return { seed: saved, props, fuel, metric: nearest };
}

function advanceInPlace(rng: GalaxyRng): void {
  rng.next();
  rng.next();
  rng.next();
  rng.next();
}

export interface GalaxySystem extends SystemProperties {
  seed: Seed;
}

/** Все 256 систем галактики в порядке генерации. */
export function generateGalaxy(galaxySeed: Seed): GalaxySystem[] {
  const rng = GalaxyRng.fromSeed(galaxySeed);
  const systems: GalaxySystem[] = [];
  for (let i = 0; i < 256; i++) {
    const seed = rng.bytes();
    systems.push(deriveSystemProperties(seed));
    advanceInPlace(rng);
  }
  return systems;
}

export { advanceGalaxySeed, advanceSystemSeed };

/** Названия уровней экономики/правительства для интерфейса. */
export const ECONOMY_NAMES = [
  'Богатая', 'Средняя', 'Бедная', 'Средняя', 'Богатая', 'Средняя', 'Бедная', 'Средняя',
];
export const ECONOMY_TYPES = ['Промышленная', 'Земледельческая'];

export const GOVERNMENT_NAMES = [
  'Анархия', 'Феодализм', 'Многоправительственная', 'Диктатура',
  'Коммунизм', 'Конфедерация', 'Демократия', 'Корпоративное государство',
];

export function governmentName(g: number): string {
  return GOVERNMENT_NAMES[g & 7] ?? 'Неизвестно';
}

// Названия экономики по оригиналу (EconomyText + EconomyClass):
// 0 RICH INDUSTRIAL, 1 AVERAGE INDUSTRIAL, 2 POOR INDUSTRIAL, 3 MAINLY INDUSTRIAL,
// 4 MAINLY AGRICULTURAL, 5 RICH AGRICULTURAL, 6 AVERAGE AGRICULTURAL, 7 POOR AGRICULTURAL.
const ECONOMY_NAMES_RU = [
  'Богатая промышленная',
  'Средняя промышленная',
  'Бедная промышленная',
  'Преимущественно промышленная',
  'Преимущественно сельскохозяйственная',
  'Богатая сельскохозяйственная',
  'Средняя сельскохозяйственная',
  'Бедная сельскохозяйственная',
];

export function economyName(e: number): string {
  return ECONOMY_NAMES_RU[e & 7] ?? 'Неизвестно';
}

/** Богатство экономики по оригинальной градации: 0 — бедная, 1 — средняя, 2 — богатая. */
export function economyWealth(e: number): 0 | 1 | 2 {
  switch (e & 7) {
    case 0:
    case 5:
      return 2;
    case 1:
    case 3:
    case 4:
    case 6:
      return 1;
    default:
      return 0;
  }
}

/** Характеристики системы для карточки планеты. */
export function systemDescription(props: SystemProperties): string[] {
  const econ = economyName(props.economy);
  const gov = governmentName(props.government);
  const tech = props.technology + 1;
  const pop = (props.population * 0.1).toFixed(1);
  const prod = props.productivity;
  return [
    `Экономика: ${econ}`,
    `Правительство: ${gov}`,
    `Технический уровень: ${tech}`,
    `Население: ${pop} млрд`,
    `Производительность: ${prod}`,
  ];
}
