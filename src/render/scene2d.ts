// Фоновый 2D-слой (звёзды, светила, туннели) и HUD (сканер, приборы, прицел, эффекты).

import type { Basis, BattleTacticalSummary, Game, Vec3 } from '../core/game';
import { CRUISER_TARGET_SLOT, STATIONARY_SLOT_BASE, dot, sub, scale, len, add, vecToWorld, VIEW_THIRD_PERSON, TRAFFIC_LAUNCH_FRAMES, TRAFFIC_DOCK_FRAMES } from '../core/game';
import { getPlanetSprite } from './planet';
import { starFromSeed } from '../core/star';
import { createDust, projectDust, wrapDustAround, type DustParticle } from './particles';
import { drawSystemMap, selectionFrameBox } from './systemMap';
import {
  cockpitLayout,
  drawCockpitBody,
  drawCockpitInstruments,
  isCockpitView,
} from './cockpit';
import { FACTIONS, factionName } from '../core/factions';
import {
  STATION_GATE_CORNERS,
  landingLightIntensity,
  stationGateCornerWorld,
  stationGateVisible,
} from './stationLights';
import { asteroidBeaconIntensity, asteroidBeaconWorld } from './asteroidBeacon';

const FOV = (48 * Math.PI) / 180;

export interface Projected2D {
  x: number;
  y: number;
  z: number;
  visible: boolean;
}

export interface Camera2D {
  right: Vec3;
  down: Vec3;
  forward: Vec3;
  eye: Vec3;
  focal: number;
  W: number;
  H: number;
}

export function makeCamera(game: Game, W: number, H: number): Camera2D {
  const b: Basis = game.getViewBasis();
  const eye = game.getCameraEye();
  return {
    right: b.r,
    down: b.d,
    forward: b.f,
    eye,
    focal: (H / 2) / Math.tan(FOV / 2),
    W,
    H,
  };
}

export function project2D(cam: Camera2D, pos: Vec3): Projected2D {
  const rel = sub(pos, cam.eye);
  const z = dot(rel, cam.forward);
  if (z <= 0.02) return { x: 0, y: 0, z, visible: false };
  const xc = dot(rel, cam.right);
  const yc = dot(rel, cam.down);
  return {
    x: cam.W / 2 + (cam.focal * xc) / z,
    y: cam.H / 2 + (cam.focal * yc) / z,
    z,
    visible: true,
  };
}

/** Выпуклая оболочка точек на экране (монотонная цепочка) — силуэт корабля. */
export function convexHull2D(points: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  if (points.length < 3) return points.slice();
  const pts = points.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Array<{ x: number; y: number }> = [];
  for (const pt of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) lower.pop();
    lower.push(pt);
  }
  const upper: Array<{ x: number; y: number }> = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const pt = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) upper.pop();
    upper.push(pt);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** Экранный силуэт корабля игрока в виде от третьего лица (проекция вершин
 *  выбранной модели). Пустой список, если корабль игрока сейчас не рисуется. */
export function playerShipSilhouette(game: Game, cam: Camera2D): Array<{ x: number; y: number }> {
  if (game.mode !== 'flight' || game.cutscene || game.view !== VIEW_THIRD_PERSON) return [];
  const p = game.player;
  if (p.dead || p.tunnelPhase !== 0 || p.jumpFrames > 0) return [];
  const ship = game.getPlayerShipObject();
  const pts: Array<{ x: number; y: number }> = [];
  for (const local of ship.model.vertices) {
    const pr = project2D(cam, add(ship.pos, vecToWorld(ship.basis, local)));
    if (pr.visible) pts.push({ x: pr.x, y: pr.y });
  }
  return convexHull2D(pts);
}

interface Star {
  dir: Vec3;
  brightness: number;
  phase: number;
  size: number;
}

function makeStars(count: number): Star[] {
  const stars: Star[] = [];
  let seed = 1234567;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1;
    const theta = rnd() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    stars.push({
      dir: { x: s * Math.cos(theta), y: u, z: s * Math.sin(theta) },
      brightness: 0.35 + rnd() * 0.65,
      phase: rnd() * Math.PI * 2,
      size: rnd() < 0.08 ? 2.4 + rnd() * 1.6 : 0.9 + rnd() * 1.2,
    });
  }
  return stars;
}

const STARS = makeStars(520);

const DUST_COUNT = 760;
const DUST_HALF = 26; // куб пыли вокруг игрока, мировые единицы
const DUST_STREAK_GAIN = 4.2;

export class Scene2D {
  bg: CanvasRenderingContext2D;
  hud: CanvasRenderingContext2D;
  W = 1;
  H = 1;
  dpr = 1;
  time = 0;
  dust: DustParticle[] = createDust(DUST_COUNT, DUST_HALF);
  prevEye: Vec3 | null = null;

  constructor(bgCanvas: HTMLCanvasElement, hudCanvas: HTMLCanvasElement) {
    this.bg = bgCanvas.getContext('2d')!;
    this.hud = hudCanvas.getContext('2d')!;
  }

  resize(bgCanvas: HTMLCanvasElement, hudCanvas: HTMLCanvasElement, W: number, H: number, dpr: number): void {
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    for (const c of [bgCanvas, hudCanvas]) {
      const w = Math.floor(W * dpr);
      const h = Math.floor(H * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
    this.bg.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.hud.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(game: Game, dt: number): void {
    this.time += dt;
    this.drawBackground(game, dt);
    this.drawHud(game);
  }

  // ------------------------------------------------------------ фон
  private drawBackground(game: Game, dt = 1 / 60): void {
    const ctx = this.bg;
    const { W, H } = this;
    // Глубокий космос: вертикальный градиент + мягкая туманность
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#03040d');
    grad.addColorStop(0.55, '#060818');
    grad.addColorStop(1, '#0a0c1e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const cam = makeCamera(game, W, H);

    // Туманность — статичная, слегка пульсирует
    const neb = ctx.createRadialGradient(W * 0.72, H * 0.28, 0, W * 0.72, H * 0.28, Math.max(W, H) * 0.55);
    neb.addColorStop(0, 'rgba(50, 70, 160, 0.16)');
    neb.addColorStop(0.5, 'rgba(30, 40, 100, 0.08)');
    neb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, W, H);
    const neb2 = ctx.createRadialGradient(W * 0.2, H * 0.75, 0, W * 0.2, H * 0.75, Math.max(W, H) * 0.45);
    neb2.addColorStop(0, 'rgba(120, 40, 110, 0.10)');
    neb2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, W, H);

    // Звёзды
    for (const s of STARS) {
      const p = project2D(cam, { x: cam.eye.x + s.dir.x * 1000, y: cam.eye.y + s.dir.y * 1000, z: cam.eye.z + s.dir.z * 1000 });
      if (!p.visible) continue;
      if (p.x < -10 || p.x > W + 10 || p.y < -10 || p.y > H + 10) continue;
      const tw = 0.75 + 0.25 * Math.sin(this.time * 1.7 + s.phase);
      const a = Math.min(1, s.brightness * tw);
      ctx.fillStyle = `rgba(${200 + Math.floor(a * 55)}, ${210 + Math.floor(a * 45)}, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, s.size * (0.7 + 0.3 * a), 0, Math.PI * 2);
      ctx.fill();
      if (s.size > 2.4) {
        // лёгкое свечение ярких звёзд
        ctx.fillStyle = `rgba(180, 210, 255, ${0.12 * a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, s.size * 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // J-двигатель: звёздный шлейф (в оригинале — три прохода звёзд на скоростях 30 и 16)
    if (game.mode === 'flight' && game.fastTravelActive) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cx = W / 2;
      const cy = H / 2;
      const maxR = Math.hypot(W, H) / 2;
      const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR);
      flash.addColorStop(0, 'rgba(150, 200, 255, 0.16)');
      flash.addColorStop(0.5, 'rgba(90, 140, 255, 0.05)');
      flash.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = flash;
      ctx.fillRect(0, 0, W, H);
      for (const s of STARS) {
        const p = project2D(cam, { x: cam.eye.x + s.dir.x * 1000, y: cam.eye.y + s.dir.y * 1000, z: cam.eye.z + s.dir.z * 1000 });
        if (!p.visible) continue;
        const dx = p.x - cx;
        const dy = p.y - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < 6) continue;
        const k = Math.min(1, dist / maxR);
        const len = 26 + 90 * k + s.size * 10;
        const ux = dx / dist;
        const uy = dy / dist;
        const alpha = Math.min(1, s.brightness * (0.35 + 0.5 * k));
        const grad = ctx.createLinearGradient(p.x, p.y, p.x + ux * len, p.y + uy * len);
        grad.addColorStop(0, `rgba(210, 230, 255, ${alpha})`);
        grad.addColorStop(1, 'rgba(140, 180, 255, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.2 + s.size * 0.5;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + ux * len, p.y + uy * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Светила и планеты: сначала дальние, затем ближние (чтобы ближние перекрывали дальние)
    const celestialView = game.celestial
      .map((body) => ({ body, p: project2D(cam, body.pos) }))
      .filter((it) => it.p.visible)
      .sort((a, b) => b.p.z - a.p.z);
    for (const { body, p } of celestialView) {
      const r = (cam.focal * body.radius) / p.z;
      if (r < 0.5) continue;
      if (p.x + r < 0 || p.x - r > W || p.y + r < 0 || p.y - r > H) continue;
      if (body.kind === 'sun') {
        // Спектр, цвет и яркость звезды зависят от семени системы
        const star = body.star ?? starFromSeed(body.seed ?? [11, 22, 33, 44, 55, 66]);
        const c = (v: [number, number, number]) =>
          `${Math.round(clamp255(v[0]))}, ${Math.round(clamp255(v[1]))}, ${Math.round(clamp255(v[2]))}`;
        const bright = star.bright;
        const glowR = r * (2.2 + bright * 0.9);
        const g = ctx.createRadialGradient(p.x, p.y, r * 0.4, p.x, p.y, glowR);
        g.addColorStop(0, `rgba(${c(star.core)}, ${Math.min(1, 0.75 * bright)})`);
        g.addColorStop(0.22, `rgba(${c(star.color)}, ${Math.min(1, 0.55 * bright)})`);
        g.addColorStop(0.55, `rgba(${c(star.glow)}, ${Math.min(1, 0.2 * bright)})`);
        g.addColorStop(1, `rgba(${c(star.glow)}, 0)`);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        const core = ctx.createRadialGradient(p.x - r * 0.15, p.y - r * 0.15, 0, p.x, p.y, r);
        core.addColorStop(0, `rgb(${c(star.core)})`);
        core.addColorStop(0.62, `rgb(${c(star.color)})`);
        core.addColorStop(1, `rgb(${c(star.glow)})`);
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        // Корона: слабый ореол вокруг диска, ярче у горячих звёзд
        const haloR = r * 1.35;
        const halo = ctx.createRadialGradient(p.x, p.y, r * 0.9, p.x, p.y, haloR);
        halo.addColorStop(0, `rgba(${c(star.color)}, ${Math.min(1, 0.35 * bright)})`);
        halo.addColorStop(1, `rgba(${c(star.glow)}, 0)`);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        // Процедурная планета: биом и материки зависят от семени системы
        const seed = body.seed ?? [body.radius, 17, 3, 29, 5, 11];
        const sprite = getPlanetSprite(seed, 256, body.biomeZone);
        const atmo = sprite.atmo;
        const atmoStr = `${Math.round(atmo[0])}, ${Math.round(atmo[1])}, ${Math.round(atmo[2])}`;

        // Атмосферное свечение по краю диска
        const glow = ctx.createRadialGradient(p.x, p.y, r * 0.9, p.x, p.y, r * 1.18);
        glow.addColorStop(0, `rgba(${atmoStr}, 0.42)`);
        glow.addColorStop(0.45, `rgba(${atmoStr}, 0.18)`);
        glow.addColorStop(1, `rgba(${atmoStr}, 0)`);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Сама планета (диск текстуры уже содержит материки, воду, шапки и облака)
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(sprite.canvas, p.x - r, p.y - r, r * 2, r * 2);

        // Освещение: свет сверху-слева, теневая граница и тёмный лимб
        const shade = ctx.createRadialGradient(
          p.x - r * 0.38, p.y - r * 0.38, r * 0.08,
          p.x, p.y, r * 1.28,
        );
        shade.addColorStop(0, 'rgba(255, 250, 235, 0.12)');
        shade.addColorStop(0.42, 'rgba(0, 0, 0, 0)');
        shade.addColorStop(0.72, 'rgba(0, 0, 0, 0.38)');
        shade.addColorStop(0.9, 'rgba(0, 0, 0, 0.78)');
        shade.addColorStop(1, 'rgba(0, 0, 0, 0.94)');
        ctx.fillStyle = shade;
        ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
        ctx.restore();

        // Тонкая светящаяся кромка атмосферы
        const rim = ctx.createRadialGradient(p.x, p.y, r * 0.97, p.x, p.y, r * 1.05);
        rim.addColorStop(0, 'rgba(0, 0, 0, 0)');
        rim.addColorStop(0.55, `rgba(${atmoStr}, 0.35)`);
        rim.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = rim;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Космическая пыль: летящие навстречу частицы (ощущение скорости)
    this.drawDust(game, cam, dt);

    // Туннели старта/посадки/гиперпрыжка
    const p = game.player;
    if (p.tunnelPhase !== 0 || p.jumpFrames > 0) {
      this.drawTunnel(game, p.tunnelPhase === 2 ? '#6cf' : p.jumpFrames > 0 ? '#a8f' : '#8ef');
    }
    if (p.dead) {
      ctx.fillStyle = `rgba(255, ${Math.max(0, 80 - p.deadTimer)}, 40, ${Math.min(0.45, p.deadTimer / 60)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /** Пыль и частицы: движутся относительно камеры, оставляя шлейф по скорости. */
  private drawDust(game: Game, cam: Camera2D, dt: number): void {
    const p = game.player;
    const inFlight = game.mode === 'flight' && !game.cutscene;
    if (!inFlight) {
      this.prevEye = null;
      return;
    }
    const eye = p.pos;
    let delta = { x: 0, y: 0, z: 0 };
    if (this.prevEye) {
      const dx = eye.x - this.prevEye.x;
      const dy = eye.y - this.prevEye.y;
      const dz = eye.z - this.prevEye.z;
      // При телепорте/гиперпрыжке (большой скачок) шлейф не рисуем
      if (Math.hypot(dx, dy, dz) < 8) delta = { x: dx, y: dy, z: dz };
    }
    this.prevEye = { ...eye };

    // Обёртка частиц вокруг камеры: пролетающие мимо уходят вперёд/назад в кубе
    wrapDustAround(this.dust, eye, DUST_HALF);

    // Коэффициент шлейфа: с ростом скорости частицы вытягиваются
    const speedNorm = Math.min(1, p.flightSpeed / 31);
    const gain = DUST_STREAK_GAIN * (1 + speedNorm * 1.8);
    const streakDelta = { x: delta.x * gain, y: delta.y * gain, z: delta.z * gain };

    const streaks = projectDust(this.dust, cam, streakDelta, {
      near: 0.4,
      maxDist: DUST_HALF,
      maxStreak: 140,
      time: this.time,
    });

    const ctx = this.bg;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const s of streaks) {
      // Цвет: от холодного голубого к тёплому, в зависимости от оттенка частицы
      const r = Math.round(150 + s.tint * 90);
      const g = Math.round(190 + s.tint * 40);
      const b = 255;
      // Размер растёт с приближением частицы (перспектива)
      const px = Math.max(0.9, Math.min(4.2, (s.size * cam.focal) / (s.z * 70)));
      const dx = s.x - s.px;
      const dy = s.y - s.py;
      const len = Math.hypot(dx, dy);
      const alpha = Math.min(0.95, s.alpha * (0.65 + 0.55 * speedNorm));
      if (len < 0.6) {
        // Частица без шлейфа (стоим на месте) — точка со свечением
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, px, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Шлейф: линия от предыдущего положения к текущему с плавным хвостом
        const grad = ctx.createLinearGradient(s.px, s.py, s.x, s.y);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${alpha * 0.6})`);
        grad.addColorStop(1, `rgba(235, 245, 255, ${alpha})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = px * 1.1;
        ctx.beginPath();
        ctx.moveTo(s.px, s.py);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();
        // Яркая точка на конце шлейфа
        ctx.fillStyle = `rgba(240, 248, 255, ${Math.min(1, alpha * 1.15)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, px * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // «Скоростные линии» у краёв экрана на большой скорости
    if (speedNorm > 0.45) {
      const k = (speedNorm - 0.45) / 0.55;
      const cx = this.W / 2;
      const cy = this.H / 2;
      const maxR = Math.hypot(this.W, this.H) / 2;
      const lines = 26;
      for (let i = 0; i < lines; i++) {
        const a = (i / lines) * Math.PI * 2 + (i % 3) * 0.13;
        const r0 = maxR * (0.62 + ((i * 37) % 30) / 100);
        const len = 22 + k * 70 + ((i * 53) % 40);
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        const alpha = 0.05 + 0.14 * k * (0.5 + 0.5 * Math.sin(this.time * 7 + i));
        const grad = ctx.createLinearGradient(cx + ux * r0, cy + uy * r0, cx + ux * (r0 + len), cy + uy * (r0 + len));
        grad.addColorStop(0, 'rgba(180, 215, 255, 0)');
        grad.addColorStop(0.5, `rgba(190, 225, 255, ${alpha})`);
        grad.addColorStop(1, 'rgba(180, 215, 255, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1 + k * 1.2;
        ctx.beginPath();
        ctx.moveTo(cx + ux * r0, cy + uy * r0);
        ctx.lineTo(cx + ux * (r0 + len), cy + uy * (r0 + len));
        ctx.stroke();
      }
    }
    ctx.restore();
    void dt;
  }

  private drawTunnel(game: Game, color: string): void {
    const ctx = this.bg;
    const { W, H } = this;
    const cx = W / 2;
    const cy = H / 2;
    const p = game.player;
    let strength = 1;
    if (p.tunnelPhase === 1) strength = p.tunnelFrames / 47;
    else if (p.tunnelPhase === 2) strength = p.tunnelFrames / 47;
    else if (p.jumpFrames > 0) strength = Math.min(1, (180 - p.jumpFrames) / 90);
    const t = this.time * 6;
    const mod = (v: number, m: number) => ((v % m) + m) % m;
    const rings = 14;
    for (let i = 0; i < rings; i++) {
      const phase = mod((i / rings) + (t * 0.15), 1);
      const r = Math.max(0, phase * Math.max(W, H) * 0.75);
      const alpha = (1 - phase) * 0.35 * strength;
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.5 + phase * 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // лучи из центра
    ctx.globalAlpha = 0.25 * strength;
    ctx.strokeStyle = color;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + t * 0.12;
      const r1 = 20 + mod(i * 37 + t * 90, 200);
      const r2 = r1 + 80 + mod(i * 53, 120);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ HUD
  private drawHud(game: Game): void {
    const ctx = this.hud;
    const { W, H } = this;
    ctx.clearRect(0, 0, W, H);
    if (game.mode === 'title') return;
    if (game.mode === 'gameover') {
      this.drawGameOver(game);
      return;
    }
    const cam = makeCamera(game, W, H);
    const cinematic = !!game.cutscene;
    const cockpit = game.mode === 'flight' && !cinematic && isCockpitView(game.view);
    const cockpitLay = cockpit ? cockpitLayout(game.view, W, H) : null;
    if (cinematic) {
      // Кинематографические полосы рисуются на HUD-канве: это и кадр фильма,
      // и гарантированная перерисовка слоя (иначе старый HUD может остаться).
      const barH = Math.max(40, H * 0.09);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
      ctx.fillRect(0, 0, W, barH);
      ctx.fillRect(0, H - barH, W, barH);
    }
    this.drawBeams(game, cam);
    this.maskPlayerShipHull(game, cam);
    this.drawFragments(game, cam);
    this.drawExplosions(game, cam);
    if (game.mode === 'flight') {
      if (!cinematic) this.drawWarpFx(game, cam);
      this.drawPlayerWarpFx(game);
      if (!cinematic) {
        this.drawStationLights(game, cam);
        this.drawAsteroidBeacons(game, cam);
      }
    }
    // Вид из кабины рисуется поверх сцены, но под прицелом, подписями и сообщениями.
    if (cockpit && cockpitLay) {
      drawCockpitBody(ctx, W, H, game.view, cockpitLay, this.time);
    }
    if (game.mode === 'flight' && game.labelsVisible && !cinematic) this.drawShipLabels(game, cam);
    if (game.mode === 'flight' && !cinematic) {
      this.drawMapSelectionFrame(game, cam);
      this.drawTargetMarker(game, cam);
      this.drawCrosshair(game, cam);
    }
    const tacSum = game.mode === 'flight' && !cinematic ? game.getBattleTacticalSummary() : null;
    const tacRect = tacSum ? battleTacticalRect(tacSum, W) : null;
    // На узких экранах сообщения начинаются ниже тактической панели.
    if (!cinematic) this.drawMessages(game, tacRect && W < 1050 ? tacRect.y + tacRect.boxH + 10 : 70);
    if (game.mode === 'flight' && !cinematic) {
      if (cockpit && cockpitLay) {
        drawCockpitInstruments(
          ctx, game, game.view, cockpitLay,
          (g, cx, cy, rx, ry) => this.drawScanner(g, cx, cy, rx, ry),
        );
      } else {
        this.drawInstruments(game, cam);
      }
      // Тактический экран рисуется поверх приборов (в т.ч. в кабине).
      if (tacSum) this.drawBattleTactical(tacSum);
      // Тактическая карта системы в правом верхнем углу и указатели цели.
      const compactMap = W < 720 || H < 560;
      const mapSize = compactMap ? 104 : 150;
      const mapMargin = compactMap ? 8 : 14;
      const mapRect = { x: W - mapSize - mapMargin, y: mapMargin, w: mapSize, h: mapSize };
      drawSystemMap(ctx, game, mapRect, {
        mini: true,
        navTargetId: game.navTargetId,
      });
      this.drawWaypoints(game, mapRect, compactMap);
      this.drawCollisionAlarm(game);
      if (game.player.stationZone) this.drawStationHint(game, cam);
    } else if (game.mode === 'station') {
      this.drawStationBackdrop(game);
    }
  }

  /**
   * Тактический экран боя за планету: сколько кораблей осталось с каждой
   * стороны, по типам, с цветами фракций. Показывается в полёте, пока идёт
   * битва (battleFlow).
   */
  private drawBattleTactical(sum: BattleTacticalSummary): void {
    const ctx = this.hud;
    const { W } = this;
    const rect = battleTacticalRect(sum, W);
    const {
      compact, x, y, padX, padY, boxW, boxH, titleFont, nameFont, headFont,
      rowFont, rowH, colGap, colW, subtitleBaseline, headerTop,
    } = rect;
    // Фон панели.
    ctx.save();
    const bg = ctx.createLinearGradient(x, y, x, y + boxH);
    bg.addColorStop(0, 'rgba(8, 16, 30, 0.88)');
    bg.addColorStop(1, 'rgba(4, 9, 18, 0.9)');
    ctx.fillStyle = bg;
    roundRect(ctx, x, y, boxW, boxH, compact ? 7 : 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Левая акцентная полоса.
    ctx.fillStyle = 'rgba(95, 227, 255, 0.75)';
    ctx.fillRect(x, y + 7, 2, boxH - 14);
    ctx.restore();

    ctx.save();
    ctx.textBaseline = 'alphabetic';
    // Заголовок.
    ctx.textAlign = 'left';
    ctx.font = `700 ${titleFont}px "Segoe UI", sans-serif`;
    ctx.fillStyle = 'rgba(120, 220, 255, 0.75)';
    ctx.fillText('ТАКТИЧЕСКИЙ ЭКРАН', x + padX, y + padY + titleFont);
    // Название битвы и фаза.
    ctx.font = `700 ${nameFont}px "Segoe UI", sans-serif`;
    ctx.fillStyle = '#ffd166';
    const subtitle = `БОЙ ЗА ПЛАНЕТУ ${sum.planetName} · ${TACTICAL_PHASE_TEXT[sum.phase] ?? sum.phase}`;
    const maxSubW = boxW - padX * 2;
    let subSize = nameFont;
    for (; subSize > 7; subSize -= 0.25) {
      ctx.font = `700 ${subSize}px "Segoe UI", sans-serif`;
      if (ctx.measureText(subtitle).width <= maxSubW) break;
    }
    ctx.fillText(subtitle, x + padX, subtitleBaseline, maxSubW);

    const drawSide = (
      side: typeof sum.human,
      cx: number,
    ): void => {
      // Шапка стороны: цветная метка, название, общий остаток.
      const hy = headerTop;
      ctx.textAlign = 'left';
      ctx.font = `700 ${headFont}px "Segoe UI", sans-serif`;
      ctx.fillStyle = side.color;
      ctx.beginPath();
      ctx.arc(cx + 4, hy - headFont * 0.35, compact ? 2.6 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(side.title, cx + (compact ? 10 : 12), hy);
      ctx.textAlign = 'right';
      ctx.font = `700 ${headFont + 1}px "Segoe UI", sans-serif`;
      ctx.fillText(String(side.total), cx + colW, hy);
      // Разделитель под шапкой.
      ctx.strokeStyle = side.color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, hy + 4);
      ctx.lineTo(cx + colW, hy + 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Строки: тип, количество, цвет фракции.
      let ry = hy + 4 + rowFont + 2;
      if (side.rows.length === 0) {
        ctx.textAlign = 'left';
        ctx.font = `600 ${rowFont}px "Segoe UI", sans-serif`;
        ctx.fillStyle = 'rgba(150, 175, 205, 0.55)';
        ctx.fillText('— нет —', cx + 2, ry);
        return;
      }
      for (const row of side.rows) {
        const dotCol = row.color;
        ctx.fillStyle = dotCol;
        ctx.beginPath();
        ctx.arc(cx + 3, ry - rowFont * 0.35, compact ? 2 : 2.5, 0, Math.PI * 2);
        ctx.fill();
        // Тип (обрезаем, если не помещается рядом с числом).
        ctx.textAlign = 'left';
        ctx.font = `600 ${rowFont}px "Segoe UI", sans-serif`;
        ctx.fillStyle = 'rgba(225, 238, 255, 0.92)';
        const countText = String(row.count);
        const countW = ctx.measureText(countText).width + 6;
        const labelMax = colW - (compact ? 9 : 11) - countW;
        let label = row.type;
        if (ctx.measureText(label).width > labelMax) {
          while (label.length > 1 && ctx.measureText(`${label}…`).width > labelMax) label = label.slice(0, -1);
          label = `${label}…`;
        }
        ctx.fillText(label, cx + (compact ? 9 : 11), ry);
        // Количество — цветом фракции.
        ctx.textAlign = 'right';
        ctx.font = `700 ${rowFont}px "Segoe UI", sans-serif`;
        ctx.fillStyle = dotCol;
        ctx.fillText(countText, cx + colW, ry);
        ry += rowH;
      }
    };

    const leftX = x + padX;
    const rightX = x + padX + colW + colGap;
    drawSide(sum.human, leftX);
    drawSide(sum.thargoids, rightX);
    // Вертикальный разделитель колонок.
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const divX = x + padX + colW + colGap / 2;
    ctx.moveTo(divX, headerTop - headFont);
    ctx.lineTo(divX, y + boxH - padY);
    ctx.stroke();
    ctx.restore();
  }

  private drawBeams(game: Game, cam: Camera2D): void {
    const ctx = this.hud;
    const scaleUi = Math.max(0.75, Math.min(1.4, this.H / 800));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let bi = 0; bi < game.beams.length; bi++) {
      const b = game.beams[bi];
      const p1 = project2D(cam, b.from);
      const p2 = project2D(cam, b.to);
      if (!p1.visible || !p2.visible) continue;
      const col = b.color;
      const r = Math.round(col[0] * 255);
      const g = Math.round(col[1] * 255);
      const bl = Math.round(col[2] * 255);
      const kind = b.kind ?? 'enemy';
      const t = b.duration > 0 ? Math.min(1, b.age / b.duration) : 0;
      const rgba = (a: number) => `rgba(${r}, ${g}, ${bl}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;

      if (kind === 'beam') {
        // Непрерывный мощный луч (2 секунды): пульсирующая толщина, белое ядро,
        // сполохи у ствола и в точке попадания, бегущие вдоль луча сгустки энергии.
        const remainingFrames = Math.max(0, b.duration - b.age);
        const fadeIn = Math.min(1, b.age / 5);
        const fadeOut = Math.min(1, remainingFrames / 14);
        const alpha = Math.max(0, fadeIn * fadeOut);
        if (alpha <= 0.001) continue;
        const pulse = 0.82 + 0.18 * Math.sin(this.time * 30 + bi * 1.7);
        const width = (7.5 + 2.5 * pulse) * scaleUi;
        // Широкое внешнее свечение.
        ctx.shadowColor = rgba(0.95);
        ctx.shadowBlur = 28 * scaleUi;
        ctx.strokeStyle = rgba(0.22 * alpha);
        ctx.lineWidth = width * 3.2;
        this.strokeLaserSegment(ctx, p1, p2);
        // Средний слой.
        ctx.shadowBlur = 16 * scaleUi;
        ctx.strokeStyle = rgba(0.62 * alpha);
        ctx.lineWidth = width * 1.35;
        this.strokeLaserSegment(ctx, p1, p2);
        // Яркое белое ядро.
        ctx.shadowBlur = 10 * scaleUi;
        ctx.strokeStyle = `rgba(248, 253, 255, ${(0.96 * alpha).toFixed(3)})`;
        ctx.lineWidth = width * 0.48;
        this.strokeLaserSegment(ctx, p1, p2);
        // Бегущие вдоль луча импульсы энергии.
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const lineLen = Math.hypot(dx, dy);
        if (lineLen > 8) {
          const ux = dx / lineLen;
          const uy = dy / lineLen;
          const packets = Math.max(2, Math.min(9, Math.floor(lineLen / 95)));
          ctx.shadowBlur = 12 * scaleUi;
          for (let k = 0; k < packets; k++) {
            const u = ((this.time * 0.75 + k / packets + bi * 0.13) % 1 + 1) % 1;
            const px = p1.x + dx * u;
            const py = p1.y + dy * u;
            const pr = (3.2 + 2.6 * pulse) * scaleUi;
            const pg = ctx.createRadialGradient(px, py, 0, px, py, pr * 2.6);
            pg.addColorStop(0, `rgba(255, 255, 255, ${0.85 * alpha})`);
            pg.addColorStop(0.35, rgba(0.55 * alpha));
            pg.addColorStop(1, rgba(0));
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.arc(px, py, pr * 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
          // Короткие боковые лучи-искры у луча.
          ctx.strokeStyle = rgba(0.35 * alpha);
          ctx.lineWidth = 1.1 * scaleUi;
          ctx.shadowBlur = 8 * scaleUi;
          for (let k = 0; k < 6; k++) {
            const u = ((this.time * 0.5 + k * 0.19 + bi * 0.07) % 1 + 1) % 1;
            const px = p1.x + dx * u;
            const py = p1.y + dy * u;
            const a = (k % 2 === 0 ? 1 : -1) * (10 + 6 * Math.sin(this.time * 9 + k)) * scaleUi;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px - uy * a, py + ux * a);
            ctx.stroke();
          }
        }
        this.drawLaserFlash(ctx, p1, alpha, r, g, bl, 1.15 * scaleUi, this.time * 2);
        if (b.impact) {
          this.drawLaserFlash(ctx, p2, alpha, r, g, bl, 1.35 * scaleUi, -this.time * 3);
        }
        ctx.shadowBlur = 0;
        continue;
      }

      const alpha = Math.max(0, 1 - t);
      if (alpha <= 0.001) continue;
      const isPulse = kind === 'pulse';
      const flick = 0.88 + 0.12 * Math.sin(this.time * 70 + bi * 2.1);
      const base = isPulse
        ? (3.4 + 3.0 * alpha) * scaleUi
        : (2.6 + 2.4 * alpha) * scaleUi;
      // Внешнее свечение.
      ctx.shadowColor = rgba(0.9 * alpha);
      ctx.shadowBlur = (isPulse ? 22 : 14) * scaleUi;
      ctx.strokeStyle = rgba(0.24 * alpha * flick);
      ctx.lineWidth = base * 3.8;
      this.strokeLaserSegment(ctx, p1, p2);
      // Средний слой.
      ctx.shadowBlur = (isPulse ? 14 : 9) * scaleUi;
      ctx.strokeStyle = rgba(0.68 * alpha * flick);
      ctx.lineWidth = base * 1.55;
      this.strokeLaserSegment(ctx, p1, p2);
      // Белое ядро.
      ctx.shadowBlur = 5 * scaleUi;
      ctx.strokeStyle = `rgba(255, 250, 240, ${(0.96 * alpha).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, base * 0.55);
      this.strokeLaserSegment(ctx, p1, p2);
      if (isPulse) {
        // Сполох у ствола: яркая вспышка и расходящиеся лучи.
        const flashK = Math.max(0, 1 - b.age / (b.duration * 0.75));
        this.drawLaserFlash(ctx, p1, alpha * flashK, r, g, bl, 1.35 * scaleUi, b.side ? b.side * 0.4 : 0);
        if (b.impact) {
          this.drawLaserFlash(ctx, p2, alpha * (0.75 + 0.25 * flashK), 255, 210, 140, 1.45 * scaleUi, t * 1.2);
        }
      } else {
        this.drawLaserFlash(ctx, p1, alpha * 0.6, r, g, bl, 0.65 * scaleUi, t);
      }
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  /** В виде от третьего лица HUD-канвас лежит поверх WebGL-сцены с кораблём
   *  игрока, поэтому лучи, проходящие за корпусом, рисовались бы поверх него.
   *  Затираем лучи внутри силуэта корпуса — сквозь прозрачное «окно» виден
   *  сам корабль из WebGL-слоя. */
  private maskPlayerShipHull(game: Game, cam: Camera2D): void {
    if (game.beams.length === 0) return;
    const hull = playerShipSilhouette(game, cam);
    if (hull.length < 3) return;
    const ctx = this.hud;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(hull[0].x, hull[0].y);
    for (let i = 1; i < hull.length; i++) ctx.lineTo(hull[i].x, hull[i].y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private strokeLaserSegment(ctx: CanvasRenderingContext2D, p1: Projected2D, p2: Projected2D): void {
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  /** Сполох лазера: яркое ядро, радиальное свечение и лучи-звёздочка. */
  private drawLaserFlash(
    ctx: CanvasRenderingContext2D,
    p: Projected2D,
    strength: number,
    r: number,
    g: number,
    b: number,
    size: number,
    phase: number,
  ): void {
    if (strength <= 0.01) return;
    const k = Math.max(0, Math.min(1, strength));
    const rad = 24 * size * (0.55 + 0.45 * k);
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
    grad.addColorStop(0, `rgba(255, 255, 250, ${(0.95 * k).toFixed(3)})`);
    grad.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, ${(0.62 * k).toFixed(3)})`);
    grad.addColorStop(0.62, `rgba(${r}, ${g}, ${b}, ${(0.2 * k).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    ctx.fill();
    // Лучи звезды.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(phase);
    ctx.strokeStyle = `rgba(${Math.min(255, r + 60)}, ${Math.min(255, g + 60)}, ${Math.min(255, b + 60)}, ${(0.8 * k).toFixed(3)})`;
    ctx.lineWidth = 1.4 * size;
    const rays = 6;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + (i % 2) * 0.35;
      const len = rad * (i % 2 === 0 ? 0.95 : 0.55) * (0.7 + 0.3 * k);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * rad * 0.12, Math.sin(a) * rad * 0.12);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
    // Быстро расширяющееся кольцо.
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.45 * k).toFixed(3)})`;
    ctx.lineWidth = 1.2 * size;
    ctx.beginPath();
    ctx.arc(0, 0, rad * (0.45 + 0.35 * (1 - k)), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Осколки и искры, выбитые попаданием: разлетаются от цели и гаснут. */
  private drawFragments(game: Game, cam: Camera2D): void {
    const ctx = this.hud;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of game.fragments) {
      const p = project2D(cam, f.pos);
      if (!p.visible || p.x < -40 || p.x > this.W + 40 || p.y < -40 || p.y > this.H + 40) continue;
      const t = f.age / Math.max(1, f.duration);
      const fade = Math.max(0, 1 - t * t);
      if (fade <= 0.01) continue;
      const rad = Math.max(1, Math.min(9, (cam.focal * f.size) / Math.max(0.5, p.z))) * (1 - 0.25 * t);
      const r = Math.round(f.color[0] * 255);
      const g = Math.round(f.color[1] * 255);
      const b = Math.round(f.color[2] * 255);
      // Шлейф от движения осколка.
      const tailPos = sub(f.pos, scale(f.vel, 3.2));
      const tp = project2D(cam, tailPos);
      if (tp.visible) {
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.5 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, rad * 0.8);
        ctx.beginPath();
        ctx.moveTo(tp.x, tp.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      // Свечение вокруг осколка.
      const glowR = rad * 2.6;
      const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
      gr.addColorStop(0, `rgba(255, 245, 220, ${(0.65 * fade).toFixed(3)})`);
      gr.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, ${(0.4 * fade).toFixed(3)})`);
      gr.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
      ctx.fill();
      // Угловатый осколок, поворачивающийся при полёте.
      const ang = f.seed + f.age * f.spin;
      const len = rad * 1.7;
      const wid = rad * 0.75;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.fillStyle = `rgba(255, 245, 225, ${(0.95 * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.lineTo(0, -wid);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, wid);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawExplosions(game: Game, cam: Camera2D): void {
    const ctx = this.hud;
    for (const e of game.explosions) {
      const p = project2D(cam, e.pos);
      if (!p.visible) continue;
      const t = e.age / e.duration;
      const rad = (cam.focal * e.maxRadius * Math.sqrt(Math.min(1, t * 1.6))) / p.z;
      if (rad < 1) continue;
      const alpha = Math.max(0, 1 - t);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 1.5);
      g.addColorStop(0, `rgba(255, 250, 220, ${alpha})`);
      g.addColorStop(0.3, `rgba(255, 180, 70, ${alpha * 0.85})`);
      g.addColorStop(0.65, `rgba(255, 90, 30, ${alpha * 0.4})`);
      g.addColorStop(1, 'rgba(255, 60, 0, 0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad * 1.5, 0, Math.PI * 2);
      ctx.fill();
      // расходящиеся кольца
      ctx.strokeStyle = `rgba(255, 200, 120, ${alpha * 0.6})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad * (0.8 + 0.5 * t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Мигающие посадочные огни по углам входного шлюза станции. */
  private drawStationLights(game: Game, cam: Camera2D): void {
    const station = game.objects[0];
    if (!station || !station.active || station.kind !== 'station') return;
    if (!stationGateVisible(station.basis, station.pos, cam.eye)) return;
    const ctx = this.hud;
    const { W, H } = this;
    const hostile = (station.hostility & 0x04) !== 0;
    const glowCol = hostile ? '255, 70, 50' : '255, 150, 40';
    const coreCol = hostile ? '255, 200, 180' : '255, 240, 190';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < STATION_GATE_CORNERS.length; i++) {
      const k = landingLightIntensity(this.time, i, STATION_GATE_CORNERS.length);
      if (k <= 0.01) continue;
      const wp = stationGateCornerWorld(station.basis, station.pos, STATION_GATE_CORNERS[i]);
      const p = project2D(cam, wp);
      if (!p.visible) continue;
      // Размер огня масштабируется с проекцией, но не исчезает вдали.
      const base = Math.max(1.6, Math.min(26, (cam.focal * 0.014) / p.z));
      const glowR = base * (2.2 + 1.0 * k);
      if (p.x < -glowR || p.x > W + glowR || p.y < -glowR || p.y > H + glowR) continue;
      const alpha = 0.3 + 0.7 * k;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
      g.addColorStop(0, `rgba(${coreCol}, ${0.95 * k})`);
      g.addColorStop(0.25, `rgba(${glowCol}, ${0.55 * alpha})`);
      g.addColorStop(0.6, `rgba(${glowCol}, ${0.18 * alpha})`);
      g.addColorStop(1, `rgba(${glowCol}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
      ctx.fill();
      // Яркая точка в центре вспышки
      ctx.fillStyle = `rgba(${coreCol}, ${Math.min(1, 1.1 * k)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.9, base * 0.45 * (0.5 + 0.5 * k)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Мигающие маячки на больших астероидах с шахтой. */
  private drawAsteroidBeacons(game: Game, cam: Camera2D): void {
    const ctx = this.hud;
    const { W, H } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < game.stationaryObjects.length; i++) {
      const o = game.stationaryObjects[i];
      if (!o || !o.active || o.exploding || o.special !== 'miningAsteroid') continue;
      const k = asteroidBeaconIntensity(this.time, i * 0.37);
      if (k <= 0.02) continue;
      const wp = asteroidBeaconWorld(o);
      const p = project2D(cam, wp);
      if (!p.visible) continue;
      const base = Math.max(1.8, Math.min(20, (cam.focal * Math.max(0.5, o.radius * 0.12)) / p.z));
      const glowR = base * (2.2 + 1.2 * k);
      if (p.x < -glowR || p.x > W + glowR || p.y < -glowR || p.y > H + glowR) continue;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
      g.addColorStop(0, `rgba(255, 232, 220, ${0.95 * k})`);
      g.addColorStop(0.22, `rgba(255, 86, 60, ${0.6 * k})`);
      g.addColorStop(0.6, `rgba(255, 50, 30, ${0.18 * k})`);
      g.addColorStop(1, 'rgba(255, 40, 20, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 235, 225, ${Math.min(1, 1.1 * k)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.9, base * 0.42 * (0.5 + 0.5 * k)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Рамка вокруг объекта, выбранного на тактической карте системы. */
  private drawMapSelectionFrame(game: Game, cam: Camera2D): void {
    const sel = game.getSelectedMapObject();
    if (!sel) return;
    const ctx = this.hud;
    const { W, H } = this;
    const box = selectionFrameBox(
      sel.pos, sel.radius, cam.eye, cam.right, cam.down, cam.forward, cam.focal, W, H,
    );
    const color = sel.color || '#6fe3ff';
    const pulse = 0.82 + 0.18 * Math.sin(this.time * 5.2);
    const dist = len(sub(sel.pos, game.player.pos));
    const title = sel.title.toUpperCase();
    const label = `${title} · ${dist.toFixed(1)}`;
    const x = box.x;
    const y = box.y;
    const s = box.size;
    ctx.save();
    // Тонкая внешняя рамка и угловые скобки.
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35 * pulse;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - s, y - s, s * 2, s * 2);
    ctx.globalAlpha = pulse;
    ctx.lineWidth = 2.2;
    const c = Math.max(5, Math.min(s * 0.4, 14));
    ctx.beginPath();
    ctx.moveTo(x - s, y - s + c); ctx.lineTo(x - s, y - s); ctx.lineTo(x - s + c, y - s);
    ctx.moveTo(x + s - c, y - s); ctx.lineTo(x + s, y - s); ctx.lineTo(x + s, y - s + c);
    ctx.moveTo(x + s, y + s - c); ctx.lineTo(x + s, y + s); ctx.lineTo(x + s - c, y + s);
    ctx.moveTo(x - s + c, y + s); ctx.lineTo(x - s, y + s); ctx.lineTo(x - s, y + s - c);
    ctx.stroke();
    if (box.clamped) {
      // Стрелка наружу, к объекту за краем экрана.
      const ax = x + box.dirX * (s + 3);
      const ay = y + box.dirY * (s + 3);
      const px = -box.dirY;
      const py = box.dirX;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(ax + box.dirX * 9, ay + box.dirY * 9);
      ctx.lineTo(ax + px * 5, ay + py * 5);
      ctx.lineTo(ax - px * 5, ay - py * 5);
      ctx.closePath();
      ctx.fill();
    }
    // Подпись с названием и дистанцией.
    ctx.font = '700 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const lx = Math.max(tw / 2 + 8, Math.min(W - tw / 2 - 8, x));
    let ly = y - s - 12;
    if (ly < 16) ly = y + s + 14;
    if (ly > H - 12) ly = y - s - 12;
    ctx.fillStyle = 'rgba(4, 10, 22, 0.78)';
    roundRect(ctx, lx - tw / 2 - 6, ly - 9, tw + 12, 18, 5);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.fillText(label, lx, ly + 0.5);
    ctx.restore();
  }

  /** Вспышки/кольца/шлейфы входа и выхода из гиперперехода и J-режима у кораблей. */
  private drawWarpFx(game: Game, cam: Camera2D): void {
    const ctx = this.hud;
    for (const o of game.getRenderObjects()) {
      const anim = o.jumpAnim;
      const launchOrDock = !anim && (o.trafficStage === 'launch' || o.trafficStage === 'dock');
      if (!anim && !launchOrDock) continue;
      const p = project2D(cam, o.pos);
      if (!p.visible) continue;
      // Радиус эффекта ограничен: корабль, появившийся вплотную к камере,
      // иначе рисовал бы кольца/шлейф на весь экран.
      const rad = Math.min(this.H * 0.22, Math.max(9, (cam.focal * Math.max(0.7, o.radius * 2.2)) / Math.max(0.5, p.z)));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (anim) {
        const t = Math.min(1, anim.elapsed / Math.max(1, anim.duration));
        const fade = Math.sin(Math.PI * Math.min(1, t * 1.02));
        if (fade <= 0.001) { ctx.restore(); continue; }
        if (anim.kind === 'hyper') {
          const cr = '170, 210, 255';
          // центральная вспышка
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 2.6);
          g.addColorStop(0, `rgba(255, 255, 255, ${0.85 * fade})`);
          g.addColorStop(0.3, `rgba(${cr}, ${0.55 * fade})`);
          g.addColorStop(1, `rgba(${cr}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad * 2.6, 0, Math.PI * 2);
          ctx.fill();
          // кольца гиперпространства: на входе расходятся, на выходе сходятся
          for (let k = 0; k < 3; k++) {
            const tt = (t + k / 3) % 1;
            const rr = anim.dir === 'in' ? tt : 1 - tt;
            const ringR = rad * (0.5 + rr * 2.4);
            const ringA = 0.55 * fade * (1 - Math.abs(0.5 - tt) * 1.4);
            ctx.strokeStyle = `rgba(${cr}, ${Math.max(0, ringA)})`;
            ctx.lineWidth = 1.5 + 2 * fade;
            ctx.beginPath();
            ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2);
            ctx.stroke();
          }
          // радиальные лучи
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2 + t * 1.8;
            const r1 = rad * (0.3 + 0.3 * t);
            const r2 = rad * (1.0 + 1.8 * t);
            ctx.strokeStyle = `rgba(${cr}, ${0.4 * fade})`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1);
            ctx.lineTo(p.x + Math.cos(a) * r2, p.y + Math.sin(a) * r2);
            ctx.stroke();
          }
        } else {
          // J-режим: направленный звёздный след вдоль курса.
          // Радиус свечения/хвоста ограничен отдельно, чтобы близкий корабль
          // не рисовал полосу через половину экрана.
          const cr = '130, 190, 255';
          const jr = Math.min(rad, 90);
          const p1 = project2D(cam, add(o.pos, scale(o.basis.f, -8)));
          const p2 = project2D(cam, add(o.pos, scale(o.basis.f, 8)));
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, jr * 1.5);
          g.addColorStop(0, `rgba(255, 255, 255, ${0.7 * fade})`);
          g.addColorStop(0.35, `rgba(${cr}, ${0.4 * fade})`);
          g.addColorStop(1, `rgba(${cr}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, jr * 1.5, 0, Math.PI * 2);
          ctx.fill();
          if (p1.visible && p2.visible) {
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const dlen = Math.hypot(dx, dy) || 1;
            const ux = dx / dlen;
            const uy = dy / dlen;
            const trail = Math.min(170, jr * (anim.dir === 'out' ? 1.8 + t * 2.6 : 3.4 - t * 2.4));
            const grad = ctx.createLinearGradient(
              p.x - ux * trail, p.y - uy * trail,
              p.x + ux * trail * 0.4, p.y + uy * trail * 0.4,
            );
            grad.addColorStop(0, `rgba(${cr}, 0)`);
            grad.addColorStop(0.6, `rgba(${cr}, ${0.55 * fade})`);
            grad.addColorStop(1, `rgba(255, 255, 255, ${0.8 * fade})`);
            ctx.strokeStyle = grad;
            ctx.lineWidth = Math.min(18, Math.max(2, jr * 0.22));
            ctx.beginPath();
            ctx.moveTo(p.x - ux * trail, p.y - uy * trail);
            ctx.lineTo(p.x + ux * trail * 0.4, p.y + uy * trail * 0.4);
            ctx.stroke();
            for (const sgn of [-1, 1]) {
              const ox = -uy * sgn * jr * 0.35;
              const oy = ux * sgn * jr * 0.35;
              ctx.strokeStyle = `rgba(${cr}, ${0.35 * fade})`;
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(p.x + ox - ux * trail * 0.7, p.y + oy - uy * trail * 0.7);
              ctx.lineTo(p.x + ox, p.y + oy);
              ctx.stroke();
            }
          }
        }
      } else {
        // Появление из станции (launch) или заход в неё (dock)
        const maxT = o.trafficStage === 'launch' ? TRAFFIC_LAUNCH_FRAMES : TRAFFIC_DOCK_FRAMES;
        const t = 1 - Math.min(1, Math.max(0, (o.trafficTimer ?? 0) / maxT));
        const fade = Math.sin(Math.PI * Math.min(1, t));
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 2.2);
        g.addColorStop(0, `rgba(255, 255, 255, ${0.6 * fade})`);
        g.addColorStop(0.35, `rgba(140, 200, 255, ${0.35 * fade})`);
        g.addColorStop(1, 'rgba(140, 200, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(170, 220, 255, ${0.5 * fade})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad * (0.9 + t * 1.3), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** Полноэкранный эффект входа/выхода игрока в гиперпрыжок или J-режим. */
  private drawPlayerWarpFx(game: Game): void {
    const fx = game.player.warpFx;
    if (!fx || game.mode !== 'flight') return;
    const ctx = this.hud;
    const { W, H } = this;
    const t = Math.min(1, fx.elapsed / Math.max(1, fx.duration));
    const alpha = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
    if (alpha <= 0.001) return;
    const cx = W / 2;
    const cy = H / 2;
    const maxR = Math.hypot(W, H) / 2;
    const col = fx.kind === 'hyper' ? '170, 120, 255' : '130, 200, 255';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const flashR = maxR * (fx.dir === 'in' ? 0.4 + 0.5 * t : 1 - 0.4 * t);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, flashR);
    g.addColorStop(0, `rgba(255, 255, 255, ${0.38 * alpha})`);
    g.addColorStop(0.35, `rgba(${col}, ${0.25 * alpha})`);
    g.addColorStop(1, `rgba(${col}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // кольцо
    const r = maxR * (fx.dir === 'in' ? 0.15 + 0.75 * t : 0.9 - 0.75 * t);
    ctx.strokeStyle = `rgba(${col}, ${0.55 * alpha})`;
    ctx.lineWidth = 2 + 3 * alpha;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    // лучи
    const rays = fx.kind === 'j' ? 26 : 18;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + (fx.kind === 'j' ? i * 0.17 : t * 2);
      const r1 = maxR * (0.25 + 0.1 * ((i * 37) % 5));
      const r2 = r1 + maxR * (0.25 + 0.35 * t) * (0.5 + ((i * 53) % 7) / 10);
      ctx.strokeStyle = `rgba(${col}, ${0.3 * alpha})`;
      ctx.lineWidth = 1.2 + (fx.kind === 'j' ? 1 : 0);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Подписи над кораблями (Alt): тип, энергия, капитан. */
  private drawShipLabels(game: Game, cam: Camera2D): void {
    const ctx = this.hud;
    const { W, H } = this;
    const objs = game.getRenderObjects();
    // Сначала дальние, потом ближние, чтобы ближние подписи перекрывали дальние.
    const items = objs
      .filter((o) => o.kind !== 'missile')
      .map((o) => ({ o, p: project2D(cam, o.pos) }))
      .filter((it) => it.p.visible && it.p.z > 0.8)
      .filter((it) => it.p.x > -90 && it.p.x < W + 90 && it.p.y > -70 && it.p.y < H + 50)
      .sort((a, b) => b.p.z - a.p.z);

    for (const { o, p } of items) {
      const screenRad = Math.min(H * 0.32, (cam.focal * o.radius) / p.z);
      let lines: Array<{ text: string; color: string; bold?: boolean }>;
      if (o.special === 'miningAsteroid') {
        // Шахта на астероиде: название, добываемый ресурс, описание и защита.
        lines = [
          { text: o.customTitle ?? o.model.title, color: '#ffd166', bold: true },
          { text: `Добыча: ${o.resource ?? '—'}`, color: '#ffe9a8' },
          { text: o.customDescription ?? o.model.description, color: '#b9e2ff' },
          { text: 'Защита: 4 лазерные турели · неразрушим', color: '#9fe0ff' },
        ];
      } else {
        lines = [
          { text: o.customTitle ?? o.model.title, color: '#e8f4ff', bold: true },
        ];
        if (o.kind === 'ship' || o.kind === 'station') {
          lines.push({
            text: `Фракция: ${factionName(o.faction)}`,
            color: FACTIONS[o.faction]?.scannerColor ?? '#b9e2ff',
          });
        }
        lines.push(
          { text: `Энергия: ${Math.max(0, o.energy)} / ${o.maxEnergy}`, color: '#b9e2ff' },
          { text: `Капитан: ${o.captain || '—'}`, color: '#ffd166' },
        );
      }
      ctx.save();
      ctx.font = '600 10.5px "Segoe UI", sans-serif';
      let w = 0;
      for (const l of lines) {
        ctx.font = `600 ${l.bold ? 11 : 10}px "Segoe UI", sans-serif`;
        w = Math.max(w, ctx.measureText(l.text).width);
      }
      const padX = 8;
      const lineH = 15;
      const boxW = Math.min(W - 8, Math.ceil(w + padX * 2));
      const boxH = lineH * lines.length + 9;
      let bx = Math.max(4, Math.min(W - boxW - 4, p.x - boxW / 2));
      let by = p.y - screenRad - boxH - 10;
      if (by < 6) by = p.y + screenRad + 10; // если сверху не помещается — под объектом
      by = Math.max(4, Math.min(H - boxH - 4, by));

      // фон и рамка
      ctx.fillStyle = 'rgba(6, 11, 26, 0.86)';
      roundRect(ctx, bx, by, boxW, boxH, 6);
      ctx.fill();
      const hostile = (o.hostility & 0x04) !== 0;
      ctx.strokeStyle = hostile ? 'rgba(255, 120, 110, 0.65)' : 'rgba(120, 200, 255, 0.5)';
      ctx.lineWidth = 1;
      roundRect(ctx, bx, by, boxW, boxH, 6);
      ctx.stroke();

      // текст
      ctx.textAlign = 'left';
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        ctx.font = `600 ${l.bold ? 11 : 10}px "Segoe UI", sans-serif`;
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, bx + padX, by + 16 + i * lineH, boxW - padX * 2);
      }

      // соединительная линия от подписи к объекту
      ctx.strokeStyle = 'rgba(150, 200, 255, 0.25)';
      ctx.beginPath();
      ctx.moveTo(p.x, by > p.y ? by : by + boxH);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCrosshair(game: Game, _cam: Camera2D): void {
    const ctx = this.hud;
    const { W, H } = this;
    const cx = W / 2;
    const cy = H / 2;
    const laser = game.commander.lasers[game.getViewLaserIndex()] ?? 0;
    const color = laser ? 'rgba(255, 100, 100, 0.85)' : 'rgba(150, 180, 220, 0.45)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    const gap = 8;
    const l = 12;
    ctx.beginPath();
    ctx.moveTo(cx - gap - l, cy); ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + l, cy);
    ctx.moveTo(cx, cy - gap - l); ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + l);
    ctx.stroke();
    // центральная точка
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawTargetMarker(game: Game, cam: Camera2D): void {
    const p = game.player;
    if (p.aimState !== 2 || !p.missileTarget) return;
    const obj = p.missileTarget === CRUISER_TARGET_SLOT
      ? game.policeCruiser
      : p.missileTarget <= STATIONARY_SLOT_BASE
        ? game.stationaryObjects[STATIONARY_SLOT_BASE - p.missileTarget]
        : game.objects[p.missileTarget];
    if (!obj || !obj.active || obj.exploding) return;
    const proj = project2D(cam, obj.pos);
    if (!proj.visible) return;
    const rad = Math.max(12, (cam.focal * obj.radius) / proj.z + 8);
    const ctx = this.hud;
    ctx.strokeStyle = 'rgba(255, 220, 90, 0.95)';
    ctx.lineWidth = 2;
    const x = proj.x, y = proj.y, s = rad;
    ctx.beginPath();
    ctx.moveTo(x - s, y - s + 6); ctx.lineTo(x - s, y - s); ctx.lineTo(x - s + 6, y - s);
    ctx.moveTo(x + s - 6, y - s); ctx.lineTo(x + s, y - s); ctx.lineTo(x + s, y - s + 6);
    ctx.moveTo(x + s, y + s - 6); ctx.lineTo(x + s, y + s); ctx.lineTo(x + s - 6, y + s);
    ctx.moveTo(x - s + 6, y + s); ctx.lineTo(x - s, y + s); ctx.lineTo(x - s, y + s - 6);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 225, 120, 0.95)';
    ctx.font = '600 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((obj.customTitle ?? obj.model.title).toUpperCase(), x, y - s - 8);
  }

  /**
   * Указатель направления к цели задания «особый астероид»: круговой маркер
   * в правом верхнем углу со стрелкой на цель и расстоянием.
   */
  /** Указатели направления: цель на карте системы и цель задания. */
  private drawWaypoints(game: Game, mapRect: { x: number; y: number; w: number; h: number }, compact: boolean): void {
    const ctx = this.hud;
    const { W } = this;
    const markers: Array<{ pos: Vec3; label: string; color: string }> = [];
    const nav = game.getNavTarget();
    if (nav) {
      markers.push({
        pos: nav.pos,
        label: `ЦЕЛЬ: ${nav.title.toUpperCase()}`,
        color: '#6fe3ff',
      });
    }
    const job = game.getJobObjective();
    if (job) {
      const dup = !!nav && len(sub(nav.pos, job.pos)) < 0.6;
      if (!dup) {
        markers.push({
          pos: job.pos,
          label: `${job.label}${job.progress ? ` ${job.progress}` : ''}`,
          color: job.kind === 'asteroid' ? '#ffd166' : '#ffe066',
        });
      }
    }
    if (markers.length === 0) return;
    const vb = game.getViewBasis();
    const eye = game.getCameraEye();
    const cx = W - (compact ? 54 : 72);
    const R = compact ? 20 : 26;
    const step = compact ? 86 : 96;
    let cy = mapRect.y + mapRect.h + (compact ? 42 : 52);
    for (const m of markers) {
      const rel = sub(m.pos, eye);
      const rx = dot(rel, vb.r);
      const rz = dot(rel, vb.f);
      const dist = len(sub(m.pos, game.player.pos));
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R + 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(6, 12, 24, 0.72)';
      ctx.fill();
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Стрелка: вперёд по текущему виду — вверх экрана.
      let dx = rx;
      let dy = -rz;
      let dl = Math.hypot(dx, dy);
      if (dl < 1e-4) { dx = 0; dy = 1; dl = 1; }
      dx /= dl;
      dy /= dl;
      const px = -dy;
      const py = dx;
      const tip = R - 2;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(cx + dx * tip, cy + dy * tip);
      ctx.lineTo(cx + dx * (tip - 12) + px * 6.5, cy + dy * (tip - 12) + py * 6.5);
      ctx.lineTo(cx + dx * (tip - 16), cy + dy * (tip - 16));
      ctx.lineTo(cx + dx * (tip - 12) - px * 6.5, cy + dy * (tip - 12) - py * 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'right';
      ctx.font = `700 ${compact ? 9 : 10.5}px "Segoe UI", sans-serif`;
      ctx.fillStyle = m.color;
      ctx.fillText(m.label, W - 10, cy + R + 17);
      ctx.font = `600 ${compact ? 9 : 11}px "Segoe UI", sans-serif`;
      ctx.fillStyle = 'rgba(210, 235, 255, 0.92)';
      ctx.fillText(dist.toFixed(1), W - 10, cy + R + 31);
      ctx.restore();
      cy += step;
    }
  }

  /** Сигнализация угрозы столкновения: пульсирующая красная рамка и баннер. */
  private drawCollisionAlarm(game: Game): void {
    if (!game.collisionAlarmActive) return;
    const ctx = this.hud;
    const { W, H } = this;
    const pulse = 0.55 + 0.45 * Math.sin(this.time * 16);
    ctx.save();
    // Красная рамка по краям экрана.
    ctx.strokeStyle = `rgba(255, 70, 55, ${0.32 + 0.38 * pulse})`;
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, W - 6, H - 6);
    const title = 'СИГНАЛИЗАЦИЯ: УГРОЗА СТОЛКНОВЕНИЯ';
    const sub = game.collisionAlarmLabel ? `ЦЕЛЬ: ${game.collisionAlarmLabel}` : '';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    let titleFont = W < 560 ? 12 : 16;
    let subFont = W < 560 ? 10 : 12;
    const maxW = Math.max(160, W - 80);
    const measure = (): { tw: number; sw: number } => {
      ctx.font = `700 ${titleFont}px "Segoe UI", sans-serif`;
      const tw = ctx.measureText(title).width;
      ctx.font = `700 ${subFont}px "Segoe UI", sans-serif`;
      const sw = ctx.measureText(sub).width;
      return { tw, sw };
    };
    let m = measure();
    while (m.tw > maxW - 24 && titleFont > 9) {
      titleFont -= 0.5;
      m = measure();
    }
    const boxW = Math.min(maxW, Math.max(m.tw, m.sw) + 30);
    const boxH = (sub ? 46 : 30);
    const cx = W / 2;
    const cy = Math.max(110, Math.min(H * 0.22, 190));
    const bx = cx - boxW / 2;
    const by = cy - boxH / 2;
    ctx.fillStyle = `rgba(50, 6, 8, ${0.72 + 0.16 * pulse})`;
    roundRect(ctx, bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 90, 70, ${0.65 + 0.35 * pulse})`;
    ctx.lineWidth = 1.6;
    roundRect(ctx, bx, by, boxW, boxH, 8);
    ctx.stroke();
    // Треугольник предупреждения слева от текста.
    const tx = bx + 16;
    const ty = cy;
    ctx.fillStyle = `rgba(255, 110, 80, ${0.8 + 0.2 * pulse})`;
    ctx.beginPath();
    ctx.moveTo(tx, ty - 8);
    ctx.lineTo(tx + 8, ty + 6);
    ctx.lineTo(tx - 8, ty + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(40, 4, 4, 0.9)';
    ctx.font = '700 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', tx, ty + 2);
    // Заголовок и цель (текст сдвинут правее значка).
    ctx.textAlign = 'left';
    ctx.font = `700 ${titleFont}px "Segoe UI", sans-serif`;
    ctx.fillStyle = `rgba(255, 120, 100, ${0.8 + 0.2 * pulse})`;
    const textX = bx + 30;
    ctx.fillText(title, textX, cy + (sub ? -8 : 0), maxW - 44);
    if (sub) {
      ctx.font = `700 ${subFont}px "Segoe UI", sans-serif`;
      ctx.fillStyle = '#ffd166';
      ctx.fillText(sub, textX, cy + 10, maxW - 44);
    }
    ctx.restore();
  }

  private drawStationHint(game: Game, cam: Camera2D): void {
    const station = game.objects[0];
    if (!station || !station.active) return;
    const proj = project2D(cam, station.pos);
    if (!proj.visible) return;
    const ctx = this.hud;
    const d = len(sub(station.pos, game.player.pos));
    if (d < 25) {
      const rad = Math.max(30, (cam.focal * station.radius) / proj.z);
      const labelY = proj.y - rad - 12 < 150 ? proj.y + rad + 22 : proj.y - rad - 12;
      ctx.fillStyle = station.thargoidBase ? 'rgba(255, 120, 100, 0.9)' : 'rgba(140, 230, 255, 0.85)';
      ctx.font = '600 12px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      const label = (station.customTitle ?? 'СТАНЦИЯ').toUpperCase();
      ctx.fillText(`${label} · ${d.toFixed(1)}`, proj.x, labelY);
    }
  }

  private drawMessages(game: Game, top = 70): void {
    const ctx = this.hud;
    const { W } = this;
    let y = top;
    ctx.textAlign = 'center';
    ctx.font = '600 14px "Segoe UI", sans-serif';
    for (const m of game.messages) {
      const lines = m.text.split('\n');
      const alpha = Math.min(1, m.frames / 30);
      for (const line of lines) {
        ctx.fillStyle = `rgba(0,0,0,${0.45 * alpha})`;
        const tw = ctx.measureText(line).width;
        roundRect(ctx, W / 2 - tw / 2 - 10, y - 15, tw + 20, 21, 6);
        ctx.fill();
        ctx.fillStyle = m.color ? hexWithAlpha(m.color, alpha) : `rgba(255,255,255,${alpha})`;
        ctx.fillText(line, W / 2, y);
        y += 22;
      }
      y += 4;
    }
    if (game.hudMessageFrames > 0) {
      ctx.font = '700 16px "Segoe UI", sans-serif';
      const tw = ctx.measureText(game.hudMessage).width;
      ctx.fillStyle = 'rgba(10, 16, 30, 0.75)';
      roundRect(ctx, W / 2 - tw / 2 - 16, 28, tw + 32, 30, 10);
      ctx.fill();
      ctx.fillStyle = 'rgba(160, 220, 255, 0.95)';
      ctx.fillText(game.hudMessage, W / 2, 49);
    }
  }

  private drawInstruments(game: Game, cam: Camera2D): void {
    const ctx = this.hud;
    const { W, H } = this;
    const p = game.player;
    const panelH = Math.min(178, H * 0.28);
    const top = H - panelH;

    // полупрозрачная нижняя панель
    const g = ctx.createLinearGradient(0, top - 30, 0, H);
    g.addColorStop(0, 'rgba(4, 8, 20, 0)');
    g.addColorStop(0.4, 'rgba(4, 8, 20, 0.72)');
    g.addColorStop(1, 'rgba(4, 8, 20, 0.94)');
    ctx.fillStyle = g;
    ctx.fillRect(0, top - 30, W, panelH + 30);

    const small = W < 720;
    const fontSize = small ? 9 : 11;
    ctx.font = `600 ${fontSize}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'left';

    // --- левая панель: скорость, топливо, нагрев
    const lx = small ? 10 : 24;
    const lw = Math.min(190, W * 0.23);
    let ly = top + 10;
    const speedFrac = Math.min(1, p.flightSpeed / 31);
    bar(ctx, lx, ly, lw, 10, speedFrac, '#59c7ff', `СКОРОСТЬ ${p.flightSpeed}`);
    ly += 30;
    bar(ctx, lx, ly, lw, 10, Math.min(1, game.commander.fuel / 70), '#6ee7a8', `ТОПЛИВО ${(game.commander.fuel / 10).toFixed(1)} СВ.ЛЕТ`);
    ly += 30;
    bar(ctx, lx, ly, lw, 10, Math.min(1, p.laserHeat / 160), p.laserHeat > 120 ? '#ff6b6b' : '#ffc861', `НАГРЕВ ЛАЗЕРА`);
    ly += 30;
    // индикатор рыскания/тангажа
    ctx.fillStyle = 'rgba(170, 200, 240, 0.75)';
    ctx.font = `600 ${fontSize}px "Segoe UI", sans-serif`;
    ctx.fillText(`РЫСКАНИЕ ${p.flightYaw > 0 ? '+' : ''}${p.flightYaw}  ТАНГАЖ ${p.flightPitch > 0 ? '+' : ''}${p.flightPitch}`, lx, ly + 6);

    // --- правая панель: щиты, энергия, ракеты
    const rw = Math.min(190, W * 0.23);
    const rx = W - rw - lx;
    let ry = top + 10;
    bar(ctx, rx, ry, rw, 10, p.frontShield / 160, p.frontShield < 50 ? '#ff6b6b' : '#7aa7ff', `ПЕРЕДНИЙ ЩИТ ${Math.round(p.frontShield)}`);
    ry += 30;
    bar(ctx, rx, ry, rw, 10, p.rearShield / 160, p.rearShield < 50 ? '#ff6b6b' : '#7aa7ff', `ЗАДНИЙ ЩИТ ${Math.round(p.rearShield)}`);
    ry += 30;
    // энергия — 4 банка
    ctx.fillStyle = 'rgba(170, 200, 240, 0.8)';
    ctx.fillText('ЭНЕРГИЯ', rx, ry + 2);
    ry += 8;
    const bw = (rw - 6) / 4;
    for (let i = 0; i < 4; i++) {
      const frac = p.energy[i] / 160;
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      roundRect(ctx, rx + i * (bw + 2), ry, bw, 8, 2);
      ctx.fill();
      ctx.fillStyle = frac < 0.25 ? '#ff6b6b' : '#8be28b';
      roundRect(ctx, rx + i * (bw + 2), ry, bw * frac, 8, 2);
      ctx.fill();
    }
    ry += 24;
    ctx.fillStyle = 'rgba(170, 200, 240, 0.8)';
    const viewNames = ['ПЕРЕД', 'ЗАД', 'ЛЕВО', 'ПРАВО', 'ТРЕТЬЕ ЛИЦО'];
    ctx.fillText(`ВИД: ${viewNames[game.view] ?? viewNames[0]}  РАКЕТЫ: ${game.commander.missiles}`, rx, ry + 6);
    if (p.ecmTimer > 0) {
      ctx.fillStyle = '#ffd166';
      ctx.fillText('E.C.M. АКТИВНА', rx, ry + 24);
    }
    if (p.aimState !== 0) {
      ctx.fillStyle = p.aimState === 2 ? '#ffe066' : '#9ad';
      ctx.fillText(p.aimState === 2 ? 'ЦЕЛЬ ЗАХВАЧЕНА' : 'ПОИСК ЦЕЛИ', rx, ry + (p.ecmTimer > 0 ? 42 : 24));
    }
    if (p.cloakActive) {
      ctx.fillStyle = '#c9a2ff';
      ctx.fillText('МАСКИРОВКА ВКЛ', rx, ry + 42);
    }

    // --- сканер по центру
    const scx = W / 2;
    const scy = top + panelH * 0.55;
    const rxEl = Math.min(190, W * 0.2);
    const ryEl = Math.min(62, panelH * 0.36);
    this.drawScanner(game, scx, scy, rxEl, ryEl);

    // компас — направление на станцию
    const station = game.objects[0];
    if (station && station.active) {
      const rel = sub(station.pos, p.pos);
      const lx2 = dot(rel, p.basis.r);
      const lz2 = dot(rel, p.basis.f);
      const ang = Math.atan2(lx2, lz2);
      const compassR = 22;
      const ccx = W / 2;
      const ccy = top - 6;
      if (ccy > 40) {
        ctx.strokeStyle = 'rgba(120, 170, 230, 0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(ccx, ccy, compassR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(120, 220, 255, 0.95)';
        ctx.beginPath();
        ctx.arc(ccx + Math.sin(ang) * (compassR - 5), ccy - Math.cos(ang) * (compassR - 5), 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(130, 170, 220, 0.55)';
        ctx.font = `600 ${fontSize}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(station.thargoidBase ? 'БАЗА' : 'СТАНЦИЯ', ccx, ccy + compassR + 11);
      }
    }
    void cam;
  }

  private drawScanner(game: Game, cx: number, cy: number, rx: number, ry: number): void {
    const ctx = this.hud;
    // фон-эллипс и область отсечения: текущий путь — эллипс, клипаем по нему
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8, 16, 34, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 160, 230, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.save();
    ctx.clip();
    // сетка (внутри области сканера)
    ctx.strokeStyle = 'rgba(90, 140, 210, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.5, ry * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy); ctx.lineTo(cx + rx, cy);
    ctx.moveTo(cx, cy - ry); ctx.lineTo(cx, cy + ry);
    ctx.stroke();

    const p = game.player;
    const range = 64;
    for (const o of game.objects) {
      if (!o || !o.active || o.exploding) continue;
      const rel = sub(o.pos, p.pos);
      const lx = dot(rel, p.basis.r);
      const ly = dot(rel, p.basis.d);
      const lz = dot(rel, p.basis.f);
      const distXZ = Math.hypot(lx, lz);
      if (distXZ > range) continue;
      const bx = cx + (lx / range) * rx;
      // впереди (lz > 0) — выше центра сканера
      const by = cy - (lz / range) * ry;
      // высота стойки по Y (вверх на экране — отрицательный Y)
      const stem = Math.max(-1, Math.min(1, ly / range)) * ry * 0.55;
      const hostile = (o.hostility & 0x04) !== 0;
      let color = '#9ecbff';
      if (o.special === 'jobAsteroid') color = '#ffd166';
      else if (o.special === 'jobFragment') color = '#ffe066';
      else if (o.kind === 'station') {
        color = o.faction === 'pirates' ? FACTIONS.pirates.scannerColor
          : o.faction === 'thargoids' ? FACTIONS.thargoids.scannerColor
            : '#6fe3ff';
      } else if (o.kind === 'cargo') color = '#ffd166';
      else if (o.kind === 'missile') color = '#ff8a5c';
      else if (o.kind === 'asteroid') color = '#b9a48e';
      else if (hostile) color = '#ff6b6b';
      else color = FACTIONS[o.faction]?.scannerColor ?? '#9fe0ff';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx, by - stem);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(bx, by - stem, o.kind === 'station' || o.pirateCarrier ? 3.5 : (o.special === 'jobAsteroid' ? 3.4 : 2.4), 0, Math.PI * 2);
      ctx.fill();
    }
    // Стационарные объекты системы (большие астероиды с шахтой)
    for (const o of game.stationaryObjects) {
      if (!o || !o.active) continue;
      const rel = sub(o.pos, p.pos);
      const lx = dot(rel, p.basis.r);
      const ly = dot(rel, p.basis.d);
      const lz = dot(rel, p.basis.f);
      const distXZ = Math.hypot(lx, lz);
      if (distXZ > range) continue;
      const bx = cx + (lx / range) * rx;
      const by = cy - (lz / range) * ry;
      const stem = Math.max(-1, Math.min(1, ly / range)) * ry * 0.55;
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx, by - stem);
      ctx.stroke();
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.arc(bx, by - stem, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Полицейский крейсер-носитель у имперской станции
    const cruiser = game.policeCruiser;
    if (cruiser && cruiser.active) {
      const rel = sub(cruiser.pos, p.pos);
      const lx = dot(rel, p.basis.r);
      const ly = dot(rel, p.basis.d);
      const lz = dot(rel, p.basis.f);
      const distXZ = Math.hypot(lx, lz);
      if (distXZ <= range) {
        const bx = cx + (lx / range) * rx;
        const by = cy - (lz / range) * ry;
        const stem = Math.max(-1, Math.min(1, ly / range)) * ry * 0.55;
        const color = FACTIONS[cruiser.faction]?.scannerColor ?? '#7fb8ff';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx, by - stem);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(bx, by - stem, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.restore();
    // игрок в центре сканера
    ctx.fillStyle = 'rgba(120, 230, 180, 0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawStationBackdrop(game: Game): void {
    // В режиме станции HUD не нужен: интерфейс рисуется DOM-панелью.
    void game;
  }

  private drawGameOver(game: Game): void {
    const ctx = this.hud;
    const { W, H } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff6b6b';
    ctx.font = '700 28px "Segoe UI", sans-serif';
    ctx.fillText('КОМАНДИР ПОГИБ', W / 2, H / 2 - 30);
    ctx.fillStyle = 'rgba(230,240,255,0.9)';
    ctx.font = '500 16px "Segoe UI", sans-serif';
    ctx.fillText(game.gameoverReason, W / 2, H / 2 + 4);
    ctx.fillText(`Рейтинг: ${game.commander.rating}`, W / 2, H / 2 + 32);
  }
}

const TACTICAL_PHASE_TEXT: Record<string, string> = {
  fight: 'БОЙ', base: 'АТАКА БАЗЫ', collect: 'СБОР ИСТРЕБИТЕЛЕЙ', depart: 'УХОД ФЛОТА',
};

interface BattleTacticalRect {
  compact: boolean;
  x: number;
  y: number;
  padX: number;
  padY: number;
  boxW: number;
  boxH: number;
  titleFont: number;
  nameFont: number;
  headFont: number;
  rowFont: number;
  rowH: number;
  colGap: number;
  colW: number;
  subtitleBaseline: number;
  headerTop: number;
}

function battleTacticalRect(sum: BattleTacticalSummary, W: number): BattleTacticalRect {
  const compact = W < 760;
  const x = compact ? 8 : 22;
  const y = compact ? 134 : 70;
  const padX = compact ? 8 : 12;
  const padY = compact ? 7 : 10;
  const boxW = compact ? Math.min(W - 16, 238) : Math.min(360, W * 0.32);
  const titleFont = compact ? 9 : 10.5;
  const nameFont = compact ? 10 : 12;
  const headFont = compact ? 10 : 12;
  const rowFont = compact ? 9.5 : 11;
  const rowH = compact ? 14 : 17;
  const colGap = compact ? 10 : 16;
  const colW = (boxW - padX * 2 - colGap) / 2;
  const rows = Math.max(sum.human.rows.length, sum.thargoids.rows.length, 1);
  const subtitleBaseline = y + padY + titleFont + 4 + nameFont;
  const headerTop = subtitleBaseline + Math.ceil(nameFont * 0.85) + (compact ? 2 : 4);
  const boxH = (headerTop - y) + headFont + 6 + rows * rowH + padY - 2;
  return {
    compact, x, y, padX, padY, boxW, boxH, titleFont, nameFont, headFont,
    rowFont, rowH, colGap, colW, subtitleBaseline, headerTop,
  };
}

function bar(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  frac: number, color: string, label: string,
): void {
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = color;
  roundRect(ctx, x, y, Math.max(0, Math.min(1, frac)) * w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(180, 210, 245, 0.9)';
  ctx.font = '600 10px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 4);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function hexWithAlpha(hex: string, alpha: number): string {
  // hex вида #8ef или #rrggbb
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Заглушка для неиспользуемого импорта
void scale;

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, v * 255));
}
