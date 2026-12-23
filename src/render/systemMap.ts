// Тактическая карта системы: мини-карта в правом верхнем углу HUD
// и полноэкранная карта выбора объекта (общая отрисовка и попадание мышью).

import { PLANET_ORBIT_MAX_RADIUS, cross, dot, len, norm, sub, v3, type Game, type SystemMapObject, type Vec3 } from '../core/game';

/** Радиус карты в мировых единицах вокруг базы/станции: охватывает орбиты
 *  планет (до PLANET_ORBIT_MAX_RADIUS) и пояс шахт у главной планеты. */
export const SYSTEM_MAP_RANGE = PLANET_ORBIT_MAX_RADIUS + 500;

export interface MapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapTransform {
  cx: number;
  cy: number;
  scale: number;
  center: Vec3;
  range: number;
}

export interface DrawMapOptions {
  mini?: boolean;
  selectedId?: string | null;
  navTargetId?: string | null;
}

function mapFrame(game: Game, rect: MapRect, mini: boolean): MapTransform {
  const pad = mini ? 8 : Math.max(12, Math.min(rect.w, rect.h) * 0.045);
  const titleH = mini ? 13 : 0;
  const ix = rect.x + pad;
  const iy = rect.y + titleH + pad;
  const iw = rect.w - pad * 2;
  const ih = rect.h - titleH - pad * 2;
  const st = game.objects[0];
  const center: Vec3 = st && st.active ? { ...st.pos } : { x: 0, y: 0, z: 0 };
  const half = Math.max(8, Math.min(iw, ih) / 2);
  return {
    cx: ix + iw / 2,
    cy: iy + ih / 2,
    scale: half / SYSTEM_MAP_RANGE,
    center,
    range: SYSTEM_MAP_RANGE,
  };
}

export function projectToMap(t: MapTransform, pos: Vec3): { x: number; y: number; clamped: boolean } {
  const dx = pos.x - t.center.x;
  const dz = pos.z - t.center.z;
  const dist = Math.hypot(dx, dz);
  let k = 1;
  let clamped = false;
  if (dist > t.range) {
    k = t.range / dist;
    clamped = true;
  }
  return {
    x: t.cx + dx * k * t.scale,
    y: t.cy - dz * k * t.scale,
    clamped,
  };
}

/** Ближайший объект карты к точке (px, py) в координатах канвы. */
export function pickSystemMapObject(
  game: Game,
  rect: MapRect,
  px: number,
  py: number,
  maxPx = 20,
  mini = false,
): SystemMapObject | null {
  const t = mapFrame(game, rect, mini);
  let best: SystemMapObject | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of game.getSystemMapObjects()) {
    const p = projectToMap(t, o.pos);
    const d = Math.hypot(p.x - px, p.y - py);
    const limit = maxPx + (o.kind === 'station' ? 4 : o.kind === 'planet' ? 3 : 0);
    if (d <= limit && d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

/** Рамка выделенного на карте объекта на экране (в пикселях HUD):
 *  положение центра, полуразмер и признак прижатия к краю экрана. */
export interface SelectionFrameBox {
  x: number;
  y: number;
  size: number;
  clamped: boolean;
  /** Направление на объект от центра экрана (для стрелки у края). */
  dirX: number;
  dirY: number;
}

export function selectionFrameBox(
  pos: Vec3,
  radius: number,
  eye: Vec3,
  right: Vec3,
  down: Vec3,
  forward: Vec3,
  focal: number,
  W: number,
  H: number,
): SelectionFrameBox {
  const rel = sub(pos, eye);
  const z = dot(rel, forward);
  const rx = dot(rel, right);
  const ry = dot(rel, down);
  const margin = Math.min(Math.min(W, H) * 0.08 + 28, Math.max(12, Math.min(W, H) / 2 - 10));
  // Верхняя кромка не заходит на мини-карту, нижняя — на приборную панель.
  const topMargin = Math.max(margin, Math.min(H * 0.24, 180));
  const bottomMargin = Math.max(margin, H * 0.33);
  const left = margin;
  const rightEdge = W - margin;
  const top = Math.min(topMargin, H * 0.45);
  const bottom = Math.max(top + 8, H - bottomMargin);
  const clamp = (dx: number, dy: number, size: number): SelectionFrameBox => {
    let ux = dx;
    let uy = dy;
    const l = Math.hypot(ux, uy);
    if (l < 1e-6) {
      ux = 0;
      uy = 1;
    } else {
      ux /= l;
      uy /= l;
    }
    const cx = W / 2;
    const cy = H / 2;
    let k = Number.POSITIVE_INFINITY;
    if (ux > 1e-6) k = Math.min(k, (rightEdge - cx) / ux);
    else if (ux < -1e-6) k = Math.min(k, (left - cx) / ux);
    if (uy > 1e-6) k = Math.min(k, (bottom - cy) / uy);
    else if (uy < -1e-6) k = Math.min(k, (top - cy) / uy);
    if (!Number.isFinite(k)) k = 0;
    return {
      x: Math.max(left, Math.min(rightEdge, cx + ux * k)),
      y: Math.max(top, Math.min(bottom, cy + uy * k)),
      size,
      clamped: true,
      dirX: ux,
      dirY: uy,
    };
  };
  if (z > 0.02) {
    const sx = W / 2 + (rx / z) * focal;
    const sy = H / 2 + (ry / z) * focal;
    const projected = (focal * Math.max(radius, 0.05)) / z;
    const size = Math.max(18, Math.min(Math.min(W, H) * 0.32, projected + 8));
    const inside = sx >= left && sx <= rightEdge && sy >= top && sy <= bottom;
    if (inside) {
      return { x: sx, y: sy, size, clamped: false, dirX: 0, dirY: 0 };
    }
    return clamp(sx - W / 2, sy - H / 2, 18);
  }
  // Объект позади камеры: направление в осях камеры (вправо/вниз).
  return clamp(rx, ry, 18);
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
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

/** Нарисовать тактическую карту системы (мини или полноэкранную). */
export function drawSystemMap(
  ctx: CanvasRenderingContext2D,
  game: Game,
  rect: MapRect,
  opts: DrawMapOptions = {},
): void {
  const mini = !!opts.mini;
  const t = mapFrame(game, rect, mini);
  const half = t.range * t.scale;
  const selectedId = opts.selectedId ?? null;
  const navTargetId = opts.navTargetId ?? null;

  ctx.save();
  // Фон и рамка панели
  ctx.beginPath();
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, mini ? 9 : 12);
  if (mini) {
    ctx.fillStyle = 'rgba(4, 10, 22, 0.74)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else {
    const bg = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
    bg.addColorStop(0, 'rgba(6, 14, 30, 0.9)');
    bg.addColorStop(1, 'rgba(3, 8, 18, 0.94)');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.4)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Клип по панели
  ctx.save();
  ctx.beginPath();
  roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, mini ? 9 : 12);
  ctx.clip();

  // Кольца дальности и оси
  ctx.strokeStyle = 'rgba(110, 160, 230, 0.17)';
  ctx.lineWidth = 1;
  for (const k of [0.33, 0.66, 1]) {
    ctx.beginPath();
    ctx.arc(t.cx, t.cy, half * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(t.cx - half, t.cy);
  ctx.lineTo(t.cx + half, t.cy);
  ctx.moveTo(t.cx, t.cy - half);
  ctx.lineTo(t.cx, t.cy + half);
  ctx.stroke();

  const objects = game.getSystemMapObjects();
  const navObj = navTargetId ? objects.find((o) => o.id === navTargetId) ?? null : null;
  const player = game.player;
  const pp = projectToMap(t, player.pos);

  // Орбиты планет вокруг солнца и сам солнечный маркер (на большой карте)
  if (!mini) {
    const sun = game.celestial.find((b) => b.kind === 'sun');
    const primary = game.getPrimaryPlanet();
    if (sun && primary) {
      const sp = projectToMap(t, sun.pos);
      // Плоскость орбит системы: через солнце и главную планету (как в генераторе).
      const u = norm(sub(primary.pos, sun.pos));
      let v = cross(v3(0, 1, 0), u);
      if (len(v) < 1e-3) v = cross(v3(1, 0, 0), u);
      if (len(v) < 1e-3) v = v3(0, 0, 1);
      v = norm(v);
      ctx.save();
      ctx.strokeStyle = 'rgba(110, 160, 230, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      for (const b of game.celestial) {
        if (b.kind !== 'planet') continue;
        const orbit = len(sub(b.pos, sun.pos)) * t.scale;
        ctx.save();
        // Проекция наклонной плоскости орбит на карту (сверху, X/Z): окружность → эллипс.
        ctx.transform(u.x, -u.z, v.x, -v.z, sp.x, sp.y);
        ctx.beginPath();
        ctx.arc(0, 0, orbit, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      ctx.save();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 230, 150, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 7.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Линия от игрока к выбранной цели (на большой карте)
  if (!mini && navObj) {
    const np = projectToMap(t, navObj.pos);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(110, 227, 255, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pp.x, pp.y);
    ctx.lineTo(np.x, np.y);
    ctx.stroke();
    ctx.restore();
  }

  // Объекты
  for (const o of objects) {
    const p = projectToMap(t, o.pos);
    if (o.kind === 'station') {
      const s = mini ? 3.6 : 6.5;
      ctx.fillStyle = o.color;
      ctx.strokeStyle = 'rgba(230, 248, 255, 0.9)';
      ctx.lineWidth = mini ? 1 : 1.4;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.rect(-s, -s, s * 2, s * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = 'rgba(4, 12, 24, 0.85)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, mini ? 1.1 : 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (o.kind === 'planet') {
      // Планета: кружок с ободком атмосферы (на большой карте — с внешним кольцом)
      const s = mini ? 2.2 : 4;
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(200, 235, 255, 0.9)';
      ctx.lineWidth = mini ? 0.9 : 1.2;
      ctx.stroke();
      if (!mini) {
        ctx.strokeStyle = 'rgba(140, 200, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, s + 2.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      const s = o.kind === 'jobAsteroid'
        ? (mini ? 2.4 : 4.4)
        : (mini ? 1.9 : 3.3);
      ctx.fillStyle = o.color;
      ctx.strokeStyle = 'rgba(255, 240, 210, 0.55)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - s);
      ctx.lineTo(p.x + s, p.y);
      ctx.lineTo(p.x, p.y + s);
      ctx.lineTo(p.x - s, p.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const isSelected = selectedId === o.id;
    const isNav = navTargetId === o.id;
    if (isNav || isSelected) {
      ctx.save();
      ctx.strokeStyle = isNav ? '#6fe3ff' : '#ffffff';
      ctx.lineWidth = isSelected ? 1.8 : 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, mini ? 5.5 : (isSelected ? 12 : 10), 0, Math.PI * 2);
      ctx.stroke();
      if (isSelected) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.lineWidth = 1;
        const l = mini ? 7 : 16;
        ctx.beginPath();
        ctx.moveTo(p.x - l, p.y);
        ctx.lineTo(p.x - l + 3, p.y);
        ctx.moveTo(p.x + l - 3, p.y);
        ctx.lineTo(p.x + l, p.y);
        ctx.moveTo(p.x, p.y - l);
        ctx.lineTo(p.x, p.y - l + 3);
        ctx.moveTo(p.x, p.y + l - 3);
        ctx.lineTo(p.x, p.y + l);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Подписи на большой карте: база и выбранный/целевой объект
    if (!mini) {
      const showLabel = o.kind === 'station' || isSelected || isNav;
      if (showLabel) {
        const label = o.title.toUpperCase();
        ctx.font = '600 11px "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const tx = Math.min(rect.x + rect.w - 10 - ctx.measureText(label).width, p.x + 11);
        const ty = Math.max(rect.y + 12, Math.min(rect.y + rect.h - 12, p.y - 11));
        ctx.fillStyle = 'rgba(4, 10, 22, 0.78)';
        const tw = ctx.measureText(label).width;
        ctx.fillRect(tx - 4, ty - 8, tw + 8, 16);
        ctx.fillStyle = o.color;
        ctx.fillText(label, tx, ty);
      }
    }
  }

  // Маркер игрока — зелёный треугольник по курсу
  const f = player.basis.f;
  const heading = Math.atan2(f.x, f.z);
  ctx.save();
  ctx.translate(pp.x, pp.y);
  ctx.rotate(heading);
  const s = mini ? 4.2 : 7;
  ctx.globalAlpha = pp.clamped ? 0.65 : 1;
  ctx.fillStyle = '#6ee7a8';
  ctx.strokeStyle = 'rgba(4, 14, 10, 0.9)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.72, s * 0.8);
  ctx.lineTo(0, s * 0.4);
  ctx.lineTo(-s * 0.72, s * 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // clip

  // Заголовок мини-карты
  if (mini) {
    ctx.font = '700 8.5px "Segoe UI", sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(130, 215, 255, 0.8)';
    ctx.fillText('КАРТА СИСТЕМЫ', rect.x + 9, rect.y + 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(170, 205, 240, 0.65)';
    ctx.fillText('B', rect.x + rect.w - 9, rect.y + 12);
  }
  ctx.restore();
}
