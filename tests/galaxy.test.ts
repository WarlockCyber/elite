import { describe, expect, it } from 'vitest';
import {
  INITIAL_GALAXY_SEED,
  INITIAL_SYSTEM_SEED,
  deriveSystemProperties,
  findNearestSystem,
  generateGalaxy,
  generateSystemName,
  seedCoords,
  squaredDistance,
  systemName,
} from '../src/core/galaxy';
import { advanceGalaxySeed, advanceSystemSeed } from '../src/core/rng';
import commanderData from '../src/data/commander.json';

describe('галактика', () => {
  it('имя стартовой системы и её свойства', () => {
    const name = systemName(INITIAL_SYSTEM_SEED as number[]);
    expect(name).toBe('SOISONZA');
    const props = deriveSystemProperties(INITIAL_SYSTEM_SEED as number[]);
    expect(props.economy).toBe(2);
    expect(props.government).toBe(4);
    expect(props.technology).toBe(10);
    expect(props.population).toBe(47);
    expect(props.productivity).toBe(24064);
    expect(props.x).toBe(0x3b);
    expect(props.y).toBe(0x3a);
  });

  it('имя продвигает семя ровно на 4 шага (и для 3, и для 4 слогов)', () => {
    for (const seed of [INITIAL_SYSTEM_SEED, [0x4a, 0x5a, 0x48, 0x02, 0x53, 0xb7]]) {
      const r = generateSystemName(seed as number[]);
      expect(r.seed).toEqual(advanceSystemSeed(seed as number[]));
    }
  });

  it('все 256 систем генерируются детерминированно, координаты в пределах карты', () => {
    const systems = generateGalaxy(INITIAL_GALAXY_SEED as number[]);
    expect(systems.length).toBe(256);
    for (const s of systems) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThan(256);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThan(256);
      expect(s.name.length).toBeGreaterThanOrEqual(2);
      expect(s.name.length).toBeLessThanOrEqual(8);
      expect(s.economy).toBeLessThanOrEqual(7);
      expect(s.government).toBeLessThanOrEqual(7);
    }
  });

  it('сдвиг галактики: индекс +1 mod 8, байты семени RLC', () => {
    const { galaxy, seed } = advanceGalaxySeed(7, [0x80, 0x01, 0x02, 0x03, 0x04, 0x7f]);
    expect(galaxy).toBe(0);
    expect(seed).toEqual([0x01, 0x02, 0x04, 0x06, 0x08, 0xfe]);
  });

  it('стартовая система командира находится в галактике и её координаты совпадают', () => {
    const cmd = commanderData.newCommander;
    const sys = generateGalaxy(cmd.galaxySeed as number[]).find(
      (s) => s.seed.join(',') === cmd.systemSeed.join(','),
    );
    expect(sys).toBeDefined();
    expect(seedCoords(cmd.systemSeed as number[])).toEqual({ x: cmd.systemSeed[3], y: cmd.systemSeed[1] });
    expect(sys!.x).toBe(cmd.systemSeed[3]);
  });

  it('SquaredDistance и FindNearestSystem: поиск ближайшей системы к точке', () => {
    const { metric } = squaredDistance(10, 20, 10, 20);
    expect(metric).toBe(0);
    const res = findNearestSystem(
      INITIAL_GALAXY_SEED as number[],
      0x14,
      0xad,
      0x3b,
      0x3a,
    );
    expect(res.seed).toEqual([0xda, 0xa9, 0x02, 0x16, 0xaa, 0x2e]);
    expect(res.metric).toBe(0x5);
    expect(res.fuel).toBeGreaterThan(0);
    expect(res.props.name.length).toBeGreaterThan(0);
  });

  it('findNearestSystem на точных координатах системы даёт нулевую метрику', () => {
    const targetX = 0x39; // пример координат существующей системы
    const systems = generateGalaxy(INITIAL_GALAXY_SEED as number[]);
    const s = systems[23];
    const res = findNearestSystem(INITIAL_GALAXY_SEED as number[], s.x, s.y, s.x, s.y);
    expect(res.metric).toBe(0);
    expect(res.seed).toEqual(s.seed);
    expect(res.fuel).toBe(0);
    void targetX;
  });
});
