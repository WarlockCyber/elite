import { describe, expect, it, vi } from 'vitest';
import {
  Game,
  HYPER_ARRIVAL_MAX_DISTANCE,
  HYPER_ARRIVAL_MIN_DISTANCE,
  STATION_GATE_DISTANCE,
  STATION_PORT_OFFSET,
  STATION_TRAFFIC_RADIUS,
  TRAFFIC_JUMP_IN_MAX_DISTANCE,
  TRAFFIC_JUMP_IN_MIN_DISTANCE,
  TRAFFIC_DOCK_FRAMES,
  TRAFFIC_LAUNCH_FRAMES,
  stationApproachTarget,
  stationGatePoint,
  stationPortPoint,
  stationTrafficConfig,
  type InputFrame,
} from '../src/core/game';
import { identityBasis, dot, sub, len, scale, add, norm, type Vec3 } from '../src/core/game';
import { economyName, economyWealth, generateGalaxy, fuelCostBetween } from '../src/core/galaxy';
import { warpScale } from '../src/render/warpAnim';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function setupFlight(economy?: number): Game {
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
  if (economy !== undefined) g.currentSystem.economy = economy;
  g.spawnCounter = 1_000_000;
  // Длинные прогоны трафика: не даём таймеру войны прервать полёт окном битвы.
  g.war.nextBattleTimer = 1_000_000_000;
  return g;
}

describe('экономика и объём трафика', () => {
  it('названия экономики соответствуют оригиналу, богатство классифицируется', () => {
    expect(economyName(0)).toBe('Богатая промышленная');
    expect(economyName(2)).toBe('Бедная промышленная');
    expect(economyName(4)).toBe('Преимущественно сельскохозяйственная');
    expect(economyName(5)).toBe('Богатая сельскохозяйственная');
    expect(economyName(7)).toBe('Бедная сельскохозяйственная');
    expect(economyWealth(0)).toBe(2);
    expect(economyWealth(5)).toBe(2);
    expect(economyWealth(1)).toBe(1);
    expect(economyWealth(4)).toBe(1);
    expect(economyWealth(2)).toBe(0);
    expect(economyWealth(7)).toBe(0);
  });

  it('чем богаче планета, тем больше и чаще трафик у станции', () => {
    const rich = stationTrafficConfig(0);
    const richAgri = stationTrafficConfig(5);
    const avg = stationTrafficConfig(1);
    const poor = stationTrafficConfig(2);
    const poorAgri = stationTrafficConfig(7);
    expect(rich).toEqual(richAgri);
    expect(poor).toEqual(poorAgri);
    expect(rich.maxShips).toBeGreaterThan(avg.maxShips);
    expect(avg.maxShips).toBeGreaterThan(poor.maxShips);
    expect(rich.interval).toBeLessThan(avg.interval);
    expect(avg.interval).toBeLessThan(poor.interval);
  });
});

describe('гражданский трафик станции', () => {
  it('входящий корабль выходит из прыжка, подлетает, садится и исчезает', () => {
    const g = setupFlight(0); // богатая система — трафик активен
    g.objects.fill(null, 1, 8);
    const ship = g.spawnStationTraffic(true)!;
    expect(ship).toBeTruthy();
    expect(ship.kind).toBe('ship');
    expect(ship.stationTraffic).toBe('inbound');
    expect(ship.trafficStage).toBe('jumpin');
    expect(ship.jumpAnim).toBeTruthy();
    expect(ship.jumpAnim!.dir).toBe('in');
    expect(['hyper', 'j']).toContain(ship.jumpAnim!.kind);
    expect(ship.hostility).toBe(0);
    expect((ship.hostility & 4) === 0).toBe(true);
    const slot = ship.slot;
    // во время анимации входа корабль не движется
    const pos0 = { ...ship.pos };
    for (let i = 0; i < ship.jumpAnim!.duration - 1; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    expect(g.objects[slot]!.pos).toEqual(pos0);
    expect(g.objects[slot]!.jumpAnim).toBeTruthy();
    // после анимации — этап подлёта
    g.step(idle());
    expect(g.objects[slot]!.jumpAnim).toBeUndefined();
    expect(g.objects[slot]!.trafficStage).toBe('approach');
    const stages = new Set<string>(['jumpin', 'approach']);
    let removed = false;
    for (let i = 0; i < 5000; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
      const o = g.objects[slot];
      if (!o) { removed = true; break; }
      if (o.trafficStage) stages.add(o.trafficStage);
    }
    expect(stages.has('dock')).toBe(true);
    expect(removed).toBe(true);
  });

  it('входящий корабль выходит из прыжка далеко от станции — как игрок (1200–3000), а не рядом с ней', () => {
    const g = setupFlight(0);
    const station = g.objects[0]!;
    for (let i = 0; i < 12; i++) {
      g.objects.fill(null, 1, 8);
      const ship = g.spawnStationTraffic(true)!;
      expect(ship.stationTraffic).toBe('inbound');
      expect(ship.trafficStage).toBe('jumpin');
      expect(ship.jumpAnim?.dir).toBe('in');
      const d = len(sub(ship.pos, station.pos));
      expect(d).toBeGreaterThanOrEqual(TRAFFIC_JUMP_IN_MIN_DISTANCE - 0.01);
      expect(d).toBeLessThanOrEqual(TRAFFIC_JUMP_IN_MAX_DISTANCE + 0.01);
      expect(d).toBeGreaterThan(STATION_TRAFFIC_RADIUS * 10);
      // не появляется внутри тел системы и шахтных астероидов
      for (const b of g.celestial) {
        expect(len(sub(ship.pos, b.pos))).toBeGreaterThan(b.radius * 2.5 + 3.9);
      }
      for (const a of g.stationaryObjects) {
        expect(len(sub(ship.pos, a.pos))).toBeGreaterThan(a.radius + 2);
      }
    }
    // Диапазон совпадает с выходом игрока из гиперпрыжка.
    expect(TRAFFIC_JUMP_IN_MIN_DISTANCE).toBe(HYPER_ARRIVAL_MIN_DISTANCE);
    expect(TRAFFIC_JUMP_IN_MAX_DISTANCE).toBe(HYPER_ARRIVAL_MAX_DISTANCE);
  });

  it('входящий корабль с дальнего выхода из прыжка долетает до станции (не исчезает в пути)', () => {
    const g = setupFlight(0);
    g.objects.fill(null, 1, 8);
    const station = g.objects[0]!;
    const ship = g.spawnStationTraffic(true)!;
    const slot = ship.slot;
    const duration = ship.jumpAnim!.duration;
    for (let i = 0; i < duration + 1; i++) {
      g.player.pos = { x: 0, y: 0, z: 0 };
      g.step(idle());
    }
    let docked = false;
    let removed = false;
    let maxSpeed = 0;
    for (let i = 0; i < 5000; i++) {
      g.player.pos = { x: 0, y: 0, z: 0 };
      g.step(idle());
      const o = g.objects[slot];
      if (!o) { removed = true; break; }
      maxSpeed = Math.max(maxSpeed, o.speed);
      if (o.trafficStage === 'dock') docked = true;
    }
    expect(docked).toBe(true);
    expect(removed).toBe(true);
    // вдали корабль разгоняется на крейсерском ходу, затем тормозит у порта
    expect(maxSpeed).toBeGreaterThan(100);
    expect(len(sub(g.player.pos, station.pos))).toBeLessThan(10);
  });

  it('входящий корабль замедляется при подлёте к станции', () => {
    const g = setupFlight(0);
    g.objects.fill(null, 1, 8);
    const station = g.objects[0]!;
    const port = {
      x: station.pos.x + station.basis.f.x * (station.radius + 0.35),
      y: station.pos.y + station.basis.f.y * (station.radius + 0.35),
      z: station.pos.z + station.basis.f.z * (station.radius + 0.35),
    };
    const ship = g.spawnStationTraffic(true)!;
    const slot = ship.slot;
    const duration = ship.jumpAnim!.duration;
    // пропускаем анимацию входа
    for (let i = 0; i < duration + 1; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    expect(g.objects[slot]!.trafficStage).toBe('approach');
    let maxSpeed = 0;
    let speedNearPort = Infinity;
    let startSpeed = g.objects[slot]!.speed;
    let docked = false;
    for (let i = 0; i < 5000; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
      const o = g.objects[slot];
      if (!o) break;
      if (o.trafficStage === 'approach') {
        maxSpeed = Math.max(maxSpeed, o.speed);
        const d = Math.hypot(o.pos.x - port.x, o.pos.y - port.y, o.pos.z - port.z);
        if (d < 2.0) speedNearPort = Math.min(speedNearPort, o.speed);
      }
      if (o.trafficStage === 'dock') docked = true;
    }
    expect(docked).toBe(true);
    expect(startSpeed).toBeLessThanOrEqual(22);
    expect(maxSpeed).toBeGreaterThan(12);
    // у самого порта скорость в разы ниже крейсерской
    expect(speedNearPort).toBeLessThan(maxSpeed * 0.5);
    expect(speedNearPort).toBeLessThanOrEqual(4.5);
  });

  it('уходящий корабль выходит из станции, улетает и уходит в прыжок с анимацией', () => {
    const g = setupFlight(0);
    g.objects.fill(null, 1, 8);
    const station = g.objects[0]!;
    const ship = g.spawnStationTraffic(false)!;
    expect(ship.stationTraffic).toBe('outbound');
    expect(ship.trafficStage).toBe('launch');
    expect(ship.trafficTimer).toBe(TRAFFIC_LAUNCH_FRAMES);
    expect(ship.jumpAnim).toBeUndefined();
    const slot = ship.slot;
    const stages = new Set<string>(['launch']);
    let sawOutAnim = false;
    let animKind = '';
    let removed = false;
    const dist0 = Math.hypot(ship.pos.x - station.pos.x, ship.pos.y - station.pos.y, ship.pos.z - station.pos.z);
    let maxDist = dist0;
    for (let i = 0; i < 1800; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
      const o = g.objects[slot];
      if (!o) { removed = true; break; }
      if (o.trafficStage) stages.add(o.trafficStage);
      if (o.jumpAnim && o.jumpAnim.dir === 'out') {
        sawOutAnim = true;
        animKind = o.jumpAnim.kind;
      }
      maxDist = Math.max(maxDist, Math.hypot(o.pos.x - station.pos.x, o.pos.y - station.pos.y, o.pos.z - station.pos.z));
    }
    expect(stages.has('depart')).toBe(true);
    expect(stages.has('jumpout')).toBe(true);
    expect(sawOutAnim).toBe(true);
    expect(['hyper', 'j']).toContain(animKind);
    // после старта корабль заметно удалился от станции
    expect(maxDist).toBeGreaterThan(15);
    expect(removed).toBe(true);
  });

  it('богатая система порождает больше трафика, чем бедная', () => {
    const run = (economy: number): number => {
      const g = setupFlight(economy);
      g.objects.fill(null, 1, 8);
      g.stationTrafficTimer = 0;
      let spawned = 0;
      const orig = g.spawnStationTraffic.bind(g);
      const spy = vi.spyOn(g, 'spawnStationTraffic').mockImplementation((...args: unknown[]) => {
        const res = (orig as (...a: unknown[]) => ReturnType<typeof orig>)(...args);
        if (res) spawned++;
        return res;
      });
      for (let i = 0; i < 2400; i++) {
        g.step(idle());
        g.player.pos = { x: 0, y: 0, z: 0 };
      }
      spy.mockRestore();
      return spawned;
    };
    const rich = run(0);
    const avg = run(1);
    const poor = run(2);
    expect(rich).toBeGreaterThan(avg);
    expect(avg).toBeGreaterThan(poor);
    expect(rich).toBeGreaterThanOrEqual(poor * 2);
  });

  it('трафик не появляется, если игрок далеко от станции', () => {
    const g = setupFlight(0);
    g.objects[0]!.pos = { x: 0, y: 0, z: 0 };
    g.player.pos = { x: 0, y: 0, z: STATION_TRAFFIC_RADIUS + 30 };
    g.stationTrafficTimer = 0;
    for (let i = 0; i < 1000; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: STATION_TRAFFIC_RADIUS + 30 };
    }
    expect(g.objects.filter((o) => o && o.stationTraffic).length).toBe(0);
  });
});

describe('вход на станцию только через шлюз', () => {
  it('станция задаёт порт и точку выравнивания на оси стыковки', () => {
    const pos = { x: 0, y: 0, z: 5 };
    const axis = norm({ x: 0, y: 0, z: -1 });
    const radius = 0.884;
    const port = stationPortPoint(pos, axis, radius);
    const gate = stationGatePoint(pos, axis, radius);
    expect(port.z).toBeCloseTo(5 - radius - STATION_PORT_OFFSET, 6);
    expect(gate.z).toBeCloseTo(port.z - STATION_GATE_DISTANCE, 6);
    expect(gate.x).toBeCloseTo(pos.x, 6);
    expect(gate.y).toBeCloseTo(pos.y, 6);
  });

  it('корабль сзади получает обходную точку сбоку, а спереди — прямо к воротам', () => {
    const pos = { x: 0, y: 0, z: 5 };
    const axis = norm({ x: 0, y: 0, z: -1 });
    const radius = 0.884;
    const front = add(pos, add(scale(axis, 20), { x: 2, y: 0, z: 0 }));
    const frontRoute = stationApproachTarget(pos, axis, radius, front);
    expect(frontRoute.direct).toBe(true);
    expect(frontRoute.target.x).toBeCloseTo(pos.x, 6);
    expect(frontRoute.target.y).toBeCloseTo(pos.y, 6);
    const behind = add(pos, scale(axis, -20));
    const behindRoute = stationApproachTarget(pos, axis, radius, behind);
    expect(behindRoute.direct).toBe(false);
    // обходная точка сбоку от станции: вне корпуса, на боковом удалении
    const rel = sub(behindRoute.target, pos);
    expect(dot(rel, axis)).toBeCloseTo(0, 6);
    expect(Math.hypot(rel.x, rel.y, rel.z)).toBeGreaterThan(radius + 1);
  });

  it('прилетевший сзади корабль облетает станцию, не задевая корпус, и садится через порт', () => {
    const g = setupFlight(0);
    g.stationTrafficTimer = 1_000_000;
    g.objects.fill(null, 1, 8);
    const station = g.objects[0]!;
    const axis = station.basis.f;
    const radius = station.radius;
    const port = stationPortPoint(station.pos, axis, radius);
    const cases: Vec3[] = [
      add(station.pos, scale(axis, -20)), // точно сзади по оси
      add(station.pos, { x: radius + 3, y: 0, z: 0 }), // сбоку
      add(station.pos, add(scale(axis, -12), scale({ x: 1, y: 0, z: 0 }, 8))), // сзади-сбоку
      add(station.pos, add(scale(axis, 18), scale({ x: 1, y: 0, z: 0 }, 5))), // спереди-сбоку
    ];
    for (const start of cases) {
      g.objects.fill(null, 1, 8);
      const shipObj = g.spawnStationTraffic(true)!;
      const slot = shipObj.slot;
      shipObj.pos = { ...start };
      shipObj.basis = identityBasis();
      shipObj.jumpAnim = undefined;
      shipObj.trafficStage = 'approach';
      shipObj.trafficTimer = undefined;
      shipObj.speed = 18;
      let minCenterDist = Infinity;
      let docked = false;
      let dockPos: Vec3 | null = null;
      let minFinalDot = 1;
      let removed = false;
      for (let i = 0; i < 4000; i++) {
        g.step(idle());
        g.player.pos = { x: 0, y: 0, z: 0 };
        const o = g.objects[slot];
        if (!o) { removed = true; break; }
        // в этапе dock корабль уже у порта и втягивается в тоннель — это не полёт сквозь корпус
        if (o.trafficStage !== 'dock') {
          minCenterDist = Math.min(minCenterDist, len(sub(o.pos, station.pos)));
        }
        if (o.trafficStage === 'dock' && !docked) {
          docked = true;
          dockPos = { ...o.pos };
        }
        if (o.trafficStage === 'approach') {
          const dPort = len(sub(port, o.pos));
          if (dPort < 1.5) {
            minFinalDot = Math.min(minFinalDot, dot(o.basis.f, axis));
          }
        }
      }
      expect(docked).toBe(true);
      expect(removed).toBe(true);
      // корпус станции ни разу не пересечён (кроме финальной точки входа у порта)
      expect(minCenterDist).toBeGreaterThan(radius + 0.2);
      // посадка происходит в точке порта на передней грани (+axis), а не сбоку/сзади
      expect(dockPos).toBeTruthy();
      const relDock = sub(dockPos!, station.pos);
      const along = dot(relDock, axis);
      const lateral = sub(relDock, scale(axis, along));
      // посадка начинается у порта (допустимо небольшое втягивание в тоннель)
      expect(along).toBeGreaterThan(radius + STATION_PORT_OFFSET - 0.12);
      expect(along).toBeLessThanOrEqual(radius + STATION_PORT_OFFSET + 0.01);
      expect(len(lateral)).toBeLessThan(0.02);
      // перед входом в шлюз нос смотрит на станцию (вдоль -axis)
      expect(minFinalDot).toBeLessThan(-0.85);
    }
  });
});

describe('корабли не появляются из ниоткуда', () => {
  it('глубокий космос: встречный корабль выходит из прыжка перед началом полёта', () => {
    const g = setupFlight(0);
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 }; // вне радиуса трафика у станции
    g.objects.fill(null, 1, 8);
    g.player.pos = { x: 0, y: 0, z: 0 };
    let ship = null as ReturnType<typeof g.spawnObject> | null;
    for (let i = 0; i < 200 && !ship; i++) {
      g.objects.fill(null, 1, 8);
      g.spawnTraffic();
      ship = (g.objects.find((o) => o && o.kind === 'ship') ?? null) as ReturnType<typeof g.spawnObject> | null;
    }
    expect(ship).toBeTruthy();
    expect(ship!.jumpAnim).toBeTruthy();
    expect(ship!.jumpAnim!.dir).toBe('in');
    expect(['hyper', 'j']).toContain(ship!.jumpAnim!.kind);
    const slot = ship!.slot;
    const pos0 = { ...ship!.pos };
    const duration = ship!.jumpAnim!.duration;
    // пока идёт анимация входа, корабль не движется и не стреляет
    g.step(idle());
    g.player.pos = { x: 0, y: 0, z: 0 };
    expect(g.objects[slot]!.pos).toEqual(pos0);
    for (let i = 0; i < duration + 2 && g.objects[slot]; i++) {
      g.step(idle());
      g.player.pos = { x: 0, y: 0, z: 0 };
    }
    if (g.objects[slot]) expect(g.objects[slot]!.jumpAnim).toBeUndefined();
  });

  it('масштаб и свечение анимаций перехода (warpScale)', () => {
    // hyper in: из точки вырастает до целого
    const hinStart = warpScale({ jumpAnim: { kind: 'hyper', dir: 'in', elapsed: 0, duration: 40 } });
    const hinMid = warpScale({ jumpAnim: { kind: 'hyper', dir: 'in', elapsed: 20, duration: 40 } });
    const hinEnd = warpScale({ jumpAnim: { kind: 'hyper', dir: 'in', elapsed: 40, duration: 40 } });
    expect(hinStart.sx).toBeLessThan(0.1);
    expect(hinMid.sx).toBeGreaterThan(hinStart.sx);
    expect(hinMid.sx).toBeLessThan(hinEnd.sx);
    expect(hinEnd.sx).toBeCloseTo(1, 3);
    expect(hinMid.glow).toBeGreaterThan(0);
    // hyper out: сжимается в точку
    const houtEnd = warpScale({ jumpAnim: { kind: 'hyper', dir: 'out', elapsed: 40, duration: 40 } });
    expect(houtEnd.sx).toBeLessThan(0.1);
    // J out: вытягивается вдоль курса и сужается
    const jout = warpScale({ jumpAnim: { kind: 'j', dir: 'out', elapsed: 30, duration: 40 } });
    expect(jout.sz).toBeGreaterThan(2);
    expect(jout.sx).toBeLessThan(0.7);
    const jin = warpScale({ jumpAnim: { kind: 'j', dir: 'in', elapsed: 0, duration: 40 } });
    expect(jin.sz).toBeGreaterThan(2);
    // launch/dock станции
    const launchStart = warpScale({ trafficStage: 'launch', trafficTimer: TRAFFIC_LAUNCH_FRAMES });
    const launchEnd = warpScale({ trafficStage: 'launch', trafficTimer: 0 });
    expect(launchStart.sx).toBeLessThan(0.2);
    expect(launchEnd.sx).toBeCloseTo(1, 3);
    const dockStart = warpScale({ trafficStage: 'dock', trafficTimer: TRAFFIC_DOCK_FRAMES });
    const dockEnd = warpScale({ trafficStage: 'dock', trafficTimer: 0 });
    expect(dockStart.sx).toBeGreaterThan(0.8);
    expect(dockEnd.sx).toBeLessThan(0.1);
    // без анимации — обычный масштаб
    expect(warpScale({}).sx).toBe(1);
  });
});

describe('анимации J-режима и гиперпрыжка игрока', () => {
  it('вход и выход из J-режима сопровождаются эффектом', () => {
    const g = setupFlight(0);
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
    g.celestial = g.celestial.map((b) => ({ ...b, pos: { x: 0, y: 500, z: -300 } }));
    g.objects.fill(null, 1, 8);
    expect(g.player.jActive).toBe(false);
    g.step(idle({ fastTravel: true }));
    expect(g.player.jActive).toBe(true);
    expect(g.player.warpFx).toBeTruthy();
    expect(g.player.warpFx!.kind).toBe('j');
    expect(g.player.warpFx!.dir).toBe('in');
    // повторный шаг J не перезапускает эффект входа
    const elapsed = g.player.warpFx!.elapsed;
    g.step(idle({ fastTravel: true }));
    expect(g.player.warpFx!.dir).toBe('in');
    expect(g.player.warpFx!.elapsed).toBeGreaterThan(elapsed);
    // отпустили J — эффект выхода
    g.step(idle());
    expect(g.player.jActive).toBe(false);
    expect(g.player.warpFx).toBeTruthy();
    expect(g.player.warpFx!.dir).toBe('out');
    // эффект заканчивается и исчезает
    for (let i = 0; i < 60; i++) g.step(idle());
    expect(g.player.warpFx).toBeNull();
  });

  it('выход в J-режим у станции запрещён и не выдаёт эффект входа', () => {
    const g = setupFlight(0);
    expect(g.player.tunnelPhase).toBe(0);
    g.step(idle({ fastTravel: true }));
    expect(g.player.jActive).toBe(false);
    expect(g.player.warpFx).toBeNull();
  });

  it('гиперпрыжок даёт эффект выхода и по прибытии — эффект входа', () => {
    const g = setupFlight(0);
    g.objects[0]!.pos = { x: 0, y: 0, z: -200 };
    const systems = generateGalaxy(g.galaxySeed);
    const cur = g.commander.systemSeed;
    const target = systems.find((s) => {
      const c = fuelCostBetween(cur[3], cur[1], s.x, s.y);
      return c > 0 && c <= 60;
    })!;
    g.targetSeed = [...target.seed];
    g.targetName = target.name;
    g.startJump();
    expect(g.player.warpFx).toBeTruthy();
    expect(g.player.warpFx!.kind).toBe('hyper');
    expect(g.player.warpFx!.dir).toBe('out');
    for (let i = 0; i < 200; i++) g.step(idle());
    expect(g.player.warpFx).toBeTruthy();
    expect(g.player.warpFx!.kind).toBe('hyper');
    expect(g.player.warpFx!.dir).toBe('in');
  });
});
