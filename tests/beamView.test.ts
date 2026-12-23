import { describe, expect, it } from 'vitest';
import {
  Game,
  identityBasis,
  vecToWorld,
  add,
  PULSE_MOUNT_OFFSET,
  PULSE_MOUNT_DOWN,
  PULSE_MUZZLE_FORWARD,
  type InputFrame,
  type Vec3,
} from '../src/core/game';
import {
  convexHull2D,
  makeCamera,
  playerShipSilhouette,
  project2D,
} from '../src/render/scene2d';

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
  g.player.basis = identityBasis();
  g.player.flightSpeed = 0;
  g.player.inputSpeed = 0;
  g.player.inputYaw = 0;
  g.player.inputPitch = 0;
  g.player.flightYaw = 0;
  g.player.flightPitch = 0;
  g.player.laserHeat = 0;
  g.player.laserMountIndex = 0;
  g.spawnCounter = 100000;
  return g;
}

function expectVec(actual: Vec3, expected: Vec3): void {
  expect(actual.x).toBeCloseTo(expected.x, 5);
  expect(actual.y).toBeCloseTo(expected.y, 5);
  expect(actual.z).toBeCloseTo(expected.z, 5);
}

/** Точка внутри выпуклого многоугольника (лучевой тест). */
function pointInPolygon(pt: { x: number; y: number }, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    const intersect = (a.y > pt.y) !== (b.y > pt.y)
      && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

describe('вид 5 (третье лицо): вылет лазера и перекрытие корпусом', () => {
  it('импульсный лазер в виде 5 вылетает из носа в осях корабля, а не наклонённой камеры', () => {
    const g = setupFlight();
    g.setView(4);
    const before = { ...g.player.pos };

    g.step(idle({ fire: true }));
    const b1 = g.beams.find((b) => b.kind === 'pulse');
    expect(b1).toBeTruthy();
    expect(b1!.side).toBe(-1);
    expectVec(b1!.from, {
      x: before.x - PULSE_MOUNT_OFFSET,
      y: before.y + PULSE_MOUNT_DOWN,
      z: before.z + PULSE_MUZZLE_FORWARD,
    });

    const before2 = { ...g.player.pos };
    g.player.laserHeat = 0;
    g.beams = [];
    g.step(idle({ fire: true }));
    const b2 = g.beams.find((b) => b.kind === 'pulse');
    expect(b2).toBeTruthy();
    expect(b2!.side).toBe(1);
    expectVec(b2!.from, {
      x: before2.x + PULSE_MOUNT_OFFSET,
      y: before2.y + PULSE_MOUNT_DOWN,
      z: before2.z + PULSE_MUZZLE_FORWARD,
    });
  });

  it('непрерывный луч в виде 5 выходит из носа и держится на нём', () => {
    const g = setupFlight();
    g.commander.lasers = [2, 0, 0, 0];
    g.setView(4);
    const before = { ...g.player.pos };

    g.step(idle({ fire: true }));
    const beam = g.beams.find((b) => b.kind === 'beam');
    expect(beam).toBeTruthy();
    expect(g.playerBeam?.mountIndex).toBe(-1);
    expectVec(beam!.from, {
      x: before.x,
      y: before.y + PULSE_MOUNT_DOWN,
      z: before.z + PULSE_MUZZLE_FORWARD,
    });

    for (let i = 0; i < 4; i++) {
      const pre = { ...g.player.pos };
      g.step(idle());
      expectVec(beam!.from, {
        x: pre.x,
        y: pre.y + PULSE_MOUNT_DOWN,
        z: pre.z + PULSE_MUZZLE_FORWARD,
      });
    }
  });

  it('силуэт корабля игрока в виде 5 накрывает центр корпуса, но не точку вылета луча', () => {
    const g = setupFlight();
    // В первом лице силуэт не нужен — корабль игрока там не рисуется.
    g.setView(0);
    expect(playerShipSilhouette(g, makeCamera(g, 1280, 800))).toEqual([]);

    g.setView(4);
    const cam = makeCamera(g, 1280, 800);
    const hull = playerShipSilhouette(g, cam);
    expect(hull.length).toBeGreaterThanOrEqual(3);
    // Оболочка выпуклая: все повороты в одну сторону.
    let sign = 0;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length], c = hull[(i + 2) % hull.length];
      const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cr) > 1e-6) {
        if (sign === 0) sign = Math.sign(cr);
        else expect(Math.sign(cr)).toBe(sign);
      }
    }
    // Центр корабля (корпус) внутри силуэта.
    const center2d = project2D(cam, g.player.pos);
    expect(center2d.visible).toBe(true);
    expect(pointInPolygon(center2d, hull)).toBe(true);
    // Точка вылета луча (нос, в осях корабля) — вне силуэта корпуса.
    const muzzleWorld = add(g.player.pos, vecToWorld(g.player.basis, {
      x: -PULSE_MOUNT_OFFSET,
      y: PULSE_MOUNT_DOWN,
      z: PULSE_MUZZLE_FORWARD,
    }));
    const muzzle2d = project2D(cam, muzzleWorld);
    expect(muzzle2d.visible).toBe(true);
    expect(pointInPolygon(muzzle2d, hull)).toBe(false);
  });

  it('convexHull2D отбрасывает внутренние точки и строит оболочку квадрата', () => {
    const hull = convexHull2D([
      { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 },
      { x: 2, y: 2 }, { x: 1, y: 3 }, { x: 2, y: 0 },
    ]);
    expect(hull.length).toBe(4);
    expect(new Set(hull.map((p) => `${p.x},${p.y}`))).toEqual(new Set(['0,0', '4,0', '4,4', '0,4']));
    expect(convexHull2D([{ x: 0, y: 0 }, { x: 1, y: 1 }]).length).toBe(2);
  });
});
