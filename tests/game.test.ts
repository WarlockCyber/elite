import { describe, expect, it, vi } from 'vitest';
import { Game, PIRATE_CARRIER_MODEL_ID, THIRD_PERSON_BACK, THIRD_PERSON_UP, PLAYER_SHIP_MODEL_ID, dot, sub, pirateEncounterChance, type InputFrame } from '../src/core/game';
import { fuelCostBetween, generateGalaxy } from '../src/core/galaxy';
import { cashTenths } from '../src/core/trade';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

describe('игровое ядро', () => {
  it('новая игра начинается на станции в стартовой системе', () => {
    const g = new Game();
    expect(g.mode).toBe('title');
    g.newGame();
    expect(g.mode).toBe('station');
    expect(g.currentName).toBe('Lave');
    expect(g.commander.name).toBe('JAMESON');
    expect(cashTenths(g.commander)).toBe(1000); // 100.0 CR
    expect(g.commander.fuel).toBe(70);
    expect(g.commander.missiles).toBe(3);
    expect(g.objects[0]?.kind).toBe('station');
  });

  it('рыночные цены стартовой системы детерминированы и положительны', () => {
    const g = new Game();
    g.newGame();
    expect(g.market.prices.length).toBe(17);
    for (const p of g.market.prices) expect(p).toBeGreaterThan(0);
  });

  it('взлёт: туннель 47 кадров, затем ручное управление', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    expect(g.mode).toBe('flight');
    expect(g.player.tunnelPhase).toBe(1);
    expect(g.player.controlsLocked).toBe(true);
    for (let i = 0; i < 47; i++) g.step(idle({ accelerate: 1 }));
    expect(g.player.tunnelPhase).toBe(0);
    expect(g.player.controlsLocked).toBe(false);
    expect(g.player.flightSpeed).toBe(12);
    const speed0 = g.player.flightSpeed;
    for (let i = 0; i < 10; i++) g.step(idle({ accelerate: 1 }));
    expect(g.player.flightSpeed).toBeGreaterThan(speed0);
  });

  it('станция вращается вокруг оси стыковки, а порт остаётся на месте', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    const station = g.objects[0]!;
    expect(station.spinRate).toBeGreaterThan(0);
    const f0 = { ...station.basis.f };
    const r0 = { ...station.basis.r };
    const port0 = {
      x: station.pos.x + station.basis.f.x * (station.radius + 0.35),
      y: station.pos.y + station.basis.f.y * (station.radius + 0.35),
      z: station.pos.z + station.basis.f.z * (station.radius + 0.35),
    };
    for (let i = 0; i < 47 + 30; i++) g.step(idle());
    const f1 = station.basis.f;
    const r1 = station.basis.r;
    // ось стыковки неизменна
    expect(f1.x).toBeCloseTo(f0.x, 6);
    expect(f1.y).toBeCloseTo(f0.y, 6);
    expect(f1.z).toBeCloseTo(f0.z, 6);
    // а боковые оси (и сам корпус) повернулись
    const dr = Math.hypot(r1.x - r0.x, r1.y - r0.y, r1.z - r0.z);
    expect(dr).toBeGreaterThan(0.05);
    // порт (вход в тоннель) не сместился
    const port1 = {
      x: station.pos.x + f1.x * (station.radius + 0.35),
      y: station.pos.y + f1.y * (station.radius + 0.35),
      z: station.pos.z + f1.z * (station.radius + 0.35),
    };
    expect(Math.hypot(port1.x - port0.x, port1.y - port0.y, port1.z - port0.z)).toBeLessThan(1e-6);
  });

  it('вид от третьего лица: камера сзади и сверху, корабль игрока показан', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    g.setView(4);
    expect(g.view).toBe(4);
    // прицел направлен вперёд по курсу с небольшим наклоном вниз на корабль
    const vb = g.getViewBasis();
    expect(dot(vb.f, g.player.basis.f)).toBeGreaterThan(0.95);
    expect(dot(vb.f, g.player.basis.d)).toBeGreaterThan(0.05);
    expect(dot(vb.r, g.player.basis.r)).toBeCloseTo(1, 6);
    expect(dot(vb.d, g.player.basis.d)).toBeGreaterThan(0.9);
    // камера отодвинута назад и поднята вверх
    const eye = g.getCameraEye();
    const rel = sub(eye, g.player.pos);
    expect(dot(rel, g.player.basis.f)).toBeCloseTo(-THIRD_PERSON_BACK, 6);
    expect(dot(rel, g.player.basis.d)).toBeCloseTo(-THIRD_PERSON_UP, 6);
    expect(dot(rel, g.player.basis.r)).toBeCloseTo(0, 6);
    // корабль игрока рендерится в позиции и с ориентацией игрока
    const ship = g.getPlayerShipObject();
    expect(ship.modelId).toBe(PLAYER_SHIP_MODEL_ID);
    expect(ship.pos).toEqual(g.player.pos);
    expect(ship.basis).toBe(g.player.basis);
    expect(ship.radius).toBeGreaterThan(0.3);
    expect(ship.faction).toBe('trade');
    // в третьем лице стреляет передний лазер
    expect(g.getViewLaserIndex()).toBe(0);
    // в первом лице камера совпадает с игроком
    g.setView(0);
    expect(g.getCameraEye()).toEqual(g.player.pos);
    expect(g.getViewLaserIndex()).toBe(0);
    // переключение видов по кругу 0..4
    g.setView(4);
    g.setView(5);
    expect(g.view).toBe(0);
    g.setView(-1);
    expect(g.view).toBe(4);
  });

  it('полёт вперёд перемещает корабль по курсу со скоростью вдвое ниже оригинала', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    const z0 = g.player.pos.z;
    const speed = g.player.flightSpeed;
    const expected = ((2 * (speed + 1)) / 256) * 0.5 * 30;
    for (let i = 0; i < 30; i++) g.step(idle());
    expect(g.player.pos.z).toBeGreaterThan(z0 + 0.1);
    expect(g.player.pos.z - z0).toBeCloseTo(expected, 5);
  });

  it('рыскание и тангаж изменяют базис, углы ограничены, крен не возникает', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    // вправо — нос поворачивается вправо (+X), горизонт остаётся ровным (нет крена)
    for (let i = 0; i < 40; i++) g.step(idle({ yaw: 1 }));
    expect(g.player.flightYaw).toBe(15);
    expect(g.player.flightYaw).toBeLessThanOrEqual(15);
    expect(g.player.basis.f.x).toBeGreaterThan(0.1);
    expect(g.player.basis.r.y).toBeLessThan(0.02);
    expect(g.player.basis.d.y).toBeGreaterThan(0.9);
    // влево — нос уходит влево (-X)
    const g2 = new Game();
    g2.newGame();
    g2.launchFromStation(true);
    for (let i = 0; i < 47; i++) g2.step(idle());
    for (let i = 0; i < 20; i++) g2.step(idle({ yaw: -1 }));
    expect(g2.player.basis.f.x).toBeLessThan(-0.05);
    expect(g2.player.basis.r.y).toBeLessThan(0.02);
    // тангаж вверх поднимает нос (f.y < 0 при d = «вниз»)
    const f0 = { ...g.player.basis.f };
    for (let i = 0; i < 10; i++) g.step(idle({ pitch: 1 }));
    expect(Math.abs(g.player.basis.f.y - f0.y)).toBeGreaterThan(0.01);
    expect(g.player.flightPitch).toBeGreaterThan(0);
  });

  it('инверсия рыскания меняет сторону поворота', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    g.config.invertYaw = true;
    for (let i = 0; i < 20; i++) g.step(idle({ yaw: 1 }));
    expect(g.player.basis.f.x).toBeLessThan(-0.05);
  });

  it('торможение снижает скорость до нуля', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    for (let i = 0; i < 40; i++) g.step(idle({ brake: 1 }));
    expect(g.player.flightSpeed).toBe(0);
  });

  it('лазер попадает по цели в прицеле и расходует тепло/энергию', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    g.objects.fill(null, 1, 8);
    g.objects[0]!.pos = { x: 0, y: 0, z: -3.75 };
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.spawnCounter = 100000;
    const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 6 } });
    ship.hostility |= 4;
    const e0 = ship.energy;
    g.step(idle({ fire: true }));
    expect(g.player.laserHeat).toBeGreaterThan(0);
    expect(ship.energy).toBe(e0 - 15);
    expect(g.beams.length).toBeGreaterThan(0);
  });

  it('захват цели и пуск ракеты', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    g.objects.fill(null, 1, 8);
    g.objects[0]!.pos = { x: 0, y: 0, z: -3.75 };
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.spawnCounter = 100000;
    const ship = g.spawnObject(1, 13, { pos: { x: 0, y: 0, z: 8 } });
    ship.hostility |= 4;
    g.step(idle({ target: true }));
    expect(g.player.aimState).toBe(2);
    expect(g.player.missileTarget).toBe(1);
    const m0 = g.commander.missiles;
    g.step(idle({ launchMissile: true }));
    expect(g.commander.missiles).toBe(m0 - 1);
    expect(g.objects.some((o) => o && o.kind === 'missile')).toBe(true);
  });

  it('стыковка: посадка через туннель возвращает на станцию', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    g.dockWithStation();
    expect(g.player.tunnelPhase).toBe(2);
    for (let i = 0; i < 47; i++) g.step(idle());
    expect(g.mode).toBe('station');
    expect(g.player.tunnelPhase).toBe(0);
  });

  it('ручная стыковка: выровненный заход в станцию запускает посадку', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    const station = g.objects[0]!;
    station.pos = { x: 0, y: 0, z: 2 };
    station.hostility = 0;
    const nearZ = 2 - 0.5; // порог столкновения Coriolis = 160·4/256 = 2.5
    g.player.pos = { x: 0, y: 0, z: nearZ };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    station.basis = { r: { x: -1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    g.player.flightSpeed = 2;
    g.player.inputSpeed = 2 << 8;
    for (let i = 0; i < 30 && g.player.tunnelPhase === 0; i++) {
      g.step(idle());
      // удерживаем игрока рядом со станцией
      g.player.pos = { x: 0, y: 0, z: nearZ };
    }
    expect(g.player.tunnelPhase).toBe(2);
  });

  it('гиперпрыжок: расход топлива и прибытие в новую систему', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    const systems = generateGalaxy(g.galaxySeed);
    const cur = g.commander.systemSeed;
    const target = systems.find((s) => {
      const cost = fuelCostBetween(cur[3], cur[1], s.x, s.y);
      return cost > 0 && cost <= 40;
    })!;
    g.targetSeed = [...target.seed];
    g.targetName = target.name;
    const fuel0 = g.commander.fuel;
    const check = g.canJumpToTarget();
    expect(check.ok).toBe(true);
    g.startJump();
    expect(g.player.jumpFrames).toBeGreaterThan(0);
    expect(g.commander.fuel).toBe(fuel0 - check.cost);
    for (let i = 0; i < 200; i++) g.step(idle());
    expect(g.player.jumpFrames).toBe(0);
    expect(g.currentSystem.name.toUpperCase()).toBe(target.name.toUpperCase());
    expect(g.commander.systemSeed).toEqual(target.seed);
    expect(g.mode).toBe('flight');
  });

  it('прыжок запрещён без топлива', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    const systems = generateGalaxy(g.galaxySeed);
    const far = systems.find((s) => fuelCostBetween(g.commander.systemSeed[3], g.commander.systemSeed[1], s.x, s.y) > 70)!;
    g.targetSeed = [...far.seed];
    expect(g.canJumpToTarget().ok).toBe(false);
    g.startJump();
    expect(g.player.jumpFrames).toBe(0);
  });

  it('сохранение и загрузка сохраняют командира и систему', () => {
    const g = new Game();
    g.newGame();
    g.commander.cashHigh = 12;
    g.commander.cashLow = 3456;
    g.commander.cargo[2] = 4;
    const save = JSON.parse(JSON.stringify(g.toSave()));
    const g2 = new Game();
    g2.loadSave(save);
    expect(g2.mode).toBe('station');
    expect(g2.commander.cashHigh).toBe(12);
    expect(g2.commander.cashLow).toBe(3456);
    expect(g2.commander.cargo[2]).toBe(4);
    expect(g2.currentName).toBe(g.currentName);
  });

  it('спавн трафика создаёт объекты и не падает', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    g.objects[0]!.pos = { x: 0, y: 0, z: -3.75 };
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.objects[0]!.pos = { x: 0, y: 0, z: -40 }; // уводим станцию, чтобы не блокировала трафик
    g.commander.government = 0; // анархия
    g.commander.cargo[3] = 5; // провоцируем опасные встречи
    let spawned = 0;
    for (let i = 0; i < 400; i++) {
      g.spawnCounter = 1; // следующий DEC даст 0 и попытку появления
      g.step(idle());
      spawned = g.objects.filter((o) => o && o.active && o.kind !== 'station').length;
      if (spawned > 0) break;
    }
    expect(spawned).toBeGreaterThan(0);
  });

  it('поиск системы по имени находит существующую систему', () => {
    const g = new Game();
    g.newGame();
    const systems = generateGalaxy(g.galaxySeed);
    const some = systems[100];
    expect(g.searchSystemByName(some.name)).toBe(true);
    expect(g.chart.selectedName.toUpperCase()).toBe(some.name.toUpperCase());
    expect(g.searchSystemByName('НЕТ-ТАКОЙ-СИСТЕМЫ')).toBe(false);
  });

  it('галактический прыжок меняет галактику и расходует привод', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 47; i++) g.step(idle());
    g.commander.galacticDrive = 0xff;
    const gal0 = g.galaxyIndex;
    g.startGalacticJump();
    expect(g.commander.galacticDrive).toBe(0);
    expect(g.player.jumpFrames).toBeGreaterThan(0);
    for (let i = 0; i < 200; i++) g.step(idle());
    expect(g.galaxyIndex).toBe((gal0 + 1) & 7);
  });
});

describe('охранная зона станции и полиция', () => {
  function setupFlight(): Game {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 1, y: 0, z: 1 } };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    return g;
  }

  it('в охранной зоне трафик не появляется', () => {
    const g = setupFlight();
    expect(g.isStationProtected()).toBe(true);
    g.commander.cargo[3] = 255;
    g.commander.cargo[6] = 255;
    g.commander.cargo[10] = 255;
    for (let i = 0; i < 300; i++) g.spawnTraffic();
    expect(g.objects.filter((o) => o && o.kind !== 'station').length).toBe(0);
    // вне зоны трафик появляется
    g.player.pos = { x: 0, y: 0, z: 60 };
    expect(g.isStationProtected()).toBe(false);
    let spawned = 0;
    for (let i = 0; i < 300 && spawned === 0; i++) {
      g.spawnTraffic();
      spawned = g.objects.filter((o) => o && o.kind !== 'station' && o.active).length;
    }
    expect(spawned).toBeGreaterThan(0);
  });

  it('противник в охранной зоне станции не стреляет по игроку', () => {
    const g = setupFlight();
    expect(g.isStationProtected()).toBe(true);
    g.spawnCounter = 100000;
    const pirate = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
    pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    pirate.hostility |= 4;
    pirate.laserTimer = 0;
    for (let i = 0; i < 180; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 }; // держим игрока в зоне
    }
    expect(g.player.frontShield).toBe(160);
    expect(g.player.rearShield).toBe(160);
    // сам противник по игроку не стреляет (оранжевые лучи); синие лучи
    // крейсера по отступающему пирату допустимы
    const enemyBeams = g.beams.filter((b) => b.color[0] > 0.9);
    expect(enemyBeams.length).toBe(0);
  });

  it('вне охранной зоны противник атакует', () => {
    const g = setupFlight();
    g.player.pos = { x: 0, y: 0, z: 60 };
    expect(g.isStationProtected()).toBe(false);
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    const pirate = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 66 }, speed: 0 });
    pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    pirate.hostility |= 4;
    pirate.laserTimer = 0;
    let damaged = false;
    for (let i = 0; i < 240 && !damaged; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 60 };
      // держим пирата на дистанции, чтобы он не столкнулся с игроком
      pirate.pos = { x: 0, y: 0, z: 66 };
      pirate.speed = 0;
      pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
      damaged = g.player.frontShield < 160 || g.player.rearShield < 160 || g.beams.length > 0;
    }
    expect(damaged).toBe(true);
  });

  it('огонь игрока по мирному кораблю у станции вызывает немедленный вылет полиции', () => {
    const g = setupFlight();
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    const trader = g.spawnObject(1, 9, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
    trader.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    trader.hostility = 0;
    trader.faction = 'trade';
    g.step(idle({ fire: true }));
    const police = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === -1);
    expect(police.length).toBeGreaterThan(0);
    expect(police.every((p) => (p!.hostility & 4) !== 0 && p!.faction === 'empire')).toBe(true);
  });

  it('огонь по станции у станции вызывает полицию', () => {
    const g = setupFlight();
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    // станция прямо по курсу (в зоне)
    g.objects[0]!.pos = { x: 0, y: 0, z: 6 };
    g.objects[0]!.hostility = 0;
    g.step(idle({ fire: true }));
    const police = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === -1);
    expect(police.length).toBeGreaterThan(0);
  });

  it('полиция вылетает на защиту станции и атакует корабль-нарушитель', () => {
    const g = setupFlight();
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    const pirate = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
    pirate.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    pirate.hostility |= 4;
    // имитируем нападение врага в зоне станции
    const anyG = g as unknown as { enemyFire(o: unknown, slot: number): void };
    anyG.enemyFire(pirate, 1);
    const police = g.objects.filter((o) => o && o.active && o.modelId === 8 && o.policeTarget === 1);
    expect(police.length).toBeGreaterThan(0);
    const energy0 = pirate.energy;
    let hit = false;
    for (let i = 0; i < 240 && !hit; i++) {
      g.step(idle());
      const p = g.objects[1];
      hit = !p || !p.active || !p.exploding && p.energy < energy0 || (p && p.exploding);
      // держим игрока в зоне
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    expect(hit).toBe(true);
  });

  it('полиция, вызванная игроком, атакует игрока', () => {
    const g = setupFlight();
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    const trader = g.spawnObject(1, 9, { pos: { x: 0, y: 0, z: 6 }, speed: 0 });
    trader.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    trader.hostility = 0;
    trader.faction = 'trade';
    g.step(idle({ fire: true }));
    let damaged = false;
    for (let i = 0; i < 300 && !damaged; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
      damaged = g.player.frontShield < 160 || g.player.rearShield < 160;
    }
    expect(damaged).toBe(true);
  });
});

describe('таран — только в крайнем случае', () => {
  function setupAway(): Game {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.pos = { x: 0, y: 0, z: 60 }; // вне охранной зоны станции
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    return g;
  }

  it('вооружённый противник атакует заходами и стреляет, не идя на таран', () => {
    const g = setupAway();
    const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 68 }, speed: 0 });
    ship.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    ship.hostility |= 4;
    let minDist = Infinity;
    let shots = 0;
    let collided = false;
    for (let i = 0; i < 1200; i++) {
      const beamsBefore = g.beams.length;
      g.step(idle());
      if (g.beams.length > beamsBefore) shots++;
      if (g.messages.some((m) => m.text.includes('СТОЛКНОВЕНИЕ'))) collided = true;
      const o = g.objects[1];
      if (o && o.active) {
        minDist = Math.min(minDist, Math.hypot(o.pos.x, o.pos.y, o.pos.z - 60));
      }
    }
    expect(collided).toBe(false);
    expect(g.objects[1]?.active).toBe(true);
    expect(minDist).toBeGreaterThan(0.5);
    expect(shots).toBeGreaterThan(0);
  });

  it('в крайнем случае (почти кончилась энергия) противник идёт на таран', () => {
    const g = setupAway();
    const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 68 }, speed: 0 });
    ship.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    ship.hostility |= 4;
    ship.energy = 10;
    let collided = false;
    for (let i = 0; i < 1200; i++) {
      g.step(idle());
      if (g.messages.some((m) => m.text.includes('СТОЛКНОВЕНИЕ'))) collided = true;
      if (collided || !g.objects[1] || !g.objects[1]!.active) break;
    }
    expect(collided || !g.objects[1]?.active).toBe(true);
  });

  it('в охранной зоне станции отходящий противник не таранит игрока даже вблизи', () => {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 3 }, speed: 0 });
    ship.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    ship.hostility |= 4;
    ship.laserTimer = 0;
    for (let i = 0; i < 600; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    expect(g.messages.some((m) => m.text.includes('СТОЛКНОВЕНИЕ'))).toBe(false);
  });
});

describe('подписи кораблей (Alt)', () => {
  it('у кораблей, станции и таргонидов есть имя капитана для подписи', () => {
    const g = new Game();
    g.newGame();
    // на станции у станции есть диспетчер
    expect(g.objects[0]?.captain).toContain('Диспетчер');
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    const ship = g.spawnObject(1, 16);
    expect(ship.captain).toBeTruthy();
    expect(ship.captain!.length).toBeGreaterThan(3);
    const pirate = g.spawnObject(2, 12);
    expect(pirate.captain).toMatch(/^[А-ЯЁ][а-яё]+ [А-ЯЁ][а-яё]+$/);
    const police = g.spawnObject(3, 8);
    expect(police.captain).toMatch(/^(сержант|лейтенант) /);
    const thargoid = g.spawnObject(4, 15);
    expect(thargoid.captain).toBe('Таргонид (улей)');
    // повторное создание даёт разные имена
    const ship2 = g.spawnObject(5, 16);
    expect(ship2.captain).toBeTruthy();
  });
});


describe('плавность ИИ и отсутствие зависания рядом', () => {
  function setupAway2(): Game {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.pos = { x: 0, y: 0, z: 60 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    return g;
  }

  it('противник не рывком доворачивается на цель при выстреле (плавный разворот)', () => {
    const g = setupAway2();
    const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 68 }, speed: 18 });
    ship.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    ship.hostility |= 4;
    let prevF = { ...ship.basis.f };
    let maxTurnRad = 0;
    let maxTurnOnShotRad = 0;
    let shots = 0;
    for (let i = 0; i < 1800; i++) {
      const beamsBefore = g.beams.length;
      g.step(idle());
      const shot = g.beams.length > beamsBefore;
      if (shot) shots++;
      const o = g.objects[1];
      if (!o || !o.active) break;
      const cos = Math.max(-1, Math.min(1, o.basis.f.x * prevF.x + o.basis.f.y * prevF.y + o.basis.f.z * prevF.z));
      const rad = Math.acos(cos);
      maxTurnRad = Math.max(maxTurnRad, rad);
      if (shot) maxTurnOnShotRad = Math.max(maxTurnOnShotRad, rad);
      prevF = { ...o.basis.f };
    }
    expect(shots).toBeGreaterThan(0);
    expect(maxTurnRad).toBeLessThan((3 * Math.PI) / 180); // не более 3° за кадр
    expect(maxTurnOnShotRad).toBeLessThan((3 * Math.PI) / 180);
  });

  it('противник не зависает рядом: уходит на дистанцию, разворачивается и заходит снова', () => {
    const g = setupAway2();
    const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 68 }, speed: 18 });
    ship.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
    ship.hostility |= 4;
    let maxDist = 0;
    let minSpeed = Infinity;
    let closeStreak = 0;
    let maxCloseStreak = 0;
    let passes = 0;
    let wasClose = false;
    for (let i = 0; i < 2400; i++) {
      g.step(idle());
      const o = g.objects[1];
      if (!o || !o.active) break;
      const d = Math.hypot(o.pos.x, o.pos.y, o.pos.z - 60);
      maxDist = Math.max(maxDist, d);
      minSpeed = Math.min(minSpeed, o.speed);
      if (d < 8) {
        closeStreak++;
        maxCloseStreak = Math.max(maxCloseStreak, closeStreak);
        if (!wasClose) { passes++; wasClose = true; }
      } else {
        closeStreak = 0;
        if (d > 12) wasClose = false;
      }
    }
    expect(passes).toBeGreaterThanOrEqual(3); // несколько отдельных заходов
    expect(maxDist).toBeGreaterThan(15); // уходит далеко после пролёта
    expect(maxCloseStreak).toBeLessThan(240); // не кружит/не висит рядом дольше 4 секунд
    expect(minSpeed).toBeGreaterThanOrEqual(15); // не останавливается рядом с игроком
  });
});

describe('J-двигатель (быстрый перенос)', () => {
  function setupOpenSpace(): Game {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.flightSpeed = 0;
    g.player.inputSpeed = 0;
    g.player.pos = { x: 0, y: 0, z: 0 };
    g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
    // Станция и светила далеко
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
    g.celestial = g.celestial.map((b) => ({ ...b, pos: { x: 0, y: 500, z: -300 } }));
    g.spawnCounter = 100000;
    g.objects.fill(null, 1, 8);
    g.stationaryObjects = [];
    return g;
  }

  it('удержание J сдвигает игрока на 32 вперёд за кадр и очищает окружение', () => {
    const g = setupOpenSpace();
    g.objects[0]!.hostility |= 0x04;
    g.missionPhase = 1;
    const cargo = g.spawnObject(1, 4);
    cargo.kind = 'cargo';
    g.objects[2] = null;
    const z0 = g.player.pos.z;
    g.step(idle({ fastTravel: true }));
    const advance = g.player.pos.z - z0;
    expect(g.fastTravelActive).toBe(true);
    expect(advance).toBeGreaterThan(31.9);
    expect(advance).toBeLessThan(32.2);
    expect(g.objects[1]).toBeNull(); // окружение очищено (ClearNearbyShipSlots)
    expect(g.objects[0]!.hostility & 0x04).toBe(0);
    expect(g.missionPhase).toBe(0);
    // без нажатия J флаг эффекта сбрасывается
    g.step(idle());
    expect(g.fastTravelActive).toBe(false);
  });

  it('фаза появления чередуется #55/#AA: через раз SpawnCounter=1', () => {
    const g = setupOpenSpace();
    expect(g.fastSpawnPhase).toBe(0x55);
    // первый успешный шаг: #55 -> #AA (перенос=1, счётчик не ставится)
    g.spawnCounter = 5000;
    g.step(idle({ fastTravel: true }));
    expect(g.fastSpawnPhase).toBe(0xaa);
    expect(g.spawnCounter).toBe(4999); // только обычный декремент в updateSpawning
    // второй шаг: #AA -> #55 (перенос=0 -> SpawnCounter=1, в том же кадре попытка спавна)
    g.step(idle({ fastTravel: true }));
    expect(g.fastSpawnPhase).toBe(0x55);
    // счётчик дошёл до 0: в этом кадре была попытка появления
    expect(g.spawnCounter).toBe(0);
  });

  it('не работает рядом со станцией, солнцем или планетой', () => {
    const g = setupOpenSpace();
    // рядом со станцией
    g.objects[0]!.pos = { x: 0, y: 0, z: 5 };
    let z0 = g.player.pos.z;
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(false);
    expect(g.player.pos.z - z0).toBeLessThan(1);

    // рядом с солнцем
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
    const sun = g.celestial.find((b) => b.kind === 'sun')!;
    sun.pos = { x: 0, y: 0, z: 10 };
    z0 = g.player.pos.z;
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(false);
    expect(g.player.pos.z - z0).toBeLessThan(1);

    // рядом с планетой
    sun.pos = { x: 0, y: 500, z: -300 };
    const planet = g.celestial.find((b) => b.kind === 'planet')!;
    planet.pos = { x: 0, y: 0, z: 10 };
    z0 = g.player.pos.z;
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(false);
    expect(g.player.pos.z - z0).toBeLessThan(1);
  });

  it('не работает, пока в сцене есть обычный корабль (поле радара не пусто)', () => {
    const g = setupOpenSpace();
    const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z: 20 } });
    ship.hostility = 0;
    const z0 = g.player.pos.z;
    g.step(idle({ fastTravel: true }));
    expect(g.fastTravelActive).toBe(false);
    expect(g.player.pos.z - z0).toBeLessThan(1);
    expect(g.objects[1]).not.toBeNull(); // корабль не очищается
  });

  it('при удержании J ускорение длится, пока не появится новый корабль, и тогда блокируется', () => {
    const g = setupOpenSpace();
    let fastSteps = 0;
    let blockedAfterSpawn = true;
    let spawned = false;
    for (let i = 0; i < 300; i++) {
      const zBefore = g.player.pos.z;
      const hadShip = g.ordinaryShipsPresent();
      g.step(idle({ fastTravel: true }));
      const delta = g.player.pos.z - zBefore;
      if (hadShip) {
        if (delta > 1) blockedAfterSpawn = false;
      }
      if (g.fastTravelActive) fastSteps++;
      if (g.ordinaryShipsPresent()) {
        spawned = true;
        // корабль появился в сканере — следующий шаг J не должен двигать игрока на 32
        const z2 = g.player.pos.z;
        g.step(idle({ fastTravel: true }));
        if (g.player.pos.z - z2 > 1) blockedAfterSpawn = false;
        break;
      }
    }
    expect(spawned).toBe(true); // новый корабль рано или поздно появляется в радаре
    expect(fastSteps).toBeGreaterThanOrEqual(1);
    expect(blockedAfterSpawn).toBe(true);
  });
});


describe('пираты: вероятность зависит от рейтинга планеты', () => {
  function setupOut(): Game {
    const g = new Game();
    g.newGame();
    g.launchFromStation(true);
    for (let i = 0; i < 50; i++) g.step(idle());
    g.player.tunnelPhase = 0;
    g.player.controlsLocked = false;
    g.player.pos = { x: 0, y: 0, z: 60 };
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
    g.spawnCounter = 1_000_000;
    return g;
  }

  function hostileRate(gov: number, calls: number): { rate: number; shipsPerCall: number } {
    const g = setupOut();
    g.commander.government = gov;
    let hostileCalls = 0;
    let hostileShips = 0;
    for (let i = 0; i < calls; i++) {
      g.objects.fill(null, 1, 8);
      g.spawnTraffic();
      const ships = g.objects.filter((o) => o && o.kind === 'ship') as Array<{ hostility: number; faction: string }>;
      const hostile = ships.filter((o) => (o.hostility & 0x04) || o.faction === 'pirates' || o.faction === 'thargoids');
      if (hostile.length > 0) {
        hostileCalls++;
        hostileShips += hostile.length;
      }
    }
    return { rate: hostileCalls / calls, shipsPerCall: hostileShips / calls };
  }

  it('вероятность пиратской встречи монотонно падает с ростом рейтинга (правительства)', () => {
    let prev = Infinity;
    for (let gov = 0; gov <= 7; gov++) {
      const c = pirateEncounterChance(gov);
      expect(c).toBeGreaterThan(0);
      expect(c).toBeLessThanOrEqual(prev);
      prev = c;
    }
    expect(pirateEncounterChance(0)).toBeGreaterThan(pirateEncounterChance(7) * 3);
    // вероятности понижены: даже в анархии шанс за попытку не больше 0.2
    expect(pirateEncounterChance(0)).toBeLessThanOrEqual(0.2);
    // втрое меньше прежних 0.15, 0.11, 0.08, 0.055, 0.035, 0.02, 0.01, 0.005
    const old = [0.15, 0.11, 0.08, 0.055, 0.035, 0.02, 0.01, 0.005];
    for (let gov = 0; gov <= 7; gov++) {
      expect(pirateEncounterChance(gov)).toBeCloseTo(old[gov] / 3, 4);
    }
  });

  it('в системах с низким рейтингом пираты встречаются чаще, чем с высоким', () => {
    const anarchy = hostileRate(0, 1500);
    const mid = hostileRate(3, 1500);
    const high = hostileRate(7, 1500);
    expect(anarchy.rate).toBeGreaterThan(0.03);
    expect(mid.rate).toBeGreaterThan(high.rate);
    expect(anarchy.rate).toBeGreaterThan(mid.rate);
    expect(high.rate).toBeLessThan(0.02);
    expect(anarchy.shipsPerCall).toBeGreaterThan(mid.shipsPerCall);
  });

  it('в любой системе возможны и мирные встречи (при провале пиратского броска)', () => {
    let peaceful = 0;
    const g = setupOut();
    g.commander.government = 2; // вероятность пиратов 0.08 / 3
    for (let i = 0; i < 3000; i++) {
      g.objects.fill(null, 1, 8);
      g.spawnTraffic();
      if (g.objects.some((o) => o && o.kind === 'ship' && !o.pirateGroup)) peaceful++;
    }
    expect(peaceful).toBeGreaterThan(20);
  });

  it('одновременно существует только одна группа: одна матка-носитель, новая не приходит, пока она жива', () => {
    const g = setupOut();
    g.commander.government = 0;
    // пока группа не появилась, попытки идут; как только вышла матка — новых нет
    let carrier: (typeof g.objects)[number] = null;
    for (let i = 0; i < 500 && !carrier; i++) {
      g.objects.fill(null, 1, 8);
      g.spawnTraffic();
      carrier = g.objects.find((o) => !!o && o.pirateCarrier) ?? null;
    }
    expect(carrier).toBeTruthy();
    expect(carrier!.modelId).toBe(PIRATE_CARRIER_MODEL_ID);
    expect(carrier!.pirateGroup).toBe(true);
    expect(carrier!.raiderTotal).toBeGreaterThanOrEqual(2);
    expect(carrier!.raiderTotal).toBeLessThanOrEqual(6);
    expect(g.hasActivePirateGroup()).toBe(true);
    const carrierSlot = carrier!.slot;
    // много попыток подряд без очистки сцены: вторая матка/группа не приходит
    for (let i = 0; i < 600; i++) g.spawnTraffic();
    expect(g.objects.filter((o) => !!o && o.pirateCarrier).length).toBe(1);
    expect(g.objects[carrierSlot]).toBe(carrier);
    // прямой вызов spawnGroup тоже не создаёт вторую группу
    (g as unknown as { spawnGroup(): void }).spawnGroup();
    expect(g.objects.filter((o) => !!o && o.pirateCarrier).length).toBe(1);
    // после уничтожения/ухода группы новая матка может появиться
    g.objects.fill(null, 1, 8);
    expect(g.hasActivePirateGroup()).toBe(false);
    let again = 0;
    for (let i = 0; i < 800 && again === 0; i++) {
      g.spawnTraffic();
      again = g.objects.filter((o) => !!o && o.pirateCarrier).length;
    }
    expect(again).toBe(1);
  });

  it('счётчик появления срабатывает раз в ~256 кадров, а не каждые 25–70', () => {
    const g = setupOut();
    const spy = vi.spyOn(g, 'spawnTraffic').mockImplementation(() => {});
    g.spawnCounter = 0;
    const calledAt: number[] = [];
    for (let i = 1; i <= 600; i++) {
      g.step(idle());
      if (spy.mock.calls.length > calledAt.length) calledAt.push(i);
    }
    spy.mockRestore();
    expect(calledAt.length).toBeGreaterThanOrEqual(2);
    expect(calledAt[0]).toBe(256);
    expect(calledAt[1]).toBe(512);
  });
});
