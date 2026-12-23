// Станционные задания (доска заданий на станции):
// 1) перевозка особого груза на другую планету (в другую систему);
// 2) поиск и уничтожение особого астероида в указанной системе с доставкой осколков.
// Генерация детерминирована по семени системы и номеру галактики.

import { fuelCostBetween, prettySystemName } from './galaxy';
import type { Vec3 } from './models';

export type JobKind = 'cargo' | 'asteroid';

export interface StationJobOffer {
  /** Устойчивый идентификатор задания (галактика + система + индекс + тип). */
  id: string;
  kind: JobKind;
  title: string;
  description: string;
  /** Награда в десятых кредита. */
  reward: number;
  /** Станция, выдавшая задание (для возврата осколков). */
  originName: string;
  // --- перевозка особого груза
  cargoName?: string;
  cargoTons?: number;
  destSeed?: number[];
  destName?: string;
  // --- особый астероид
  targetSeed?: number[];
  targetName?: string;
  fragmentsRequired?: number;
}

export interface ActiveJob extends StationJobOffer {
  /** Система станции, выдавшей задание (семя). */
  originSeed: number[];
  /** Сколько осколков особого астероида уже подобрано. */
  fragmentsCollected: number;
  /** Особый астероид был уничтожен (осколки могли остаться в системе). */
  asteroidDestroyed: boolean;
}

export interface JobSystem {
  seed: number[];
  name: string;
  x: number;
  y: number;
}

export interface GenerateJobsInput {
  systemSeed: number[];
  galaxyIndex: number;
  currentName: string;
  /** Допустимые системы для целей заданий (без текущей и без зоны таргонов). */
  systems: JobSystem[];
}

const CARGO_NAMES = [
  'Медицинские вакцины',
  'Дипломатическая почта',
  'Научные образцы',
  'Реликвия древних',
  'Прототип реактора',
  'Особые документы',
  'Культурные ценности',
];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  }
  return h >>> 0;
}

function seedHash(seed: number[], galaxyIndex: number, salt: number): number {
  let h = (2166136261 ^ Math.imul((salt + 1) >>> 0, 2654435761)) >>> 0;
  for (const b of seed) {
    h ^= b & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= galaxyIndex & 0xff;
  h = Math.imul(h, 16777619) >>> 0;
  return h >>> 0;
}

class JobRng {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) || 0x9e3779b9;
  }

  next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 4294967296;
  }

  int(n: number): number {
    if (n <= 1) return 0;
    return Math.floor(this.next() * n);
  }

  pick<T>(arr: T[]): T {
    return arr[this.int(arr.length)];
  }
}

/**
 * Детерминированный список заданий, доступных на станции.
 * Всегда содержит и перевозку груза, и охоту на астероид.
 */
export function generateStationJobs(input: GenerateJobsInput): StationJobOffer[] {
  const { systemSeed, galaxyIndex, currentName, systems } = input;
  const curX = systemSeed[3];
  const curY = systemSeed[1];
  const candidates = systems
    .filter((s) => !(s.x === curX && s.y === curY))
    .map((s) => ({ ...s, cost: fuelCostBetween(curX, curY, s.x, s.y) }))
    .filter((s) => s.cost > 0)
    .sort((a, b) => a.cost - b.cost || a.x - b.x || a.y - b.y || a.name.localeCompare(b.name));
  if (candidates.length === 0) return [];
  const near = candidates.filter((s) => s.cost <= 120);
  const pool = near.length >= 4 ? near : candidates;
  const poolLimit = Math.min(pool.length, 32);
  const base = seedHash(systemSeed, galaxyIndex, 0x4a4f4253); // "JOBS"
  const extraKind: JobKind = (base & 1) === 0 ? 'cargo' : 'asteroid';
  const kinds: JobKind[] = ['cargo', 'asteroid', extraKind];
  const offers: StationJobOffer[] = [];

  for (let idx = 0; idx < kinds.length; idx++) {
    const rng = new JobRng(seedHash(systemSeed, galaxyIndex, 0x100 + idx));
    const kind = kinds[idx];
    const target = pool[rng.int(poolLimit)];
    const targetName = prettySystemName(target.name);
    const targetSeed = [...target.seed];
    const id = `${galaxyIndex}:${curX},${curY}:${idx}:${kind}`;

    if (kind === 'cargo') {
      const cargoName = rng.pick(CARGO_NAMES);
      const tons = 2 + rng.int(4); // 2..5 т
      const reward = Math.round((1800 + target.cost * 25 + tons * 100) / 10) * 10;
      offers.push({
        id,
        kind,
        title: 'ПЕРЕВОЗКА ОСОБОГО ГРУЗА',
        description:
          `Доставить особый груз «${cargoName}» (${tons} т) на станцию в системе ${targetName}. ` +
          `Груз занимает ${tons} т трюма до доставки.`,
        reward,
        originName: currentName,
        cargoName,
        cargoTons: tons,
        destSeed: targetSeed,
        destName: targetName,
      });
    } else {
      const fragmentsRequired = 3 + rng.int(3); // 3..5 осколков
      const reward = Math.round((4200 + target.cost * 30 + fragmentsRequired * 500) / 10) * 10;
      offers.push({
        id,
        kind,
        title: 'ОСОБЫЙ АСТЕРОИД',
        description:
          `Найти в системе ${targetName} особый астероид, уничтожить его, собрать ` +
          `${fragmentsRequired} осколков и доставить их на станцию «${currentName}». ` +
          'При входе в систему направление на астероид укажет маркер на HUD.',
        reward,
        originName: currentName,
        targetSeed,
        targetName,
        fragmentsRequired,
      });
    }
  }
  return offers;
}

/** Детерминированная позиция особого астероида в целевой системе. */
export function jobAsteroidPosition(job: Pick<ActiveJob, 'id' | 'targetSeed'>): Vec3 {
  const seed = hashString(`${job.id}:${(job.targetSeed ?? []).join(',')}`);
  const rng = new JobRng(seed);
  const angle = rng.next() * Math.PI * 2;
  const dist = 28 + rng.next() * 16; // 28..44 единицы от точки прибытия
  const y = (rng.next() - 0.5) * 10;
  return { x: Math.cos(angle) * dist, y, z: Math.sin(angle) * dist };
}

export function cloneActiveJob(job: ActiveJob | null | undefined): ActiveJob | null {
  if (!job) return null;
  return {
    ...job,
    originSeed: [...job.originSeed],
    destSeed: job.destSeed ? [...job.destSeed] : undefined,
    targetSeed: job.targetSeed ? [...job.targetSeed] : undefined,
    fragmentsCollected: job.fragmentsCollected ?? 0,
    asteroidDestroyed: !!job.asteroidDestroyed,
  };
}

/** Контракт шахты на перевозку добытого ресурса на станцию другой системы. */
export interface MineDeliveryOffer {
  id: string;
  /** Название шахты (например, «Шахта «Гигея»»). */
  mineName: string;
  asteroidName: string;
  resource: string;
  tons: number;
  /** Награда в десятых кредита. */
  reward: number;
  destSeed: number[];
  destName: string;
}

export interface GenerateMineDeliveryInput {
  systemSeed: number[];
  galaxyIndex: number;
  asteroidIndex: number;
  mineName: string;
  asteroidName: string;
  resource: string;
  /** Допустимые системы для доставки (без зоны таргонов). */
  systems: JobSystem[];
}

/**
 * Детерминированный контракт шахты: перевезти часть добытого ресурса на
 * станцию другой системы за вознаграждение. Одинаков для одной и той же шахты.
 */
export function generateMineDeliveryOffer(input: GenerateMineDeliveryInput): MineDeliveryOffer | null {
  const { systemSeed, galaxyIndex, asteroidIndex, mineName, asteroidName, resource, systems } = input;
  const curX = systemSeed[3];
  const curY = systemSeed[1];
  const candidates = systems
    .filter((s) => !(s.x === curX && s.y === curY))
    .map((s) => ({ ...s, cost: fuelCostBetween(curX, curY, s.x, s.y) }))
    .filter((s) => s.cost > 0)
    .sort((a, b) => a.cost - b.cost || a.x - b.x || a.y - b.y || a.name.localeCompare(b.name));
  if (candidates.length === 0) return null;
  const near = candidates.filter((s) => s.cost <= 120);
  const pool = near.length >= 3 ? near : candidates;
  const poolLimit = Math.min(pool.length, 32);
  const salt = 0x4d494e45 + asteroidIndex * 97 + hashString(resource);
  const rng = new JobRng(seedHash(systemSeed, galaxyIndex, salt));
  const target = pool[rng.int(poolLimit)];
  const tons = 2 + rng.int(4); // 2..5 т
  const reward = Math.round((tons * 280 + target.cost * 35 + 500) / 10) * 10;
  return {
    id: `${galaxyIndex}:${curX},${curY}:mine:${asteroidIndex}:${resource}`,
    mineName,
    asteroidName,
    resource,
    tons,
    reward,
    destSeed: [...target.seed],
    destName: prettySystemName(target.name),
  };
}

export function cloneMineDelivery(offer: MineDeliveryOffer | null | undefined): MineDeliveryOffer | null {
  if (!offer) return null;
  return { ...offer, destSeed: [...offer.destSeed] };
}
