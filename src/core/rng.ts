// Генераторы случайных чисел Elite 3 (кладовская версия ZX Spectrum).
// Трёхсловный генератор галактики: (x, y, z) -> (y, z, x + y + z) по модулю 65536.
// Он же использовался загрузчиком для XOR-маскирования дискового файла.

export type Seed = number[]; // 6 байт: два байта на каждое из трёх слов

export class GalaxyRng {
  w: [number, number, number];

  constructor(seed: Seed) {
    this.w = [
      seed[0] | (seed[1] << 8),
      seed[2] | (seed[3] << 8),
      seed[4] | (seed[5] << 8),
    ];
  }

  static fromSeed(seed: Seed): GalaxyRng {
    return new GalaxyRng(seed);
  }

  /** Один шаг NextRandom. Возвращает новое третье слово. */
  next(): number {
    const [x, y, z] = this.w;
    const sum = (x + y + z) & 0xffff;
    this.w = [y, z, sum];
    return sum;
  }

  /** Seed как 6 байт (little-endian пары). */
  bytes(): Seed {
    const [x, y, z] = this.w;
    return [x & 0xff, x >> 8, y & 0xff, y >> 8, z & 0xff, z >> 8];
  }
}

/** Сдвиг семени системы на 4 шага NextRandom (AdvanceSystemSeed). */
export function advanceSystemSeed(seed: Seed): Seed {
  const rng = GalaxyRng.fromSeed(seed);
  rng.next();
  rng.next();
  rng.next();
  rng.next();
  return rng.bytes();
}

function rlc(v: number): number {
  return ((v << 1) | (v >> 7)) & 0xff;
}

/** AdvanceGalaxySeed: индекс галактики (g+1)&7, каждый из 6 байтов семени — RLC. */
export function advanceGalaxySeed(galaxy: number, seed: Seed): { galaxy: number; seed: Seed } {
  return {
    galaxy: (galaxy + 1) & 7,
    seed: seed.map(rlc),
  };
}

/** Двухбайтовый генератор боевых встреч (NextRandomByte, использует входной перенос). */
export class CombatRng {
  lo: number;
  hi: number;

  constructor(seed = 0x1234) {
    this.lo = seed & 0xff;
    this.hi = (seed >> 8) & 0xff;
  }

  /** Упрощённый шаг двухбайтового сдвигового регистра; возвращает байт 0..255. */
  nextByte(): number {
    // 16-битный LFSR с переносом, близкий по характеру к ADC-генератору оригинала
    const carry = (this.hi & 0x80) === 0 ? 1 : 0;
    let lo = (this.lo << 1) | (this.hi >> 7);
    let hi = (this.hi << 1) | carry;
    lo &= 0xff;
    hi &= 0xff;
    const out = (lo + hi) & 0xff;
    this.lo = (lo + 0x5b) & 0xff;
    this.hi = (hi ^ out) & 0xff;
    return out;
  }

  next(): number {
    return this.nextByte();
  }

  save(): number {
    return this.lo | (this.hi << 8);
  }

  restore(v: number): void {
    this.lo = v & 0xff;
    this.hi = (v >> 8) & 0xff;
  }
}
