import { describe, expect, it } from 'vitest';
import {
  Game,
  BEAM_LASER_DURATION,
  BEAM_LASER_TICK_FRAMES,
  BEAM_LASER_TICK_POWER,
  PULSE_LASER_DURATION,
  dot,
  sub,
  type InputFrame,
  type SpaceObject,
} from '../src/core/game';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function setupFlight(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(true);
  for (let i = 0; i < 47; i++) g.step(idle());
  g.objects.fill(null, 1, 8);
  g.objects[0]!.pos = { x: 0, y: 0, z: -100 };
  g.player.pos = { x: 0, y: 0, z: 0 };
  g.player.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: 1 } };
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.player.laserHeat = 0;
  g.spawnCounter = 100000;
  return g;
}

function addTarget(g: Game, z = 8, energy = 400): SpaceObject {
  const ship = g.spawnObject(1, 16, { pos: { x: 0, y: 0, z }, speed: 0 });
  ship.basis = { r: { x: 1, y: 0, z: 0 }, d: { x: 0, y: 1, z: 0 }, f: { x: 0, y: 0, z: -1 } };
  ship.energy = energy;
  ship.maxEnergy = energy;
  ship.hostility |= 4;
  ship.laserTimer = 99999;
  return ship;
}

describe('лазеры: импульсный и лучевой', () => {
  it('импульсный лазер стреляет по очереди слева и справа, с коротким лучом и сполохами', () => {
    const g = setupFlight();
    addTarget(g, 6);
    const vb = g.getViewBasis();

    g.step(idle({ fire: true }));
    const b1 = g.beams.find((b) => b.kind === 'pulse');
    expect(b1).toBeTruthy();
    expect(b1!.side).toBe(-1);
    expect(b1!.duration).toBe(PULSE_LASER_DURATION);
    expect(b1!.impact).toBe(true);
    const off1 = dot(sub(b1!.from, g.player.pos), vb.r);
    expect(off1).toBeLessThan(-0.05);

    g.player.laserHeat = 0;
    g.beams = [];
    g.step(idle({ fire: true }));
    const b2 = g.beams.find((b) => b.kind === 'pulse');
    expect(b2).toBeTruthy();
    expect(b2!.side).toBe(1);
    const off2 = dot(sub(b2!.from, g.player.pos), vb.r);
    expect(off2).toBeGreaterThan(0.05);
    expect(off2).toBeCloseTo(-off1, 6);

    // заряд импульсного лазера не менялся: 15 урона
    expect(g.objects[1]!.energy).toBe(400 - 15 - 15);
  });

  it('лучевой лазер (тип 2): мощный луч по центру, держится 2 секунды и бьёт тиками', () => {
    const g = setupFlight();
    g.commander.lasers = [2, 0, 0, 0];
    const ship = addTarget(g, 8);
    const startEnergy = ship.energy;

    g.step(idle({ fire: true }));
    expect(g.playerBeam).toBeTruthy();
    const beam = g.beams.find((b) => b.kind === 'beam');
    expect(beam).toBeTruthy();
    expect(beam!.duration).toBe(BEAM_LASER_DURATION);
    expect(beam!.side).toBe(0);
    expect(beam!.targetSlot).toBe(1);
    const vb = g.getViewBasis();
    expect(Math.abs(dot(sub(beam!.from, g.player.pos), vb.r))).toBeLessThan(1e-9);
    // первый тик урона сразу
    expect(ship.energy).toBe(startEnergy - BEAM_LASER_TICK_POWER);

    // урон идёт тиками, а луч ведётся за целью
    ship.pos = { x: 0.5, y: 0.1, z: 8 };
    for (let i = 0; i < BEAM_LASER_TICK_FRAMES; i++) {
      ship.pos = { x: 0.5, y: 0.1, z: 8 };
      g.step(idle());
    }
    expect(ship.energy).toBe(startEnergy - BEAM_LASER_TICK_POWER * 2);
    expect(beam!.to.x).toBeCloseTo(0.5, 6);
    expect(beam!.to.z).toBeCloseTo(8, 6);
    expect(g.beams.some((b) => b.kind === 'beam')).toBe(true);
    // в это время выбиваются осколки
    expect(g.fragments.length).toBeGreaterThan(0);

    // повторное нажатие во время луча не создаёт второй луч
    g.player.laserHeat = 0;
    g.step(idle({ fire: true }));
    expect(g.beams.filter((b) => b.kind === 'beam').length).toBe(1);

    // через 2 секунды луч гаснет
    for (let i = 0; i < BEAM_LASER_DURATION; i++) {
      ship.pos = { x: 0.5, y: 0.1, z: 8 };
      g.step(idle());
    }
    expect(g.playerBeam).toBeNull();
    expect(g.beams.some((b) => b.kind === 'beam')).toBe(false);
  });

  it('супер лазер тоже стреляет непрерывным лучом', () => {
    const g = setupFlight();
    g.commander.lasers = [0x42, 0, 0, 0];
    addTarget(g, 8);
    g.step(idle({ fire: true }));
    expect(g.playerBeam).toBeTruthy();
    expect(g.beams.some((b) => b.kind === 'beam')).toBe(true);
  });

  it('попадание выбивает несколько осколков: они отлетают и исчезают', () => {
    const g = setupFlight();
    const ship = addTarget(g, 6);
    g.step(idle({ fire: true }));
    expect(g.fragments.length).toBeGreaterThanOrEqual(5);
    const first = g.fragments[0];
    const p0 = { ...first.pos };
    const vel = { ...first.vel };
    expect(Math.hypot(vel.x, vel.y, vel.z)).toBeGreaterThan(0);

    ship.pos = { x: 0, y: 0, z: 6 };
    g.step(idle());
    const moved = g.fragments.find((f) => f === first) ?? first;
    expect(Math.hypot(moved.pos.x - p0.x, moved.pos.y - p0.y, moved.pos.z - p0.z)).toBeGreaterThan(0);

    for (let i = 0; i < 60; i++) g.step(idle());
    expect(g.fragments.length).toBe(0);
  });

  it('лучевой лазер по центру и в боковом виде', () => {
    const g = setupFlight();
    g.commander.lasers = [2, 2, 2, 2];
    g.setView(2); // левый борт
    g.step(idle({ fire: true }));
    const beam = g.beams.find((b) => b.kind === 'beam')!;
    const vb = g.getViewBasis();
    expect(Math.abs(dot(sub(beam.from, g.player.pos), vb.r))).toBeLessThan(0.01);
    expect(beam.duration).toBe(BEAM_LASER_DURATION);
  });

  it('луч отменяется при открытии оверлея, стыковке и прыжке', () => {
    const g = setupFlight();
    g.commander.lasers = [2, 0, 0, 0];
    addTarget(g, 8);
    g.step(idle({ fire: true }));
    expect(g.playerBeam).toBeTruthy();
    g.openOverlay('chart');
    g.step(idle());
    expect(g.playerBeam).toBeNull();
    expect(g.beams.some((b) => b.kind === 'beam')).toBe(false);

    g.closeOverlay();
    g.player.laserHeat = 0;
    g.step(idle({ fire: true }));
    expect(g.playerBeam).toBeTruthy();
    // Цель прыжка — соседняя система с достаточным топливом.
    g.targetSeed = [...g.commander.systemSeed];
    g.targetSeed[3] = (g.targetSeed[3] + 1) & 0xff;
    g.targetSeed[1] = (g.targetSeed[1] + 1) & 0xff;
    g.commander.fuel = 70;
    g.startJump();
    expect(g.player.jumpFrames).toBeGreaterThan(0);
    expect(g.playerBeam).toBeNull();

    g.player.jumpFrames = 0;
    g.player.laserHeat = 0;
    g.beams = [];
    g.step(idle({ fire: true }));
    g.dockWithStation();
    expect(g.playerBeam).toBeNull();
  });

  it('луч не бьёт по цели, ушедшей за спину (вне текущего вида)', () => {
    const g = setupFlight();
    g.commander.lasers = [2, 0, 0, 0];
    const ship = addTarget(g, 8);
    g.step(idle({ fire: true }));
    const e0 = ship.energy;
    // Переключаемся на задний вид: цель впереди оказывается за камерой.
    g.setView(1);
    for (let i = 0; i < BEAM_LASER_TICK_FRAMES * 2; i++) {
      ship.pos = { x: 0, y: 0, z: 8 };
      g.step(idle());
    }
    expect(ship.energy).toBe(e0);
    // Луч к этому моменту уже потерял цель (ушла за камеру) и идёт свободно,
    // не нанося урона даже после возврата в передний вид.
    expect(g.playerBeam).toBeTruthy();
    expect(g.playerBeam!.targetSlot).toBe(-1);
    g.setView(0);
    const e1 = ship.energy;
    for (let i = 0; i < BEAM_LASER_TICK_FRAMES * 2; i++) {
      ship.pos = { x: 0, y: 0, z: 8 };
      g.step(idle());
    }
    expect(ship.energy).toBe(e1);
  });
});
