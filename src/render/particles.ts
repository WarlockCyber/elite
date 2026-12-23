// Частицы космической пыли для ощущения движения в полёте.
// Частицы живут в мировых координатах вокруг камеры: при движении игрока
// они «летят навстречу» (обёртка в куб вокруг игрока + шлейф по сдвигу камеры).

export interface DustParticle {
  x: number;
  y: number;
  z: number;
  /** Относительный размер 0.4..1.6. */
  size: number;
  /** Яркость 0.35..1. */
  bright: number;
  /** Оттенок 0..1 (голубоватый ↔ тёплый). */
  tint: number;
  /** Базовая фаза мерцания. */
  phase: number;
}

export interface DustStreak {
  /** Экранная координата текущего положения. */
  x: number;
  y: number;
  /** Экранная координата предыдущего положения (для шлейфа). */
  px: number;
  py: number;
  z: number;
  size: number;
  alpha: number;
  tint: number;
}

function mulberry32(a: number): () => number {
  let t = a >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Создать облако пыли в кубе [-half, half]^3 (детерминированно). */
export function createDust(count: number, half: number, seed = 0x51a7): DustParticle[] {
  const rnd = mulberry32(seed);
  const out: DustParticle[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      x: (rnd() * 2 - 1) * half,
      y: (rnd() * 2 - 1) * half,
      z: (rnd() * 2 - 1) * half,
      size: 0.45 + rnd() * 1.1,
      bright: 0.35 + rnd() * 0.65,
      tint: rnd(),
      phase: rnd() * Math.PI * 2,
    });
  }
  return out;
}

/** Обернуть координату в интервал [center - half, center + half). */
export function wrapCoord(value: number, center: number, half: number): number {
  const span = half * 2;
  let rel = (value - center + half) % span;
  if (rel < 0) rel += span;
  return center + rel - half;
}

/** Удерживать все частицы в кубе вокруг точки eye (обёртка по каждой оси). */
export function wrapDustAround(particles: DustParticle[], eye: { x: number; y: number; z: number }, half: number): void {
  for (const p of particles) {
    p.x = wrapCoord(p.x, eye.x, half);
    p.y = wrapCoord(p.y, eye.y, half);
    p.z = wrapCoord(p.z, eye.z, half);
  }
}

export interface CameraLike {
  right: { x: number; y: number; z: number };
  down: { x: number; y: number; z: number };
  forward: { x: number; y: number; z: number };
  eye: { x: number; y: number; z: number };
  focal: number;
  W: number;
  H: number;
}

function project(cam: CameraLike, x: number, y: number, z: number): { x: number; y: number; z: number; visible: boolean } {
  const rx = x - cam.eye.x;
  const ry = y - cam.eye.y;
  const rz = z - cam.eye.z;
  const depth = rx * cam.forward.x + ry * cam.forward.y + rz * cam.forward.z;
  if (depth <= 0.05) return { x: 0, y: 0, z: depth, visible: false };
  const sx = rx * cam.right.x + ry * cam.right.y + rz * cam.right.z;
  const sy = rx * cam.down.x + ry * cam.down.y + rz * cam.down.z;
  return {
    x: cam.W / 2 + (cam.focal * sx) / depth,
    y: cam.H / 2 + (cam.focal * sy) / depth,
    z: depth,
    visible: true,
  };
}

/**
 * Спроецировать частицы с шлейфом: prev = положение камеры на кадр раньше
 * (eye - delta), поэтому текущее и предыдущее положение частицы на экране
 * дают отрезок, показывающий направление и скорость полёта.
 */
export function projectDust(
  particles: DustParticle[],
  cam: CameraLike,
  delta: { x: number; y: number; z: number },
  opts: { near: number; maxDist: number; maxStreak?: number; time?: number },
): DustStreak[] {
  const out: DustStreak[] = [];
  const prevCam: CameraLike = {
    ...cam,
    eye: { x: cam.eye.x - delta.x, y: cam.eye.y - delta.y, z: cam.eye.z - delta.z },
  };
  for (const p of particles) {
    const cur = project(cam, p.x, p.y, p.z);
    if (!cur.visible) continue;
    if (cur.z > opts.maxDist || cur.z < opts.near) continue;
    const pad = 80;
    if (cur.x < -pad || cur.x > cam.W + pad || cur.y < -pad || cur.y > cam.H + pad) continue;
    const prev = project(prevCam, p.x, p.y, p.z);
    let px = prev.visible ? prev.x : cur.x;
    let py = prev.visible ? prev.y : cur.y;
    // Ограничение длины шлейфа (например, при J-двигателе сдвиг 32 за кадр)
    const maxStreak = opts.maxStreak ?? 160;
    const dx = cur.x - px;
    const dy = cur.y - py;
    const len = Math.hypot(dx, dy);
    if (len > maxStreak) {
      const k = maxStreak / len;
      px = cur.x - dx * k;
      py = cur.y - dy * k;
    }
    // Затухание к краям области и на большой дистанции
    const distFade = 1 - Math.min(1, (cur.z - opts.near) / (opts.maxDist - opts.near));
    const nearFactor = Math.min(1, (cur.z - opts.near) / 1.5);
    const tw = opts.time !== undefined ? 0.85 + 0.15 * Math.sin(opts.time * 2.1 + p.phase) : 1;
    const alpha = Math.max(0, Math.min(1, p.bright * (0.25 + 0.75 * distFade) * nearFactor * tw));
    if (alpha < 0.02) continue;
    out.push({ x: cur.x, y: cur.y, px, py, z: cur.z, size: p.size, alpha, tint: p.tint });
  }
  return out;
}
