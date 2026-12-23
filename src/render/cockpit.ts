// Вид из кабины (клавиши 1..4): обрамление, остекление, части корабля
// и встроенная приборная панель. Вид от третьего лица (клавиша 5) этот слой не использует.

import type { Game } from '../core/game';
import { VIEW_FRONT, VIEW_REAR, VIEW_LEFT, VIEW_RIGHT } from '../core/game';

export type ScannerDrawer = (
  game: Game,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
) => void;

export interface CockpitLayout {
  view: number;
  compact: boolean;
  dashTop: number;
  dashH: number;
  fontSize: number;
  scanner: { cx: number; cy: number; rx: number; ry: number };
  left: { x: number; y: number; w: number; h: number };
  right: { x: number; y: number; w: number; h: number };
  compass: { cx: number; cy: number; r: number };
}

const VIEW_LABELS: Record<number, string> = {
  [VIEW_FRONT]: 'ПЕРЕДНИЙ ОБЗОР',
  [VIEW_REAR]: 'ЗАДНИЙ ОБЗОР',
  [VIEW_LEFT]: 'ЛЕВЫЙ БОРТ',
  [VIEW_RIGHT]: 'ПРАВЫЙ БОРТ',
};

const VIEW_SHORT: Record<number, string> = {
  [VIEW_FRONT]: 'ПЕРЕД',
  [VIEW_REAR]: 'ЗАД',
  [VIEW_LEFT]: 'ЛЕВО',
  [VIEW_RIGHT]: 'ПРАВО',
};

export function isCockpitView(view: number): boolean {
  return view === VIEW_FRONT || view === VIEW_REAR || view === VIEW_LEFT || view === VIEW_RIGHT;
}

export function cockpitLayout(view: number, W: number, H: number): CockpitLayout {
  const compact = W < 560;
  const rawDashH = compact ? clamp(H * 0.34, 170, 320) : clamp(H * 0.3, 210, 320);
  const dashH = Math.min(rawDashH, Math.max(80, H - 120));
  const dashTop = H - dashH;
  let shift = 0;
  if (view === VIEW_LEFT) shift = (compact ? 0.04 : 0.045) * W;
  else if (view === VIEW_RIGHT) shift = -(compact ? 0.04 : 0.045) * W;
  const rx = compact ? Math.min(62, W * 0.16) : Math.min(160, W * 0.12);
  const ry = compact ? Math.min(46, dashH * 0.24) : Math.min(66, dashH * 0.27);
  const cvx = W / 2 + shift;
  const cvy = dashTop + dashH * (compact ? 0.54 : 0.55);
  const margin = compact ? 8 : Math.max(24, W * 0.035);
  const boxW = compact ? Math.min(150, W * 0.26) : Math.min(310, W * 0.25);
  const boxY = dashTop + (compact ? 18 : 22);
  const boxH = dashH - (compact ? 28 : 36);
  const fontSize = compact ? Math.max(8, Math.min(9.5, W / 44)) : 12;
  const compassR = compact ? 10 : 15;
  const compassCy = dashTop + (compact ? 17 : 25);
  return {
    view,
    compact,
    dashTop,
    dashH,
    fontSize,
    scanner: { cx: cvx, cy: cvy, rx, ry },
    left: { x: margin, y: boxY, w: boxW, h: boxH },
    right: { x: W - margin - boxW, y: boxY, w: boxW, h: boxH },
    compass: { cx: W / 2, cy: compassCy, r: compassR },
  };
}

/** Верхняя кромка приборной панели в точке x (у каждого вида своя форма). */
export function cockpitDashEdge(
  view: number,
  x: number,
  W: number,
  H: number,
  dashTop: number,
): number {
  const t = x / Math.max(1, W);
  switch (view) {
    case VIEW_FRONT:
      return dashTop - H * 0.018 * Math.cos((t - 0.5) * Math.PI);
    case VIEW_REAR:
      return dashTop - H * 0.014 * Math.cos((t - 0.5) * Math.PI) + H * 0.008 * Math.cos((t - 0.5) * Math.PI * 2);
    case VIEW_LEFT:
      return dashTop - H * 0.02 * (1 - t) - H * 0.006 * Math.sin(Math.PI * t);
    case VIEW_RIGHT:
      return dashTop - H * 0.02 * t - H * 0.006 * Math.sin(Math.PI * t);
    default:
      return dashTop;
  }
}

/** Корпус кабины: стекло, части своего корабля, рама и основание дашборда. */
export function drawCockpitBody(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  view: number,
  layout: CockpitLayout,
  time: number,
): void {
  const { dashTop } = layout;
  drawGlass(ctx, W, H, view, dashTop);
  drawOwnShip(ctx, W, H, view, layout);
  drawGlassReflections(ctx, W, H, view, dashTop);
  drawFrame(ctx, W, H, view, layout, time);
  drawDashboard(ctx, W, H, view, layout);
}

/** Приборы внутри дашборда: сканер, шкалы, компас, статусы. */
export function drawCockpitInstruments(
  ctx: CanvasRenderingContext2D,
  game: Game,
  view: number,
  layout: CockpitLayout,
  drawScanner: ScannerDrawer,
): void {
  const { compact, fontSize } = layout;
  const p = game.player;

  // Подпись вида слева от компаса, в свободном промежутке между секциями.
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(120, 210, 255, 0.58)';
  const viewFont = Math.max(8, fontSize - 2);
  ctx.font = `700 ${viewFont}px "Segoe UI", sans-serif`;
  const labelRight = layout.compass.cx - layout.compass.r - (compact ? 6 : 14);
  const labelLeft = layout.left.x + layout.left.w + 6;
  const longText = VIEW_LABELS[view] ?? VIEW_LABELS[VIEW_FRONT];
  const shortText = VIEW_SHORT[view] ?? VIEW_SHORT[VIEW_FRONT];
  const avail = Math.max(0, labelRight - labelLeft);
  ctx.font = `700 ${viewFont}px "Segoe UI", sans-serif`;
  const viewText = ctx.measureText(compact ? shortText : longText).width <= avail
    ? (compact ? shortText : longText)
    : shortText;
  ctx.fillText(viewText, labelRight, layout.compass.cy + (compact ? 2 : 3));
  ctx.restore();

  // --- левая приборная секция: скорость, топливо, нагрев, рыскание/тангаж
  drawClusterPod(ctx, layout.left, view, compact);
  {
    const box = layout.left;
    const x = box.x + (compact ? 5 : 10);
    const w = box.w - (compact ? 10 : 20);
    let y = box.y + (compact ? 4 : 9);
    const trackH = compact ? 6 : 10;
    const rowGap = compact ? 8 : 17;
    y = drawGauge(
      ctx, x, y, w, Math.min(1, p.flightSpeed / 31), '#59c7ff',
      `СКОРОСТЬ ${p.flightSpeed}`, fontSize, trackH,
    ) + rowGap;
    y = drawGauge(
      ctx, x, y, w, Math.min(1, game.commander.fuel / 70), '#6ee7a8',
      `ТОПЛИВО ${(game.commander.fuel / 10).toFixed(1)} СВ.ЛЕТ`, fontSize, trackH,
    ) + rowGap;
    y = drawGauge(
      ctx, x, y, w, Math.min(1, p.laserHeat / 160), p.laserHeat > 120 ? '#ff6b6b' : '#ffc861',
      `НАГРЕВ ЛАЗЕРА ${Math.round(p.laserHeat)}`, fontSize, trackH,
    ) + (compact ? 10 : 14);
    const yawText = compact
      ? `РЫСК ${p.flightYaw > 0 ? '+' : ''}${p.flightYaw}  ТАНГ ${p.flightPitch > 0 ? '+' : ''}${p.flightPitch}`
      : `РЫСКАНИЕ ${p.flightYaw > 0 ? '+' : ''}${p.flightYaw}  ТАНГАЖ ${p.flightPitch > 0 ? '+' : ''}${p.flightPitch}`;
    drawFitText(ctx, yawText, x, y, w, fontSize * 0.92, 600, 'rgba(170, 205, 245, 0.82)');
  }

  // --- правая приборная секция: щиты, энергия, статус
  drawClusterPod(ctx, layout.right, view, compact);
  {
    const box = layout.right;
    const x = box.x + (compact ? 5 : 10);
    const w = box.w - (compact ? 10 : 20);
    let y = box.y + (compact ? 4 : 9);
    const trackH = compact ? 6 : 10;
    const rowGap = compact ? 8 : 17;
    y = drawGauge(
      ctx, x, y, w, p.frontShield / 160, p.frontShield < 50 ? '#ff6b6b' : '#7aa7ff',
      `ПЕРЕДНИЙ ЩИТ ${Math.round(p.frontShield)}`, fontSize, trackH,
    ) + rowGap;
    y = drawGauge(
      ctx, x, y, w, p.rearShield / 160, p.rearShield < 50 ? '#ff6b6b' : '#7aa7ff',
      `ЗАДНИЙ ЩИТ ${Math.round(p.rearShield)}`, fontSize, trackH,
    ) + rowGap;
    y = drawEnergyBanks(ctx, x, y, w, fontSize, trackH, compact, p.energy) + (compact ? 9 : 14);
    const status = `ВИД: ${VIEW_SHORT[view] ?? VIEW_SHORT[VIEW_FRONT]}  РАКЕТЫ: ${game.commander.missiles}`;
    drawFitText(ctx, status, x, y, w, fontSize * 0.95, 600, 'rgba(175, 215, 250, 0.85)');
    y += fontSize + (compact ? 4 : 6);
    const smallFont = Math.max(8, fontSize - 1);
    const statuses: Array<{ text: string; color: string }> = [];
    if (p.ecmTimer > 0) statuses.push({ text: 'E.C.M. АКТИВНА', color: '#ffd166' });
    if (p.aimState !== 0) {
      statuses.push({
        text: p.aimState === 2 ? 'ЦЕЛЬ ЗАХВАЧЕНА' : 'ПОИСК ЦЕЛИ',
        color: p.aimState === 2 ? '#ffe066' : '#9ad',
      });
    }
    if (p.cloakActive) statuses.push({ text: 'МАСКИРОВКА ВКЛ', color: '#c9a2ff' });
    for (const s of statuses) {
      if (y + smallFont > box.y + box.h - 2) break;
      drawFitText(ctx, s.text, x, y, w, smallFont, 700, s.color);
      y += smallFont + (compact ? 3 : 4);
    }
  }

  // --- сканер в бронированном гнезде
  drawScannerBezel(ctx, layout, view);
  drawScanner(game, layout.scanner.cx, layout.scanner.cy, layout.scanner.rx, layout.scanner.ry);

  // --- компас на верхней кромке панели
  drawCompass(ctx, game, layout, fontSize);
}

// ---------------------------------------------------------------- геометрия окна

function addApertureSubpath(
  ctx: CanvasRenderingContext2D,
  view: number,
  W: number,
  H: number,
  dashTop: number,
): void {
  const bottom = (x0: number, x1: number, n = 18) => {
    for (let i = 1; i <= n; i++) {
      const x = x0 + (x1 - x0) * (i / n);
      ctx.lineTo(x, cockpitDashEdge(view, x, W, H, dashTop));
    }
  };
  switch (view) {
    case VIEW_FRONT: {
      ctx.moveTo(W * 0.085, H * 0.075);
      ctx.quadraticCurveTo(W * 0.5, H * 0.01, W * 0.915, H * 0.075);
      ctx.quadraticCurveTo(W * 0.945, H * 0.34, W * 0.905, cockpitDashEdge(view, W * 0.905, W, H, dashTop));
      bottom(W * 0.905, W * 0.095);
      ctx.quadraticCurveTo(W * 0.055, H * 0.34, W * 0.085, H * 0.075);
      break;
    }
    case VIEW_REAR: {
      ctx.moveTo(W * 0.125, H * 0.082);
      ctx.lineTo(W * 0.16, H * 0.028);
      ctx.lineTo(W * 0.84, H * 0.028);
      ctx.lineTo(W * 0.875, H * 0.082);
      ctx.quadraticCurveTo(W * 0.915, H * 0.34, W * 0.895, cockpitDashEdge(view, W * 0.895, W, H, dashTop));
      bottom(W * 0.895, W * 0.105);
      ctx.quadraticCurveTo(W * 0.085, H * 0.34, W * 0.125, H * 0.082);
      break;
    }
    case VIEW_LEFT: {
      ctx.moveTo(W * 0.17, H * 0.085);
      ctx.quadraticCurveTo(W * 0.5, H * 0.02, W * 0.95, H * 0.045);
      ctx.quadraticCurveTo(W * 0.975, H * 0.34, W * 0.945, cockpitDashEdge(view, W * 0.945, W, H, dashTop));
      bottom(W * 0.945, W * 0.185);
      ctx.quadraticCurveTo(W * 0.205, H * 0.36, W * 0.17, H * 0.085);
      break;
    }
    case VIEW_RIGHT: {
      ctx.moveTo(W * 0.83, H * 0.085);
      ctx.quadraticCurveTo(W * 0.5, H * 0.02, W * 0.05, H * 0.045);
      ctx.quadraticCurveTo(W * 0.025, H * 0.34, W * 0.055, cockpitDashEdge(view, W * 0.055, W, H, dashTop));
      bottom(W * 0.055, W * 0.815);
      ctx.quadraticCurveTo(W * 0.795, H * 0.36, W * 0.83, H * 0.085);
      break;
    }
    default: {
      ctx.rect(W * 0.08, H * 0.04, W * 0.84, dashTop - H * 0.04);
      break;
    }
  }
}

function traceAperture(
  ctx: CanvasRenderingContext2D,
  view: number,
  W: number,
  H: number,
  dashTop: number,
): void {
  ctx.beginPath();
  addApertureSubpath(ctx, view, W, H, dashTop);
  ctx.closePath();
}

function traceDashboard(
  ctx: CanvasRenderingContext2D,
  view: number,
  W: number,
  H: number,
  dashTop: number,
): void {
  ctx.beginPath();
  ctx.moveTo(0, cockpitDashEdge(view, 0, W, H, dashTop));
  const n = 32;
  for (let i = 1; i <= n; i++) {
    const x = (W * i) / n;
    ctx.lineTo(x, cockpitDashEdge(view, x, W, H, dashTop));
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
}

// ---------------------------------------------------------------- остекление

function drawGlass(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  view: number,
  dashTop: number,
): void {
  ctx.save();
  traceAperture(ctx, view, W, H, dashTop);
  ctx.clip();
  // Лёгкий голубоватый тон стекла и затемнение к краям.
  const g = ctx.createLinearGradient(0, H * 0.02, 0, dashTop);
  g.addColorStop(0, 'rgba(80, 140, 200, 0.075)');
  g.addColorStop(0.38, 'rgba(35, 80, 130, 0.02)');
  g.addColorStop(1, 'rgba(8, 20, 36, 0.05)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Виньетка по краям окна.
  const vg = ctx.createRadialGradient(W / 2, H * 0.36, Math.min(W, H) * 0.18, W / 2, H * 0.36, Math.max(W, H) * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(2, 6, 14, 0.22)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  // Проецируемые на стекло шкалы по бокам от центра.
  ctx.save();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.13)';
  ctx.lineWidth = 1;
  const cx = W / 2;
  const baseY = H * 0.42;
  const tickX = Math.min(W * 0.24, 260);
  for (const side of [-1, 1]) {
    const x = cx + side * tickX;
    for (let i = -4; i <= 4; i++) {
      const y = baseY + i * H * 0.052;
      if (y > dashTop - 12 || y < H * 0.1) continue;
      const len = i === 0 ? Math.min(W * 0.035, 26) : Math.min(W * 0.02, 14);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - side * len, y);
      ctx.stroke();
    }
    // вертикальная направляющая
    ctx.beginPath();
    ctx.moveTo(x, baseY - 4 * H * 0.052);
    ctx.lineTo(x, baseY + 4 * H * 0.052);
    ctx.stroke();
  }
  // Верхние угловые метки HUD.
  const bracket = Math.min(W * 0.035, 34);
  const bx0 = W * 0.12;
  const bx1 = W * 0.88;
  const by0 = H * 0.105;
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.18)';
  for (const [x, dir] of [[bx0, 1], [bx1, -1]] as Array<[number, number]>) {
    ctx.beginPath();
    ctx.moveTo(x + dir * bracket, by0);
    ctx.lineTo(x, by0);
    ctx.lineTo(x, by0 + bracket * 0.7);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
}

function drawGlassReflections(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  view: number,
  dashTop: number,
): void {
  ctx.save();
  traceAperture(ctx, view, W, H, dashTop);
  ctx.clip();
  // Диагональные блики на стекле.
  const band = (x0: number, width: number, alpha: number) => {
    ctx.fillStyle = `rgba(185, 230, 255, ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(x0, -H * 0.05);
    ctx.lineTo(x0 + width, -H * 0.05);
    ctx.lineTo(x0 + width - W * 0.26, H * 0.8);
    ctx.lineTo(x0 - W * 0.26, H * 0.8);
    ctx.closePath();
    ctx.fill();
  };
  band(W * 0.17, W * 0.085, 0.045);
  band(W * 0.30, W * 0.022, 0.035);
  band(W * 0.78, W * 0.06, 0.025);
  ctx.restore();
}

// ---------------------------------------------------------------- свой корабль

function drawOwnShip(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  view: number,
  layout: CockpitLayout,
): void {
  const { dashTop, dashH } = layout;
  ctx.save();
  traceAperture(ctx, view, W, H, dashTop);
  ctx.clip();
  const clearance = Math.max(18, (dashTop - H * 0.52) * 0.6);
  const protrude = Math.min(H * 0.11, dashH * 0.36, clearance);
  switch (view) {
    case VIEW_FRONT:
      drawFrontNose(ctx, W, H, dashTop, protrude);
      break;
    case VIEW_REAR:
      drawRearFuselage(ctx, W, H, dashTop, protrude);
      break;
    case VIEW_LEFT:
      drawSideWing(ctx, W, H, dashTop, 'left');
      break;
    case VIEW_RIGHT:
      drawSideWing(ctx, W, H, dashTop, 'right');
      break;
    default:
      break;
  }
  ctx.restore();
}

function drawFrontNose(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  dashTop: number,
  protrude: number,
): void {
  const cx = W / 2;
  const baseY = dashTop + Math.max(6, H * 0.01);
  const tipY = dashTop - protrude;
  const half = Math.min(W * 0.15, 175);
  const shoulderX = half * 0.62;
  const shoulderY = tipY + protrude * 0.42;

  // Корневые части крыльев у нижних углов окна.
  for (const side of [-1, 1]) {
    const x = (v: number) => cx + side * v;
    const pts: Array<[number, number]> = [
      [x(W * 0.14), dashTop - H * 0.035],
      [x(W * 0.30), dashTop - H * 0.06],
      [x(W * 0.33), dashTop + H * 0.02],
      [x(W * 0.13), dashTop + H * 0.02],
    ];
    fillPoly(ctx, pts, 'rgba(16, 24, 36, 0.96)');
    ctx.strokeStyle = 'rgba(110, 160, 215, 0.32)';
    ctx.lineWidth = 1.2;
    strokePoly(ctx, pts);
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.stroke();
  }

  // Фюзеляж: две грани вдоль центрального ребра.
  const leftPts: Array<[number, number]> = [
    [cx, tipY],
    [cx - shoulderX, shoulderY],
    [cx - half, baseY],
    [cx, baseY],
  ];
  const rightPts: Array<[number, number]> = leftPts.map(([x, y]) => [cx * 2 - x, y]);
  const leftGrad = ctx.createLinearGradient(cx - half, shoulderY, cx, tipY);
  leftGrad.addColorStop(0, '#0c121c');
  leftGrad.addColorStop(1, '#25364b');
  const rightGrad = ctx.createLinearGradient(cx + half, shoulderY, cx, tipY);
  rightGrad.addColorStop(0, '#0e1622');
  rightGrad.addColorStop(1, '#31475f');
  fillPoly(ctx, leftPts, leftGrad);
  fillPoly(ctx, rightPts, rightGrad);

  // Контур и панельные линии.
  ctx.strokeStyle = 'rgba(130, 180, 230, 0.4)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  ctx.lineTo(cx - shoulderX, shoulderY);
  ctx.lineTo(cx - half, baseY);
  ctx.moveTo(cx, tipY);
  ctx.lineTo(cx + shoulderX, shoulderY);
  ctx.lineTo(cx + half, baseY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(190, 230, 255, 0.32)';
  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  ctx.lineTo(cx, baseY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(130, 180, 230, 0.18)';
  ctx.beginPath();
  ctx.moveTo(cx - half * 0.8, shoulderY + protrude * 0.2);
  ctx.lineTo(cx - half * 0.55, baseY);
  ctx.moveTo(cx + half * 0.8, shoulderY + protrude * 0.2);
  ctx.lineTo(cx + half * 0.55, baseY);
  ctx.stroke();

  // Циановые габаритные полосы и огни.
  ctx.save();
  ctx.shadowColor = 'rgba(95, 227, 255, 0.8)';
  ctx.shadowBlur = 9;
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - half * 0.86, baseY - H * 0.018);
  ctx.lineTo(cx - half * 0.58, baseY - H * 0.018);
  ctx.moveTo(cx + half * 0.86, baseY - H * 0.018);
  ctx.lineTo(cx + half * 0.58, baseY - H * 0.018);
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.fillStyle = 'rgba(150, 240, 255, 0.95)';
    ctx.beginPath();
    ctx.arc(cx + side * shoulderX * 0.86, shoulderY + protrude * 0.12, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRearFuselage(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  dashTop: number,
  protrude: number,
): void {
  const cx = W / 2;
  const baseY = dashTop + Math.max(6, H * 0.01);
  const topY = dashTop - protrude * 0.78;
  const offset = Math.min(W * 0.15, 180);
  const podW = Math.min(W * 0.085, 96);
  const podTop = dashTop - protrude * 0.48;

  // Кормовые стабилизаторы по краям.
  for (const side of [-1, 1]) {
    const x = (v: number) => cx + side * v;
    const pts: Array<[number, number]> = [
      [x(offset + podW * 1.15), dashTop - H * 0.09],
      [x(offset + podW * 1.55), dashTop - H * 0.115],
      [x(offset + podW * 1.5), dashTop + H * 0.01],
      [x(offset + podW * 0.95), dashTop + H * 0.01],
    ];
    fillPoly(ctx, pts, 'rgba(13, 20, 31, 0.96)');
    ctx.strokeStyle = 'rgba(105, 155, 210, 0.3)';
    ctx.lineWidth = 1.1;
    strokePoly(ctx, pts);
  }

  // Центральная балка.
  const spine: Array<[number, number]> = [
    [cx - W * 0.032, topY],
    [cx + W * 0.032, topY],
    [cx + W * 0.085, baseY],
    [cx - W * 0.085, baseY],
  ];
  const spineGrad = ctx.createLinearGradient(cx - W * 0.08, topY, cx + W * 0.08, baseY);
  spineGrad.addColorStop(0, '#223349');
  spineGrad.addColorStop(0.5, '#111b28');
  spineGrad.addColorStop(1, '#293d56');
  fillPoly(ctx, spine, spineGrad);
  ctx.strokeStyle = 'rgba(140, 190, 240, 0.4)';
  ctx.lineWidth = 1.2;
  strokePoly(ctx, spine);
  ctx.strokeStyle = 'rgba(190, 230, 255, 0.32)';
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(cx, baseY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.45)';
  ctx.beginPath();
  ctx.moveTo(cx - W * 0.025, topY + (baseY - topY) * 0.3);
  ctx.lineTo(cx - W * 0.065, baseY - 2);
  ctx.moveTo(cx + W * 0.025, topY + (baseY - topY) * 0.3);
  ctx.lineTo(cx + W * 0.065, baseY - 2);
  ctx.stroke();

  // Два двигательных отсека с голубым свечением.
  for (const side of [-1, 1]) {
    const px = cx + side * offset;
    const pod: Array<[number, number]> = [
      [px - podW * 0.42, podTop],
      [px + podW * 0.42, podTop],
      [px + podW * 0.55, baseY],
      [px - podW * 0.55, baseY],
    ];
    const pg = ctx.createLinearGradient(px, podTop, px, baseY);
    pg.addColorStop(0, '#1a2637');
    pg.addColorStop(1, '#080d15');
    fillPoly(ctx, pod, pg);
    ctx.strokeStyle = 'rgba(130, 180, 230, 0.36)';
    ctx.lineWidth = 1.2;
    strokePoly(ctx, pod);
    const gy = podTop + (baseY - podTop) * 0.5;
    const glow = ctx.createRadialGradient(px, gy, 0, px, gy, podW * 0.55);
    glow.addColorStop(0, 'rgba(190, 240, 255, 0.42)');
    glow.addColorStop(0.45, 'rgba(95, 227, 255, 0.16)');
    glow.addColorStop(1, 'rgba(95, 227, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(px, gy, podW * 0.55, (baseY - podTop) * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 235, 255, 0.55)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(px, gy, podW * 0.28, (baseY - podTop) * 0.24, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawSideWing(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  dashTop: number,
  side: 'left' | 'right',
): void {
  const mirror = side === 'right';
  const mx = (x: number) => (mirror ? W - x : x);
  const rootX = W * 0.195;
  const tipX = W * 0.4;
  const rootTopY = dashTop - Math.min(H * 0.135, dashTop * 0.26);
  const tipY = dashTop - Math.min(H * 0.035, 40);
  const lowY = dashTop + H * 0.035;
  const pts: Array<[number, number]> = [
    [mx(rootX), rootTopY],
    [mx(tipX), tipY],
    [mx(tipX + W * 0.005), lowY],
    [mx(rootX), lowY],
  ];
  const topGrad = ctx.createLinearGradient(mx(rootX), rootTopY, mx(tipX), tipY);
  topGrad.addColorStop(0, '#263a52');
  topGrad.addColorStop(1, '#0e1723');
  fillPoly(ctx, pts, topGrad);
  ctx.strokeStyle = 'rgba(135, 185, 235, 0.4)';
  ctx.lineWidth = 1.3;
  strokePoly(ctx, pts);
  // Верхняя грань крыла.
  const facet: Array<[number, number]> = [
    [mx(rootX), rootTopY],
    [mx(tipX), tipY],
    [mx(tipX - W * 0.02), tipY + (lowY - tipY) * 0.35],
    [mx(rootX + W * 0.02), rootTopY + (lowY - rootTopY) * 0.42],
  ];
  fillPoly(ctx, facet, 'rgba(58, 86, 118, 0.62)');
  // Панельные линии и циановая кромка.
  ctx.strokeStyle = 'rgba(130, 180, 230, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mx(rootX + W * 0.08), rootTopY + (lowY - rootTopY) * 0.35);
  ctx.lineTo(mx(tipX - W * 0.04), tipY + (lowY - tipY) * 0.28);
  ctx.stroke();
  ctx.save();
  ctx.shadowColor = 'rgba(95, 227, 255, 0.75)';
  ctx.shadowBlur = 9;
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.7)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(mx(rootX + W * 0.01), rootTopY + 2);
  ctx.lineTo(mx(tipX - W * 0.004), tipY + 2);
  ctx.stroke();
  // Огонь на законцовке крыла.
  ctx.fillStyle = 'rgba(150, 240, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(mx(tipX - W * 0.006), tipY + 5, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Подвесной контейнер у законцовки.
  const pod: Array<[number, number]> = [
    [mx(tipX - W * 0.045), tipY + 4],
    [mx(tipX + W * 0.004), tipY + 10],
    [mx(tipX + W * 0.004), tipY + 18],
    [mx(tipX - W * 0.05), tipY + 14],
  ];
  fillPoly(ctx, pod, 'rgba(20, 30, 44, 0.95)');
  ctx.strokeStyle = 'rgba(110, 160, 215, 0.35)';
  ctx.lineWidth = 1;
  strokePoly(ctx, pod);
}

// ---------------------------------------------------------------- рама и панель

function drawFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  view: number,
  layout: CockpitLayout,
  time: number,
): void {
  const { dashTop, compact } = layout;
  // Заливка всего, что вне окна, тёмным металлом (правило evenodd).
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  addApertureSubpath(ctx, view, W, H, dashTop);
  ctx.closePath();
  const metal = ctx.createLinearGradient(0, 0, W * 0.25, H);
  metal.addColorStop(0, '#1b2636');
  metal.addColorStop(0.28, '#0e1622');
  metal.addColorStop(0.62, '#131c29');
  metal.addColorStop(1, '#060a11');
  ctx.fillStyle = metal;
  ctx.fill('evenodd');
  ctx.restore();

  // Фаска по кромке окна.
  ctx.save();
  traceAperture(ctx, view, W, H, dashTop);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(2, 4, 8, 0.95)';
  ctx.lineWidth = compact ? 8 : 12;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(74, 96, 122, 0.55)';
  ctx.lineWidth = compact ? 2.5 : 4;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.55)';
  ctx.lineWidth = 1.3;
  ctx.shadowColor = 'rgba(95, 227, 255, 0.8)';
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.restore();

  // Заклёпки по верхней раме.
  ctx.save();
  const rivetR = compact ? 1.1 : 1.6;
  ctx.fillStyle = 'rgba(150, 190, 230, 0.28)';
  ctx.strokeStyle = 'rgba(4, 8, 14, 0.7)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const x = W * (0.16 + (0.68 * i) / 7);
    const y = H * (view === VIEW_REAR ? 0.019 : 0.02);
    ctx.beginPath();
    ctx.arc(x, y, rivetR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Циановые световые полосы и швы на раме.
  ctx.save();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.72)';
  ctx.shadowColor = 'rgba(95, 227, 255, 0.85)';
  ctx.shadowBlur = compact ? 6 : 10;
  ctx.lineWidth = compact ? 1.6 : 2.2;
  const pulse = 0.78 + 0.22 * Math.sin(time * 2.2);
  ctx.globalAlpha = pulse;
  ctx.beginPath();
  if (view === VIEW_FRONT) {
    for (const side of [-1, 1]) {
      const x = (v: number) => W / 2 + side * v;
      ctx.moveTo(x(W * 0.41), H * 0.105);
      ctx.lineTo(x(W * 0.445), H * 0.25);
      ctx.lineTo(x(W * 0.43), H * 0.43);
    }
  } else if (view === VIEW_REAR) {
    for (const side of [-1, 1]) {
      const x = (v: number) => W / 2 + side * v;
      ctx.moveTo(x(W * 0.36), H * 0.048);
      ctx.lineTo(x(W * 0.32), H * 0.078);
      ctx.lineTo(x(W * 0.395), H * 0.28);
      ctx.lineTo(x(W * 0.385), H * 0.42);
    }
  } else if (view === VIEW_LEFT) {
    ctx.moveTo(W * 0.075, H * 0.12);
    ctx.lineTo(W * 0.068, H * 0.34);
    ctx.lineTo(W * 0.105, dashTop - H * 0.05);
    ctx.moveTo(W * 0.965, H * 0.12);
    ctx.lineTo(W * 0.973, H * 0.32);
  } else if (view === VIEW_RIGHT) {
    ctx.moveTo(W * 0.925, H * 0.12);
    ctx.lineTo(W * 0.932, H * 0.34);
    ctx.lineTo(W * 0.895, dashTop - H * 0.05);
    ctx.moveTo(W * 0.035, H * 0.12);
    ctx.lineTo(W * 0.027, H * 0.32);
  }
  ctx.stroke();
  ctx.restore();

  // Швы на боковых стойках (особенно заметны в боковых видах).
  ctx.save();
  ctx.strokeStyle = 'rgba(4, 8, 14, 0.6)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (view === VIEW_LEFT || view === VIEW_RIGHT) {
    const mirror = view === VIEW_RIGHT;
    const sx = (x: number) => (mirror ? W - x : x);
    for (const fy of [0.22, 0.4, 0.58]) {
      const y = H * fy;
      ctx.moveTo(sx(0.01), y);
      ctx.lineTo(sx(W * 0.14), y + H * 0.025);
    }
  } else {
    for (const fx of [0.12, 0.88]) {
      ctx.moveTo(W * fx, 0);
      ctx.lineTo(W * (fx + (fx < 0.5 ? 0.025 : -0.025)), H * 0.065);
    }
  }
  ctx.stroke();
  ctx.restore();

  // Три индикатора на верхней раме. В заднем виде центральную стойку обходим:
  // индикаторы стоят симметрично по её сторонам.
  ctx.save();
  ctx.shadowColor = 'rgba(95, 227, 255, 0.9)';
  ctx.shadowBlur = 6;
  const step = compact ? 10 : 16;
  const pillarHalf = Math.min(W * 0.03, 34) * 0.5;
  const indX = view === VIEW_REAR
    ? [W / 2 - pillarHalf - step, W / 2 + pillarHalf + step * 0.5, W / 2 + pillarHalf + step * 1.5]
    : [W / 2 - step, W / 2, W / 2 + step];
  const indY = H * (view === VIEW_REAR ? 0.016 : 0.012);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i === 1 ? 'rgba(130, 240, 255, 0.9)' : 'rgba(95, 227, 255, 0.45)';
    ctx.beginPath();
    ctx.arc(indX[i], indY, compact ? 1.5 : 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Центральная стойка заднего обзора.
  if (view === VIEW_REAR) {
    ctx.save();
    const w = Math.min(W * 0.03, 34);
    const top = 0;
    const bot = H * 0.065;
    const g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, '#1a2535');
    g.addColorStop(1, '#090f18');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(W / 2 - w * 0.5, top);
    ctx.lineTo(W / 2 + w * 0.5, top);
    ctx.lineTo(W / 2 + w * 0.32, bot);
    ctx.lineTo(W / 2 - w * 0.32, bot);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}

function drawDashboard(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  view: number,
  layout: CockpitLayout,
): void {
  const { dashTop, compact } = layout;
  ctx.save();
  traceDashboard(ctx, view, W, H, dashTop);
  const g = ctx.createLinearGradient(0, dashTop, 0, H);
  g.addColorStop(0, '#182331');
  g.addColorStop(0.28, '#0e151f');
  g.addColorStop(0.75, '#090e16');
  g.addColorStop(1, '#05080d');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();

  // Верхняя кромка панели со световой линией.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, cockpitDashEdge(view, 0, W, H, dashTop));
  for (let i = 1; i <= 32; i++) {
    const x = (W * i) / 32;
    ctx.lineTo(x, cockpitDashEdge(view, x, W, H, dashTop));
  }
  ctx.strokeStyle = 'rgba(2, 4, 8, 0.9)';
  ctx.lineWidth = compact ? 4 : 6;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(90, 120, 150, 0.5)';
  ctx.lineWidth = compact ? 1.5 : 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.38)';
  ctx.lineWidth = 1;
  ctx.shadowColor = 'rgba(95, 227, 255, 0.6)';
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.restore();

  // Горизонтальные линии «брашированного» металла и вентиляционные прорези.
  ctx.save();
  ctx.strokeStyle = 'rgba(150, 190, 230, 0.035)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const y = dashTop + layout.dashH * (0.3 + i * 0.14);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();

  // Технологические насечки по краям панели.
  if (!compact) {
    ctx.save();
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.16)';
    ctx.lineWidth = 1;
    for (const x of [W * 0.02, W * 0.98]) {
      for (let i = 1; i <= 4; i++) {
        const y = dashTop + (layout.dashH * i) / 5;
        ctx.beginPath();
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x + (x < W / 2 ? 12 : -12), y + 6);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- приборные секции

function drawClusterPod(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  view: number,
  compact: boolean,
): void {
  const pad = compact ? 4 : 7;
  const x = box.x - pad;
  const y = box.y - pad;
  const w = box.w + pad * 2;
  const h = box.h + pad * 2;
  const chamfer = compact ? 7 : 11;
  // Боковые виды: верхняя кромка блока повторяет наклон дашборда.
  const tilt = compact ? 3 : 6;
  const slope = view === VIEW_LEFT ? 1 : view === VIEW_RIGHT ? -1 : 0;
  const yL = y - tilt * slope;
  const yR = y + tilt * slope;

  ctx.save();
  ctx.beginPath();
  if (view === VIEW_FRONT) {
    // Симметричный восьмиугольный блок со срезанными углами.
    ctx.moveTo(x + chamfer, y);
    ctx.lineTo(x + w - chamfer, y);
    ctx.lineTo(x + w, y + chamfer);
    ctx.lineTo(x + w, y + h - chamfer);
    ctx.lineTo(x + w - chamfer, y + h);
    ctx.lineTo(x + chamfer, y + h);
    ctx.lineTo(x, y + h - chamfer);
    ctx.lineTo(x, y + chamfer);
  } else if (view === VIEW_REAR) {
    // Ступенчатый блок с выступом сверху.
    const step = compact ? 8 : 14;
    ctx.moveTo(x + chamfer, y);
    ctx.lineTo(x + w * 0.28, y);
    ctx.lineTo(x + w * 0.32, y + step);
    ctx.lineTo(x + w * 0.68, y + step);
    ctx.lineTo(x + w * 0.72, y);
    ctx.lineTo(x + w - chamfer, y);
    ctx.lineTo(x + w, y + chamfer);
    ctx.lineTo(x + w, y + h - chamfer);
    ctx.lineTo(x + w - chamfer, y + h);
    ctx.lineTo(x + chamfer, y + h);
    ctx.lineTo(x, y + h - chamfer);
    ctx.lineTo(x, y + chamfer);
  } else {
    // Скошенный блок для боковых видов.
    ctx.moveTo(x + chamfer, yL);
    ctx.lineTo(x + w - chamfer, yR);
    ctx.lineTo(x + w, yR + chamfer);
    ctx.lineTo(x + w, y + h - chamfer);
    ctx.lineTo(x + w - chamfer, y + h);
    ctx.lineTo(x + chamfer, y + h);
    ctx.lineTo(x, y + h - chamfer);
    ctx.lineTo(x, yL + chamfer);
  }
  ctx.closePath();
  const top = Math.min(yL, yR);
  const g = ctx.createLinearGradient(x, top, x, y + h);
  g.addColorStop(0, 'rgba(22, 34, 49, 0.92)');
  g.addColorStop(0.5, 'rgba(10, 16, 25, 0.92)');
  g.addColorStop(1, 'rgba(6, 10, 16, 0.95)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.22)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // Верхняя световая насечка.
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.5)';
  ctx.lineWidth = compact ? 1.4 : 2;
  ctx.beginPath();
  if (view === VIEW_LEFT || view === VIEW_RIGHT) {
    ctx.moveTo(x + chamfer + 2, yL + 1);
    ctx.lineTo(x + w - chamfer - 2, yR + 1);
  } else {
    ctx.moveTo(x + chamfer + 2, y + 1);
    ctx.lineTo(x + w - chamfer - 2, y + 1);
  }
  ctx.stroke();
  ctx.restore();
}

function drawGauge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  frac: number,
  color: string,
  text: string,
  fontSize: number,
  trackH: number,
): number {
  const f = drawFitText(ctx, text, x, y + fontSize, w, fontSize, 600, 'rgba(190, 225, 255, 0.9)');
  const by = y + f + 4;
  drawTrack(ctx, x, by, w, trackH, frac, color);
  return by + trackH;
}

function drawTrack(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  frac: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(6, 12, 20, 0.9)';
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const fw = Math.max(0, Math.min(1, frac)) * (w - 2);
  if (fw > 0.5) {
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    const grad = ctx.createLinearGradient(x, y, x + w, y);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(180, 240, 255, 0.95)');
    ctx.fillStyle = grad;
    roundRect(ctx, x + 1, y + 1, fw, h - 2, Math.max(1, (h - 2) / 2));
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawEnergyBanks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  fontSize: number,
  trackH: number,
  compact: boolean,
  energy: number[],
): number {
  const f = drawFitText(ctx, 'ЭНЕРГИЯ', x, y + fontSize, w, fontSize, 600, 'rgba(190, 225, 255, 0.9)');
  const by = y + f + 4;
  const gap = compact ? 2 : 3;
  const bw = (w - gap * 3) / 4;
  const bh = trackH + 1;
  for (let i = 0; i < 4; i++) {
    const frac = Math.max(0, Math.min(1, (energy[i] ?? 0) / 160));
    const bx = x + i * (bw + gap);
    ctx.fillStyle = 'rgba(6, 12, 20, 0.9)';
    roundRect(ctx, bx, by, bw, bh, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(95, 227, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const col = frac < 0.25 ? '#ff6b6b' : '#8be28b';
    ctx.save();
    ctx.shadowColor = col;
    ctx.shadowBlur = 6;
    ctx.fillStyle = col;
    roundRect(ctx, bx + 1, by + 1, Math.max(0, (bw - 2) * frac), bh - 2, 1.5);
    ctx.fill();
    ctx.restore();
  }
  return by + bh;
}

function drawScannerBezel(
  ctx: CanvasRenderingContext2D,
  layout: CockpitLayout,
  view: number,
): void {
  const { cx, cy, rx, ry } = layout.scanner;
  const compact = layout.compact;
  const padX = compact ? 5 : 9;
  const padY = compact ? 4 : 8;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + padX, ry + padY, 0, 0, Math.PI * 2);
  // Новый подпуть, иначе второй ellipse соединится с первым прямой линией.
  ctx.moveTo(cx + rx + 1, cy);
  ctx.ellipse(cx, cy, rx + 1, ry + 1, 0, 0, Math.PI * 2);
  const g = ctx.createLinearGradient(cx, cy - ry - padY, cx, cy + ry + padY);
  g.addColorStop(0, '#223042');
  g.addColorStop(0.5, '#0c131d');
  g.addColorStop(1, '#182433');
  ctx.fillStyle = g;
  ctx.fill('evenodd');
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.28)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.restore();
  // Акценты на кожухе (разные для видов).
  ctx.save();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.45)';
  ctx.lineWidth = compact ? 1.5 : 2;
  ctx.beginPath();
  if (view === VIEW_REAR) {
    // Утолщённые верхние/нижние скобы.
    ctx.moveTo(cx - rx * 0.45, cy - ry - padY);
    ctx.lineTo(cx + rx * 0.45, cy - ry - padY);
    ctx.moveTo(cx - rx * 0.45, cy + ry + padY);
    ctx.lineTo(cx + rx * 0.45, cy + ry + padY);
  } else if (view === VIEW_LEFT) {
    // Скоба со стороны, свободной от крыла (крыло слева, сканер сдвинут вправо).
    ctx.moveTo(cx + rx + padX, cy - ry * 0.4);
    ctx.lineTo(cx + rx + padX, cy + ry * 0.4);
  } else if (view === VIEW_RIGHT) {
    ctx.moveTo(cx - rx - padX, cy - ry * 0.4);
    ctx.lineTo(cx - rx - padX, cy + ry * 0.4);
  } else {
    ctx.moveTo(cx - rx * 0.18, cy - ry - padY);
    ctx.lineTo(cx + rx * 0.18, cy - ry - padY);
  }
  ctx.stroke();
  ctx.restore();
}

function drawCompass(
  ctx: CanvasRenderingContext2D,
  game: Game,
  layout: CockpitLayout,
  fontSize: number,
): void {
  const station = game.objects[0];
  if (!station || !station.active) return;
  const { cx, cy, r } = layout.compass;
  const p = game.player;
  const rel = { x: station.pos.x - p.pos.x, y: station.pos.y - p.pos.y, z: station.pos.z - p.pos.z };
  const lx = rel.x * p.basis.r.x + rel.y * p.basis.r.y + rel.z * p.basis.r.z;
  const lz = rel.x * p.basis.f.x + rel.y * p.basis.f.y + rel.z * p.basis.f.z;
  const ang = Math.atan2(lx, lz);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
  const g = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
  g.addColorStop(0, '#1d2a3b');
  g.addColorStop(1, '#090e16');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(95, 227, 255, 0.3)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(120, 170, 230, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // Риски по краям.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.stroke();
  }
  ctx.save();
  ctx.shadowColor = 'rgba(120, 230, 255, 0.9)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = 'rgba(130, 235, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(cx + Math.sin(ang) * (r - 5), cy - Math.cos(ang) * (r - 5), layout.compact ? 2 : 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(130, 190, 235, 0.65)';
  const lf = Math.max(7, fontSize - 2);
  ctx.font = `600 ${lf}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(station.thargoidBase ? 'БАЗА' : 'СТАНЦИЯ', cx, cy + r + lf + 2);
  ctx.restore();
}

// ---------------------------------------------------------------- утилиты

function drawFitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baselineY: number,
  maxWidth: number,
  fontSize: number,
  weight: number,
  color: string,
): number {
  let size = fontSize;
  ctx.textAlign = 'left';
  ctx.fillStyle = color;
  for (; size > 6.5; size -= 0.25) {
    ctx.font = `${weight} ${size}px "Segoe UI", sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
  }
  ctx.font = `${weight} ${size}px "Segoe UI", sans-serif`;
  let out = text;
  if (ctx.measureText(out).width > maxWidth) {
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    out = `${out}…`;
  }
  ctx.fillText(out, x, baselineY);
  return size;
}

function fillPoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  fill: string | CanvasGradient,
): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokePoly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.stroke();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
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

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
