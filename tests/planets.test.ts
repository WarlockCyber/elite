import { describe, expect, it } from 'vitest';
import {
  Game,
  PLANET_COUNT_MAX,
  PLANET_COUNT_MIN,
  planetName,
  PLANET_ORBIT_MAX_RADIUS,
  PLANET_ORBIT_MIN_GAP,
  PLANET_ORBIT_MIN_RADIUS,
  PLANET_ORBIT_RATIO_MAX,
  PLANET_ORBIT_RATIO_MIN,
  PLANET_ORIGIN_CLEARANCE,
  PLANET_SURFACE_GAP,
  HYPER_ARRIVAL_MAX_DISTANCE,
  HYPER_ARRIVAL_MIN_DISTANCE,
  MINING_ASTEROID_MAX_DISTANCE,
  MINING_ASTEROID_MIN_DISTANCE,
  cross,
  dot,
  len,
  norm,
  scale,
  sub,
  v3,
  type CelestialBody,
  type InputFrame,
} from '../src/core/game';
import { deriveSystemProperties, generateGalaxy, prettySystemName } from '../src/core/galaxy';
import { BIOMES, getPlanetAppearance, makePlanetMap, planetBiomeDescription, type PlanetBiomeZone } from '../src/render/planet';
import { SYSTEM_MAP_RANGE } from '../src/render/systemMap';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function flightGame(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 50; i++) g.step(idle());
  g.player.tunnelPhase = 0;
  g.player.controlsLocked = false;
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.spawnCounter = 1_000_000;
  g.objects.fill(null, 1, 8);
  g.stationaryObjects = [];
  return g;
}

function planetFingerprint(planets: CelestialBody[]): string {
  return planets
    .map((p) => [
      p.name, p.kind, p.radius,
      p.pos.x.toFixed(4), p.pos.y.toFixed(4), p.pos.z.toFixed(4),
      (p.seed ?? []).join(','),
    ].join(':'))
    .join('|');
}

describe('планетарная система: несколько планет на разных орбитах', () => {
  it('в системе 2–5 планет; главная планета остаётся первой и на прежнем месте', () => {
    const g = new Game();
    g.newGame();
    const planet = g.getPrimaryPlanet()!;
    expect(planet).toBeTruthy();
    expect(g.celestial[0].kind).toBe('sun');
    expect(g.celestial[1]).toBe(planet);
    expect(planet.name).toBe(planetName(g.currentName, 0));
    expect(planet.name).toBe('Lave 1');
    // Прежняя формула главной планеты (направление dirFrom(3) с прежним запасным вариантом) — не изменилась.
    const seed = g.commander.systemSeed;
    const h = (i: number) => (seed[i] * 2654435761) >>> 0;
    const a = ((h(3) % 3600) / 3600) * Math.PI * 2;
    const b = (((h(4) % 2000) / 2000) - 0.5) * Math.PI * 0.7;
    const legacyDir = norm(v3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)));
    const legacyPos = legacyDir.z < 0.05 ? scale(v3(-0.45, 0.2, 1), 70) : scale(legacyDir, 70);
    expect(planet.pos.x).toBeCloseTo(legacyPos.x, 5);
    expect(planet.pos.y).toBeCloseTo(legacyPos.y, 5);
    expect(planet.pos.z).toBeCloseTo(legacyPos.z, 5);
    expect(planet.radius).toBe(10 + (seed[4] % 6));
    expect(planet.seed).toEqual([
      seed[0] ^ 0x3c, seed[1] ^ 0x91, seed[2] ^ 0x5e,
      seed[3] ^ 0x17, seed[4] ^ 0xa3, seed[5] ^ 0x2a,
    ]);
    expect(planet.biomeZone).toBeUndefined();

    const planets = g.getPlanets();
    expect(planets.length).toBeGreaterThanOrEqual(PLANET_COUNT_MIN);
    expect(planets.length).toBeLessThanOrEqual(PLANET_COUNT_MAX);
    expect(planets[0]).toBe(planet);
    expect(g.getPlanets().every((p) => p.kind === 'planet')).toBe(true);
    expect(g.celestial.filter((b) => b.kind === 'planet').length).toBe(planets.length);
  });

  it('одинаковое семя даёт одинаковые планеты, разные — разные', () => {
    const g = new Game();
    g.newGame();
    const systems = generateGalaxy(g.galaxySeed).slice(0, 6);
    const first = new Map<string, string>();
    for (const s of systems) {
      g.placeSystem(s.seed, false);
      const fp = planetFingerprint(g.getPlanets());
      first.set(s.seed.join(','), fp);
      // Повторный вход в ту же систему — те же планеты.
      g.placeSystem(s.seed, false);
      expect(planetFingerprint(g.getPlanets())).toBe(fp);
    }
    // Разные системы — разные наборы планет.
    expect(new Set(first.values()).size).toBe(systems.length);
  });

  it('для многих систем: орбиты различны, планеты не пересекаются с солнцем, станцией и друг другом', () => {
    const g = new Game();
    g.newGame();
    const systems = generateGalaxy(g.galaxySeed).slice(0, 64);
    const counts = new Set<number>();
    for (const sys of systems) {
      g.placeSystem(sys.seed, false);
      const sun = g.celestial.find((b) => b.kind === 'sun')!;
      const primary = g.getPrimaryPlanet()!;
      const planets = g.getPlanets();
      counts.add(planets.length);
      expect(planets.length).toBeGreaterThanOrEqual(PLANET_COUNT_MIN);
      expect(planets.length).toBeLessThanOrEqual(PLANET_COUNT_MAX);
      const sunDistances = planets.map((p) => len(sub(p.pos, sun.pos)));
      const primaryOrbit = len(sub(primary.pos, sun.pos));
      const extraCount = planets.length - 1;
      const minOrbit = Math.max(
        PLANET_ORBIT_MIN_RADIUS,
        sun.radius * 2 + PLANET_SURFACE_GAP,
        primaryOrbit + PLANET_ORBIT_MIN_RADIUS,
      );
      const maxOrbit = Math.max(
        minOrbit + PLANET_ORBIT_MIN_GAP * Math.max(1, extraCount),
        PLANET_ORBIT_MAX_RADIUS,
      );
      // Орбитальная плоскость: нормаль к плоскости «солнце — главная планета».
      const u = norm(sub(primary.pos, sun.pos));
      let v = cross(v3(0, 1, 0), u);
      if (len(v) < 1e-3) v = cross(v3(1, 0, 0), u);
      v = norm(v);
      const normal = norm(cross(u, v));
      // Главная планета — как и раньше; дополнительные — в орбитальном диапазоне вокруг солнца.
      for (let i = 1; i < planets.length; i++) {
        expect(sunDistances[i]).toBeGreaterThanOrEqual(minOrbit - 1e-6);
        expect(sunDistances[i]).toBeLessThanOrEqual(maxOrbit + 1e-6);
        // Планеты — за поясом шахт: минимум втрое дальше самых дальних шахт.
        const fromPrimary = len(sub(planets[i].pos, primary.pos));
        expect(fromPrimary).toBeGreaterThanOrEqual(PLANET_ORBIT_MIN_RADIUS - 1e-4);
        expect(fromPrimary).toBeGreaterThan(MINING_ASTEROID_MAX_DISTANCE * 3 - 1e-4);
        // Все планеты компланарны: лежат в плоскости орбиты главной планеты.
        expect(Math.abs(dot(sub(planets[i].pos, sun.pos), normal))).toBeLessThan(1e-3);
      }
      // Порядок по удалению от солнца: II ближе, III дальше и т.д.
      for (let i = 2; i < planets.length; i++) {
        expect(sunDistances[i]).toBeGreaterThan(sunDistances[i - 1]);
      }
      // Геометрическая прогрессия орбит: отношение соседних орбит постоянно,
      // поэтому промежутки между внешними планетами растут наружу.
      if (planets.length >= 3) {
        const ratio = sunDistances[2] / sunDistances[1];
        expect(ratio).toBeGreaterThanOrEqual(PLANET_ORBIT_RATIO_MIN - 1e-6);
        expect(ratio).toBeLessThanOrEqual(PLANET_ORBIT_RATIO_MAX + 1e-6);
        for (let i = 3; i < planets.length; i++) {
          expect(sunDistances[i] / sunDistances[i - 1]).toBeCloseTo(ratio, 6);
        }
      }
      for (let i = 3; i < planets.length; i++) {
        const prevGap = sunDistances[i - 1] - sunDistances[i - 2];
        const gap = sunDistances[i] - sunDistances[i - 1];
        expect(gap).toBeGreaterThan(prevGap);
      }
      // Долготы планет вокруг солнца распределены без тесных сближений.
      const angles = planets.slice(1).map((p) => {
        const rel = sub(p.pos, sun.pos);
        return Math.atan2(dot(rel, v), dot(rel, u));
      });
      for (let i = 0; i < angles.length; i++) {
        for (let j = i + 1; j < angles.length; j++) {
          let diff = Math.abs(angles[i] - angles[j]) % (Math.PI * 2);
          if (diff > Math.PI) diff = Math.PI * 2 - diff;
          expect(diff).toBeGreaterThan(0.3);
        }
      }
      // Расстояния от солнца различаются у всех пар планет (включая главную).
      for (let i = 0; i < planets.length; i++) {
        for (let j = i + 1; j < planets.length; j++) {
          expect(Math.abs(sunDistances[i] - sunDistances[j])).toBeGreaterThanOrEqual(PLANET_ORBIT_MIN_GAP - 1e-6);
          const d = len(sub(planets[i].pos, planets[j].pos));
          expect(d).toBeGreaterThanOrEqual(planets[i].radius + planets[j].radius + PLANET_SURFACE_GAP - 1e-4);
        }
      }
      // Имена по системе («<Система> 1», «<Система> 2», …), свои семена/зоны.
      const sysName = prettySystemName(deriveSystemProperties(sys.seed).name);
      const seeds = new Set<string>();
      for (let i = 0; i < planets.length; i++) {
        const p = planets[i];
        expect(p.name).toBe(planetName(sysName, i));
        expect(p.name).toBe(`${sysName} ${i + 1}`);
        seeds.add((p.seed ?? []).join(','));
        if (i > 0) {
          // Дополнительные планеты не у станции/начала координат и не внутри солнца.
          expect(Math.hypot(p.pos.x, p.pos.y, p.pos.z)).toBeGreaterThanOrEqual(PLANET_ORIGIN_CLEARANCE - 1e-6);
          expect(sunDistances[i]).toBeGreaterThanOrEqual(sun.radius + p.radius + PLANET_SURFACE_GAP - 1e-4);
          // Зоны по месту на орбитах: ближние — внутренние, дальние — внешние.
          const t = extraCount > 1 ? (i - 1) / (extraCount - 1) : 1;
          const zone = t < 0.34 ? 'inner' : t < 0.7 ? 'middle' : 'outer';
          expect(p.biomeZone).toBe(zone);
          // Размеры по зонам: внутренние 6–9, средние 10–14, внешние 15–22.
          if (zone === 'inner') {
            expect(p.radius).toBeGreaterThanOrEqual(6);
            expect(p.radius).toBeLessThanOrEqual(9);
          } else if (zone === 'middle') {
            expect(p.radius).toBeGreaterThanOrEqual(10);
            expect(p.radius).toBeLessThanOrEqual(14);
          } else {
            expect(p.radius).toBeGreaterThanOrEqual(15);
            expect(p.radius).toBeLessThanOrEqual(22);
          }
        }
      }
      // Внешние планеты крупнее ближних.
      if (planets.length >= 3) {
        expect(planets[planets.length - 1].radius).toBeGreaterThan(planets[1].radius);
      }
      expect(seeds.size).toBe(planets.length);
      // Главная планета по-прежнему якорь: она первая.
      expect(planets[0]).toBe(primary);
    }
    // Встречаются системы с разным числом планет (2, 3 и т.д.).
    expect(counts.size).toBeGreaterThanOrEqual(3);
  });

  it('столкновение с любой планетой (не только главной) уничтожает корабль', () => {
    const g = flightGame();
    const extra = g.getPlanets()[1];
    expect(extra).toBeTruthy();
    g.player.pos = { ...extra.pos };
    g.step(idle());
    expect(g.player.dead).toBe(true);
    expect(g.gameoverReason).toContain('планетой');
  });

  it('сигнализация столкновений различает планеты по именам', () => {
    const g = flightGame();
    g.celestial = [
      { pos: { x: 0, y: 0, z: 15 }, radius: 10, kind: 'planet', color: [0.3, 0.5, 0.9], name: 'Lave 3' },
    ];
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.player.flightSpeed = 20;
    g.player.inputSpeed = 20 << 8;
    g.step(idle());
    expect(g.collisionAlarmActive).toBe(true);
    expect(g.collisionAlarmLabel).toBe('LAVE 3');
  });

  it('гипервыход и шахты по-прежнему отсчитываются от главной планеты', () => {
    const g = new Game();
    g.newGame();
    const other = g.getGalaxySystems().find((s) => s.name !== g.currentName)!;
    const anyG = g as unknown as {
      player: { jumpTarget: number[] | null };
      completeJump(): void;
    };
    anyG.player.jumpTarget = [...other.seed];
    anyG.completeJump();
    const primary = g.getPrimaryPlanet()!;
    expect(g.getPlanets().length).toBeGreaterThanOrEqual(2);
    const dArrival = len(sub(g.player.pos, primary.pos));
    expect(dArrival).toBeGreaterThanOrEqual(HYPER_ARRIVAL_MIN_DISTANCE - 0.01);
    expect(dArrival).toBeLessThanOrEqual(HYPER_ARRIVAL_MAX_DISTANCE + 0.01);
    for (const o of g.stationaryObjects) {
      const d = len(sub(o.pos, primary.pos));
      expect(d).toBeGreaterThanOrEqual(MINING_ASTEROID_MIN_DISTANCE - 0.01);
      expect(d).toBeLessThanOrEqual(MINING_ASTEROID_MAX_DISTANCE + 0.01);
    }
  });

  it('планеты есть на карте системы и выбираются целью навигации', () => {
    const g = flightGame();
    const planets = g.getPlanets();
    const objects = g.getSystemMapObjects();
    expect(objects[0].id).toBe('station');
    const planetObjects = objects.filter((o) => o.kind === 'planet');
    expect(planetObjects.length).toBe(planets.length);
    for (let i = 0; i < planetObjects.length; i++) {
      const o = planetObjects[i];
      expect(o.id).toBe(`planet:${i}`);
      expect(o.title).toBe(`${g.currentName} ${i + 1}`);
      expect(o.pos).toEqual(planets[i].pos);
      expect(o.radius).toBe(planets[i].radius);
      expect(o.description).toContain('светила');
    }
    expect(g.setNavTarget('planet:1')).toBe(true);
    const nav = g.getNavTarget()!;
    expect(nav.kind).toBe('planet');
    expect(nav.title).toBe(`${g.currentName} 2`);
    expect(nav.pos).toEqual(planets[1].pos);
    expect(g.setSelectedMapObject('planet:0')).toBe(true);
    expect(g.getSelectedMapObject()!.title).toBe(`${g.currentName} 1`);
    // Карта системы охватывает все планеты (дальние орбиты не обрезаются).
    const center = g.objects[0]!.pos;
    for (const p of planets) {
      expect(len(sub(p.pos, center))).toBeLessThan(SYSTEM_MAP_RANGE);
    }
  });
});

describe('климатические зоны планет по удалению от солнца', () => {
  const seeds = Array.from({ length: 60 }, (_, i) => [
    (i * 37 + 11) & 0xff, (i * 53 + 7) & 0xff, (i * 71 + 3) & 0xff,
    (i * 29 + 19) & 0xff, (i * 97 + 5) & 0xff, (i * 43 + 23) & 0xff,
  ]);
  const nameOf = (zone: PlanetBiomeZone, seed: number[]) => makePlanetMap(seed, 32, zone).biome;

  it('внутренние — только жаркие и скалистые (без гигантов и льда)', () => {
    const inner = new Set(['Вулканическая', 'Пустынная', 'Ржавая', 'Скалистая', 'Токсичная']);
    const gas = new Set(['Газовый гигант', 'Голубой гигант', 'Бирюзовый гигант', 'Фиолетовый гигант']);
    const seen = new Set<string>();
    for (const s of seeds) {
      const name = nameOf('inner', s);
      seen.add(name);
      expect(inner.has(name) || gas.has(name)).toBe(true);
      expect(name).not.toBe('Ледяная');
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });

  it('средние — среди землеподобных и газовых, встречается Землеподобная/Океаническая/Джунгли', () => {
    const names = seeds.map((s) => nameOf('middle', s));
    expect(names.some((n) => ['Землеподобная', 'Океаническая', 'Джунгли'].includes(n))).toBe(true);
    expect(names.some((n) => n.includes('гигант'))).toBe(true);
    expect(names.every((n) => BIOMES.some((b) => b.name === n))).toBe(true);
  });

  it('внешние — холодные и преимущественно газовые гиганты', () => {
    const names = seeds.map((s) => nameOf('outer', s));
    const outerOk = new Set(['Ледяная', 'Скалистая', 'Аметистовая', 'Газовый гигант', 'Голубой гигант', 'Бирюзовый гигант', 'Фиолетовый гигант']);
    for (const n of names) expect(outerOk.has(n)).toBe(true);
    expect(names.some((n) => n.includes('гигант'))).toBe(true);
    expect(names.some((n) => n === 'Ледяная')).toBe(true);
  });

  it('без зоны генерация планеты не изменилась', () => {
    const seed = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
    const a = makePlanetMap(seed, 64);
    const b = makePlanetMap(seed, 64);
    expect(a.biome).toBe(b.biome);
    expect(Array.from(a.rgba)).toEqual(Array.from(b.rgba));
  });
});

describe('окно выбора планеты для гиперпрыжка', () => {
  function jumpReady(): { g: Game; targetName: string; seed: number[] } {
    const g = flightGame();
    g.commander.fuel = 70;
    const systems = generateGalaxy(g.galaxySeed);
    const cur = g.commander.systemSeed;
    // Ближайшая другая система в пределах бака.
    const target = systems.find((s) => {
      const dx = s.x - cur[3];
      const dy = Math.floor((s.y - cur[1]) / 2);
      const cost = 4 * Math.floor(Math.sqrt(dx * dx + dy * dy));
      return cost > 0 && cost <= 40;
    })!;
    const name = prettySystemName(target.name);
    g.targetSeed = [...target.seed];
    g.targetName = name;
    g.targetDistance = 0;
    return { g, targetName: name, seed: [...target.seed] };
  }

  it('предпросмотр планет цели совпадает с реальной системой и не меняет текущую', () => {
    const { g, targetName, seed } = jumpReady();
    const before = JSON.stringify(g.celestial);
    const opts = g.getJumpPlanetOptions();
    expect(opts.length).toBeGreaterThanOrEqual(PLANET_COUNT_MIN);
    expect(opts.length).toBeLessThanOrEqual(PLANET_COUNT_MAX);
    expect(JSON.stringify(g.celestial)).toBe(before);
    for (let i = 0; i < opts.length; i++) {
      expect(opts[i].index).toBe(i);
      expect(opts[i].name).toBe(`${targetName} ${i + 1}`);
      expect(opts[i].primary).toBe(i === 0);
      expect(opts[i].orbit).toBeGreaterThan(0);
    }
    // Орбиты по возрастанию; дополнительные планеты — внешние.
    for (let i = 1; i < opts.length; i++) {
      expect(opts[i].orbit).toBeGreaterThan(opts[i - 1].orbit);
    }
    expect(opts[0].biomeZone).toBeUndefined();
    expect(g.getJumpPlanetOptions(null)).toEqual([]);
    // После прыжка в систему планеты имеют те же имена и параметры.
    g.startJump(0);
    for (let i = 0; i < 220 && g.player.jumpFrames > 0; i++) g.step(idle());
    expect(g.currentName).toBe(targetName);
    expect(g.commander.systemSeed).toEqual(seed);
    const actual = g.getPlanets();
    expect(actual.length).toBe(opts.length);
    for (let i = 0; i < actual.length; i++) {
      expect(actual[i].name).toBe(opts[i].name);
      expect(actual[i].radius).toBe(opts[i].radius);
    }
  });

  it('окно открывается из полёта (H) и с карты, отмена возвращает туда же', () => {
    const { g } = jumpReady();
    // Из полёта: H не запускает прыжок сразу, а открывает окно выбора планеты.
    g.overlay = null;
    g.step({ ...idle(), jump: true });
    expect(g.overlay).toBe('jumpPlanet');
    expect(g.jumpSelectIndex).toBe(0);
    expect(g.jumpSelectFromChart).toBeNull();
    expect(g.player.jumpFrames).toBe(0);
    // Отмена из полёта — обратно в полёт.
    g.cancelJumpPlanetSelect();
    expect(g.overlay).toBeNull();
    // С карты — отмена возвращает на карту.
    g.openOverlay('chart');
    expect(g.overlay).toBe('chart');
    expect(g.openJumpPlanetSelect()).toBe(true);
    expect(g.overlay).toBe('jumpPlanet');
    expect(g.jumpSelectFromChart).toBe('chart');
    g.cancelJumpPlanetSelect();
    expect(g.overlay).toBe('chart');
    g.overlay = null;
  });

  it('цель без топлива или без выбора не открывает окно', () => {
    const { g } = jumpReady();
    g.targetSeed = null;
    expect(g.openJumpPlanetSelect()).toBe(false);
    expect(g.overlay).toBeNull();
    const { g: g2 } = jumpReady();
    g2.commander.fuel = 0;
    expect(g2.openJumpPlanetSelect()).toBe(false);
    expect(g2.overlay).toBeNull();
    expect(g2.messages.some((m) => m.text.includes('топлива'))).toBe(true);
  });

  it('прыжок к выбранной планете выводит корабль к ней (1200–3000), а не к главной', () => {
    const { g } = jumpReady();
    const opts = g.getJumpPlanetOptions();
    expect(opts.length).toBeGreaterThanOrEqual(2);
    const pick = 1;
    g.overlay = null;
    expect(g.openJumpPlanetSelect()).toBe(true);
    g.jumpSelectIndex = pick;
    const fuel0 = g.commander.fuel;
    g.startJump(g.jumpSelectIndex);
    expect(g.overlay).toBeNull();
    expect(g.player.jumpFrames).toBeGreaterThan(0);
    expect(g.player.jumpPlanetIndex).toBe(pick);
    expect(g.commander.fuel).toBeLessThan(fuel0);
    for (let i = 0; i < 220 && g.player.jumpFrames > 0; i++) g.step(idle());
    expect(g.player.jumpFrames).toBe(0);
    expect(g.player.jumpPlanetIndex).toBe(0);
    const planets = g.getPlanets();
    const chosen = planets[pick];
    const primary = g.getPrimaryPlanet()!;
    const station = g.objects[0]!;
    const dChosen = len(sub(g.player.pos, chosen.pos));
    expect(dChosen).toBeGreaterThanOrEqual(HYPER_ARRIVAL_MIN_DISTANCE - 0.01);
    expect(dChosen).toBeLessThanOrEqual(HYPER_ARRIVAL_MAX_DISTANCE + 0.01);
    // Выбранная планета — не главная: выход далеко и от неё, и от главной системы.
    expect(chosen).not.toBe(primary);
    expect(len(sub(g.player.pos, primary.pos))).toBeGreaterThan(MINING_ASTEROID_MAX_DISTANCE * 2);
    // Нос смотрит на базу/станцию, вокруг — чистое пространство.
    const toBase = norm(sub(station.pos, g.player.pos));
    expect(dot(g.player.basis.f, toBase)).toBeGreaterThan(0.99);
    for (const b of g.celestial) {
      expect(len(sub(g.player.pos, b.pos))).toBeGreaterThan(b.radius * 2.5);
    }
    expect(g.jumpExitPos).toBeTruthy();
    expect(len(sub(g.jumpExitPos!, g.player.pos))).toBeLessThan(1);
  });
});

describe('окно «Планеты системы» с карты (I и O)', () => {
  it('открывается с карты галактики и ближней карты, показывает планеты и возвращается назад', () => {
    const g = flightGame();
    const systems = g.getGalaxySystems();
    const sys = systems[77];
    const sysName = prettySystemName(sys.name);
    g.openOverlay('chart');
    expect(g.overlay).toBe('chart');
    g.selectSystemOnChart(sys.seed);
    expect(g.chart.selectedName).toBe(sysName);
    expect(g.chart.cursorX).toBe(sys.x);
    expect(g.chart.cursorY).toBe(sys.y);
    expect(g.openSystemPlanets()).toBe(true);
    expect(g.overlay).toBe('systemPlanets');
    expect(g.systemPlanetsName).toBe(sysName);
    expect(g.systemPlanetsFromChart).toBe('chart');
    const options = g.getSystemPlanetsWindow();
    expect(options.length).toBeGreaterThanOrEqual(PLANET_COUNT_MIN);
    expect(options.length).toBeLessThanOrEqual(PLANET_COUNT_MAX);
    for (let i = 0; i < options.length; i++) {
      expect(options[i].name).toBe(`${sysName} ${i + 1}`);
      expect(options[i].seed.length).toBe(6);
      expect(options[i].orbit).toBeGreaterThan(0);
    }
    // Закрытие возвращает на карту галактики.
    g.closeSystemPlanets();
    expect(g.overlay).toBe('chart');
    expect(g.systemPlanetsSeed).toBeNull();
    // Ближняя карта (O) — то же окно, возврат на ближнюю карту.
    g.openChart();
    g.overlay = 'localChart';
    expect(g.openSystemPlanets(sys.seed)).toBe(true);
    expect(g.overlay).toBe('systemPlanets');
    expect(g.systemPlanetsFromChart).toBe('localChart');
    expect(g.systemPlanetsName).toBe(sysName);
    g.closeSystemPlanets();
    expect(g.overlay).toBe('localChart');
    // Вне карты окно не открывается.
    g.overlay = null;
    expect(g.openSystemPlanets(sys.seed)).toBe(false);
    expect(g.overlay).toBeNull();
  });

  it('клик по системе выбирает её и открывает окно планет именно этой системы', () => {
    const g = flightGame();
    const systems = g.getGalaxySystems();
    const sys = systems[123];
    g.openOverlay('chart');
    g.selectSystemOnChart(sys.seed);
    expect(g.openSystemPlanets()).toBe(true);
    const expected = g.getJumpPlanetOptions(sys.seed).map((o) => o.name);
    expect(g.getSystemPlanetsWindow().map((o) => o.name)).toEqual(expected);
    expect(expected[0]).toBe(`${prettySystemName(sys.name)} 1`);
    g.closeSystemPlanets();
    g.overlay = null;
  });

  it('у каждой планеты есть описание биома, а сводка совпадает с генерацией карты', () => {
    for (const b of BIOMES) {
      const d = planetBiomeDescription(b.name);
      expect(d.length).toBeGreaterThan(15);
      expect(d).not.toContain('собственным климатом');
    }
    expect(planetBiomeDescription('Неизвестный биом')).toContain('Планета');
    const seeds = [
      [0x11, 0x22, 0x33, 0x44, 0x55, 0x66],
      [0xab, 0xcd, 0xef, 0x01, 0x23, 0x45],
    ];
    const zones: Array<PlanetBiomeZone | undefined> = [undefined, 'inner', 'middle', 'outer'];
    for (const seed of seeds) {
      for (const zone of zones) {
        const app = getPlanetAppearance(seed, zone);
        const map = makePlanetMap(seed, 64, zone);
        expect(app.biome).toBe(map.biome);
        expect(app.description).toBe(planetBiomeDescription(map.biome));
        expect(app.kind).toBe(BIOMES.find((b) => b.name === map.biome)!.kind);
        expect(app.waterFraction).toBeGreaterThanOrEqual(0);
        expect(app.waterFraction).toBeLessThanOrEqual(1);
        expect(app.landFraction).toBeGreaterThanOrEqual(0);
        expect(app.landFraction).toBeLessThanOrEqual(1);
        // Детерминированно: повторный вызов совпадает.
        expect(getPlanetAppearance(seed, zone)).toEqual(app);
      }
    }
  });
});
