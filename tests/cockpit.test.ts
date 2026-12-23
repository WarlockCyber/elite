import { describe, expect, it } from 'vitest';
import {
  VIEW_FRONT,
  VIEW_LEFT,
  VIEW_REAR,
  VIEW_RIGHT,
  VIEW_THIRD_PERSON,
} from '../src/core/game';
import {
  cockpitDashEdge,
  cockpitLayout,
  drawCockpitBody,
  drawCockpitInstruments,
  isCockpitView,
} from '../src/render/cockpit';
import type { Game } from '../src/core/game';

const VIEWS = [VIEW_FRONT, VIEW_REAR, VIEW_LEFT, VIEW_RIGHT];

describe('кабина (виды 1–4)', () => {
  it('кабина включается только для четырёх видов, третий — нет', () => {
    for (const v of VIEWS) expect(isCockpitView(v)).toBe(true);
    expect(isCockpitView(VIEW_THIRD_PERSON)).toBe(false);
    expect(isCockpitView(-1)).toBe(false);
    expect(isCockpitView(99)).toBe(false);
  });

  it('раскладка на 1280x800: сканер, секции и компас не перекрываются и внутри панели', () => {
    for (const v of VIEWS) {
      const L = cockpitLayout(v, 1280, 800);
      const { scanner, left, right, compass } = L;
      expect(L.compact).toBe(false);
      expect(L.dashTop).toBeGreaterThanOrEqual(400);
      expect(L.dashTop + L.dashH).toBe(800);
      expect(scanner.cy - scanner.ry).toBeGreaterThan(L.dashTop);
      expect(scanner.cy + scanner.ry).toBeLessThan(800);
      expect(scanner.cx - scanner.rx).toBeGreaterThan(left.x + left.w);
      expect(scanner.cx + scanner.rx).toBeLessThan(right.x);
      expect(left.x).toBeGreaterThanOrEqual(0);
      expect(right.x + right.w).toBeLessThanOrEqual(1280);
      expect(compass.cy - compass.r).toBeGreaterThan(L.dashTop);
      expect(compass.cy + compass.r).toBeLessThan(scanner.cy - scanner.ry);
    }
  });

  it('раскладка на узком экране 390x844: компактный режим без пересечений', () => {
    for (const v of VIEWS) {
      const L = cockpitLayout(v, 390, 844);
      const { scanner, left, right, compass } = L;
      expect(L.compact).toBe(true);
      expect(left.x).toBeGreaterThanOrEqual(0);
      expect(right.x + right.w).toBeLessThanOrEqual(390);
      expect(scanner.cx - scanner.rx).toBeGreaterThan(left.x + left.w);
      expect(scanner.cx + scanner.rx).toBeLessThan(right.x);
      expect(scanner.cy - scanner.ry).toBeGreaterThan(L.dashTop);
      expect(scanner.cy + scanner.ry).toBeLessThan(844);
      expect(compass.cy + compass.r).toBeLessThan(scanner.cy - scanner.ry);
      expect(L.fontSize).toBeGreaterThanOrEqual(8);
    }
  });

  it('боковые виды сдвигают сканер от крыла, перед и зад — по центру', () => {
    const front = cockpitLayout(VIEW_FRONT, 1280, 800);
    const rear = cockpitLayout(VIEW_REAR, 1280, 800);
    const left = cockpitLayout(VIEW_LEFT, 1280, 800);
    const right = cockpitLayout(VIEW_RIGHT, 1280, 800);
    expect(front.scanner.cx).toBe(640);
    expect(rear.scanner.cx).toBe(640);
    expect(left.scanner.cx).toBeGreaterThan(front.scanner.cx);
    expect(right.scanner.cx).toBeLessThan(front.scanner.cx);
  });

  it('у каждого вида своя форма кромки дашборда; лево и право зеркальны', () => {
    const sample = (v: number) =>
      [0.1, 0.25, 0.5, 0.75, 0.9].map((t) => Math.round(cockpitDashEdge(v, t * 1280, 1280, 800, 560)));
    const sigs = VIEWS.map(sample);
    expect(new Set(sigs.map((s) => s.join(','))).size).toBe(4);
    expect(sigs[2]).toEqual([...sigs[3]].reverse());
    // боковые кромки наклонены относительно передней
    expect(sigs[2]).not.toEqual(sigs[0]);
    expect(sigs[3]).not.toEqual(sigs[0]);
  });
});

function stubCtx() {
  const bad: string[] = [];
  const checkArgs = (name: string, args: unknown[]) => {
    for (const a of args) {
      if (typeof a === 'number' && !Number.isFinite(a)) bad.push(`${name}(${args.join(',')})`);
    }
  };
  const gradient = { addColorStop() {} };
  const target: Record<string, unknown> = {
    measureText(text: string) {
      return { width: text.length * 6 };
    },
    createLinearGradient(...args: unknown[]) { checkArgs('createLinearGradient', args); return gradient; },
    createRadialGradient(...args: unknown[]) { checkArgs('createRadialGradient', args); return gradient; },
  };
  const proxy = new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop as string];
      return (...args: unknown[]) => {
        checkArgs(String(prop), args);
      };
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  });
  return { ctx: proxy as unknown as CanvasRenderingContext2D, bad };
}

function stubGame() {
  return {
    view: VIEW_FRONT,
    player: {
      flightSpeed: 12,
      flightYaw: 3,
      flightPitch: -2,
      frontShield: 120,
      rearShield: 90,
      energy: [150, 100, 50, 20],
      laserHeat: 20,
      ecmTimer: 0,
      aimState: 0,
      cloakActive: false,
      pos: { x: 0, y: 0, z: 0 },
      basis: {
        r: { x: 1, y: 0, z: 0 },
        d: { x: 0, y: 1, z: 0 },
        f: { x: 0, y: 0, z: 1 },
      },
    },
    commander: { fuel: 70, missiles: 3 },
    objects: [{ active: true, pos: { x: 1, y: 0, z: 5 }, thargoidBase: false }],
  } as unknown as Game;
}

describe('кабина: отрисовка без исключений и с конечными координатами', () => {
  for (const W of [1280, 600, 390]) {
    it(`все четыре вида рисуются на ${W}px`, () => {
      const game = stubGame();
      for (const v of VIEWS) {
        const L = cockpitLayout(v, W, 800);
        const { ctx, bad } = stubCtx();
        expect(() => drawCockpitBody(ctx, W, 800, v, L, 0.5)).not.toThrow();
        expect(() => drawCockpitInstruments(ctx, game, v, L, () => {})).not.toThrow();
        expect(bad).toEqual([]);
      }
    });
  }

  it('на 600x800 сканер с кожухом не заходит на плашки приборов', () => {
    for (const v of VIEWS) {
      const L = cockpitLayout(v, 600, 800);
      const padX = L.compact ? 5 : 9;
      expect(L.scanner.cx - L.scanner.rx - padX).toBeGreaterThan(L.left.x + L.left.w + 7);
      expect(L.scanner.cx + L.scanner.rx + padX).toBeLessThan(L.right.x - 7);
    }
  });

  it('низкий экран не уводит панель за верх кадра', () => {
    const L = cockpitLayout(VIEW_FRONT, 800, 200);
    expect(L.dashTop).toBeGreaterThanOrEqual(0);
    expect(L.dashH).toBeGreaterThan(0);
  });
});
