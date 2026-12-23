// Отдельная страница-каталог всех моделей игры (objects.html):
// список кораблей и объектов, просмотр по одному (3D-поворот мышью, масштаб
// колесом) и «все вместе» в едином масштабе, с габаритами каждой модели.
// Использует те же MODELS, что и игра, и рисует их собственным софтверным
// рендерером на Canvas 2D (без WebGL и без запуска самой игры).

import './catalog.css';
import { allModels, isBuiltInModelId, isModelOverridden, modelRadius, type ModelDef, type Vec3 } from '../core/models';
import { initCustomModels } from '../core/customModels';
import {
  buildTriangles,
  clamp,
  drawBBox,
  drawPreparedModel,
  drawScaleBar,
  makeCamera,
  measureDims,
  projectPoint,
  type Dims,
  type PreparedTri,
} from './render3d';
import { FACTIONS, factionName, factionOfModel } from '../core/factions';
import { ED_SHIP_BY_ID, type EdShipSpec } from '../core/edShips';

type CategoryKey =
  | 'custom'
  | 'ships3'
  | 'special'
  | 'shipsED'
  | 'station'
  | 'mining'
  | 'asteroid'
  | 'ordnance'
  | 'cargo';

interface CategoryDef {
  key: CategoryKey;
  label: string;
}

const CATEGORY_DEFS: readonly CategoryDef[] = [
  { key: 'custom', label: 'Мои модели' },
  { key: 'ships3', label: 'Корабли Elite 3' },
  { key: 'special', label: 'Особые корабли' },
  { key: 'shipsED', label: 'Корабли Elite Dangerous' },
  { key: 'station', label: 'Станция' },
  { key: 'mining', label: 'Шахта на астероиде' },
  { key: 'asteroid', label: 'Астероиды' },
  { key: 'ordnance', label: 'Ракеты и капсулы' },
  { key: 'cargo', label: 'Груз и обломки' },
];

const CATEGORY_LABEL: Record<CategoryKey, string> = Object.fromEntries(
  CATEGORY_DEFS.map((c) => [c.key, c.label]),
) as Record<CategoryKey, string>;

const ROLE_LABEL: Record<string, string> = {
  trader: 'Торговец',
  combat: 'Боевой',
  explorer: 'Исследователь',
  liner: 'Лайнер',
};

const SIZE_LABEL: Record<string, string> = {
  small: 'Малый',
  medium: 'Средний',
  large: 'Большой',
};

// ------------------------------------------------------------------ данные

interface CatalogEntry {
  model: ModelDef;
  category: CategoryKey;
  categoryLabel: string;
  dims: Dims;
  radius: number;
  collisionWorld: number;
  tris: PreparedTri[];
  baseColor: [number, number, number];
  ed?: EdShipSpec;
  factionLabel: string;
  /** Максимальный габарит — для сортировки «все вместе» и оценок размера. */
  sizeScore: number;
  /** Номер на общем стенде (1 — самый крупный). */
  allNumber: number;
}

function categoryOf(model: ModelDef): CategoryKey {
  if (!isBuiltInModelId(model.id)) return 'custom';
  const id = model.id;
  if (id === 0) return 'station';
  if (id === 28) return 'mining';
  if (id === 1 || id === 2) return 'ordnance';
  if (id >= 3 && id <= 5) return 'cargo';
  if (id === 6 || id === 7) return 'asteroid';
  if (id >= 8 && id <= 22) return 'ships3';
  if (id === 23 || id === 24 || id === 25 || id === 26 || id === 27 || id === 29) return 'special';
  if (id >= 30 && id <= 60) return 'shipsED';
  return 'special';
}

function baseColorOf(model: ModelDef): [number, number, number] {
  const id = model.id;
  if (id === 0) return [...FACTIONS.empire.stationColor] as [number, number, number];
  if (id === 1) return [1.0, 0.55, 0.28];
  if (id === 2) return [0.72, 0.86, 1.0];
  if (id >= 3 && id <= 5) return [0.9, 0.76, 0.36];
  if (id === 6 || id === 7) return [0.62, 0.54, 0.45];
  if (id === 28) return [0.56, 0.52, 0.46];
  if (id === 27) return [...FACTIONS.thargoids.color] as [number, number, number];
  if (id === 29) return [...FACTIONS.pirates.color] as [number, number, number];
  const faction = isBuiltInModelId(id) ? factionOfModel(id) : (model.custom?.faction ?? factionOfModel(id));
  return [...(FACTIONS[faction]?.color ?? [0.7, 0.8, 0.95])] as [number, number, number];
}

function buildEntries(): CatalogEntry[] {
  const entries: CatalogEntry[] = allModels().map((model) => {
    const dims = measureDims(model);
    const radiusInner = modelRadius(model);
    const faction = model.custom?.faction ?? factionOfModel(model.id);
    const ed = ED_SHIP_BY_ID.get(model.id);
    const category = categoryOf(model);
    return {
      model,
      category,
      categoryLabel: CATEGORY_LABEL[category],
      dims,
      radius: radiusInner,
      collisionWorld: model.collision / 256,
      tris: buildTriangles(model, dims.center),
      baseColor: baseColorOf(model),
      ed,
      factionLabel: factionName(faction),
      sizeScore: Math.max(dims.width, dims.height, dims.length),
      allNumber: 0,
    };
  });
  // Номера на общем стенде: 1 — самый крупный.
  const sorted = [...entries].sort((a, b) => b.sizeScore - a.sizeScore || a.model.id - b.model.id);
  sorted.forEach((e, i) => { e.allNumber = i + 1; });
  return entries;
}

// ------------------------------------------------------------------ формат

function fmt(n: number): string {
  if (n >= 100) return n.toFixed(0);
  if (n >= 10) return n.toFixed(1);
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(3);
}

function fmtCredits(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${Math.round(n).toLocaleString('ru-RU')} CR`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function dimsShort(e: CatalogEntry): string {
  return `${fmt(e.dims.length)} × ${fmt(e.dims.width)} × ${fmt(e.dims.height)}`;
}

// ------------------------------------------------------------------ вкладки и состояние

const canvas = document.getElementById('cat-canvas') as HTMLCanvasElement;
const canvasWrap = document.getElementById('cat-canvas-wrap') as HTMLDivElement;
const ctx = canvas.getContext('2d')!;
const root = document.getElementById('catalog-root') as HTMLDivElement;
const listEl = document.getElementById('cat-list') as HTMLElement;
const panelEl = document.getElementById('cat-panel') as HTMLElement;
const hintEl = document.getElementById('cat-hint') as HTMLDivElement;
const searchEl = document.getElementById('cat-search') as HTMLInputElement;
const tabSingle = document.getElementById('tab-single') as HTMLButtonElement;
const tabAll = document.getElementById('tab-all') as HTMLButtonElement;
const resetBtn = document.getElementById('cat-reset') as HTMLButtonElement;
const autoRotateEl = document.getElementById('cat-autorotate') as HTMLInputElement;
const bboxEl = document.getElementById('cat-bbox') as HTMLInputElement;

let entries: CatalogEntry[] = buildEntries();
let byId = new Map(entries.map((e) => [e.model.id, e]));
let sortedBySize = [...entries].sort((a, b) => b.sizeScore - a.sizeScore || a.model.id - b.model.id);

function reloadEntries(): void {
  entries = buildEntries();
  byId = new Map(entries.map((e) => [e.model.id, e]));
  sortedBySize = [...entries].sort((a, b) => b.sizeScore - a.sizeScore || a.model.id - b.model.id);
  cachedLayout = null;
  if (!byId.has(selectedId)) selectedId = byId.has(9) ? 9 : entries[0]?.model.id ?? 9;
  updateUi();
  scheduleDraw();
}

type ViewMode = 'single' | 'all';

const DEFAULT_YAW = 0.66;
const DEFAULT_PITCH = 0.3;
const ALL_YAW = 0.58;
const ALL_PITCH = 0.24;

let mode: ViewMode = 'single';
let selectedId = byId.has(9) ? 9 : entries[0].model.id;
let query = '';
let yaw = DEFAULT_YAW;
let pitch = DEFAULT_PITCH;
let zoom = 1;
let autoRotate = true;
let showBox = true;
let allZoom = 1;
let allPanX = 0;
let allPanY = 0;
let dragging = false;
let needsDraw = true;
let cssW = 800;
let cssH = 600;
let dpr = 1;

interface AllHit {
  entry: CatalogEntry;
  x: number;
  y: number;
  radiusPx: number;
}
let allHits: AllHit[] = [];

// Начальное состояние из URL: ?mode=all или ?id=58.
{
  const params = new URLSearchParams(window.location.search);
  const rawId = params.get('id');
  if (rawId !== null) {
    const id = Number(rawId);
    if (Number.isFinite(id) && byId.has(id)) selectedId = id;
  }
  if (params.get('mode') === 'all') mode = 'all';
}

function selectedEntry(): CatalogEntry {
  return byId.get(selectedId) ?? entries[0];
}

function syncUrl(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    if (mode === 'all') {
      params.set('mode', 'all');
      params.delete('id');
    } else {
      params.delete('mode');
      params.set('id', String(selectedId));
    }
    const qs = params.toString();
    history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
  } catch {
    // file:// в части браузеров запрещает history.replaceState — не критично.
  }
}

// ------------------------------------------------------------------ интерфейс: список

function matchesQuery(e: CatalogEntry, q: string): boolean {
  if (!q) return true;
  const hay = [
    e.model.title,
    e.model.name,
    e.model.description,
    e.ed?.manufacturer ?? '',
    e.ed?.role ? ROLE_LABEL[e.ed.role] ?? '' : '',
    e.categoryLabel,
    `модель ${e.model.id}`,
  ].join(' ').toLowerCase();
  return hay.includes(q);
}

function renderSidebar(): void {
  const q = query.trim().toLowerCase();
  const parts: string[] = [];
  for (const cat of CATEGORY_DEFS) {
    const items = entries
      .filter((e) => e.category === cat.key && matchesQuery(e, q))
      .sort((a, b) => a.model.id - b.model.id);
    if (items.length === 0) continue;
    parts.push(`<div class="cat-group"><div class="cat-group-title">${escapeHtml(cat.label)} <span>${items.length}</span></div>`);
    for (const e of items) {
      const dot = `rgb(${Math.round(e.baseColor[0] * 255)}, ${Math.round(e.baseColor[1] * 255)}, ${Math.round(e.baseColor[2] * 255)})`;
      parts.push(`
        <button class="cat-item ${mode === 'single' && e.model.id === selectedId ? 'selected' : ''}" type="button" data-entry-id="${e.model.id}">
          <span class="cat-item-dot" style="background:${dot}"></span>
          <span class="cat-item-text">
            <span class="cat-item-title">${escapeHtml(e.model.title)}</span>
            <span class="cat-item-sub">${escapeHtml(e.model.name)} · ${dimsShort(e)} ед.</span>
          </span>
        </button>`);
    }
    parts.push('</div>');
  }
  listEl.innerHTML = parts.length > 0
    ? parts.join('')
    : '<div class="cat-empty">Ничего не найдено</div>';
}

// ------------------------------------------------------------------ интерфейс: панель

function renderSinglePanel(e: CatalogEntry): void {
  const m = e.model;
  const ed = e.ed;
  const stats = `
    <div class="cat-stats">
      <div><span>Скорость модели</span><b>${m.maxSpeed}</b></div>
      <div><span>Энергия</span><b>${m.maxEnergy}</b></div>
      <div><span>Шанс лазера</span><b>${m.laserChance}</b></div>
      <div><span>Рейтинг</span><b>${m.rating}</b></div>
    </div>`;
  const edBlock = ed ? `
    <h3>Elite Dangerous · справочно</h3>
    <div class="cat-stats">
      <div><span>Производитель</span><b>${escapeHtml(ed.manufacturer)}</b></div>
      <div><span>Роль</span><b>${escapeHtml(ROLE_LABEL[ed.role] ?? ed.role)}</b></div>
      <div><span>Класс</span><b>${escapeHtml(SIZE_LABEL[ed.size] ?? ed.size)}</b></div>
      <div><span>Цена</span><b>${fmtCredits(ed.ed.cost)}</b></div>
      <div><span>Скорость</span><b>${ed.ed.speed} м/с</b></div>
      <div><span>Броня / щит</span><b>${ed.ed.armour} / ${ed.ed.shield}</b></div>
      <div><span>Прыжок</span><b>${ed.ed.jump} св. лет</b></div>
      <div><span>Груз</span><b>${ed.ed.cargo} т</b></div>
      <div><span>Гнёзда М/С/Б/О/У</span><b>${ed.ed.hardpoints.join(' / ')}</b></div>
    </div>` : '';
  panelEl.innerHTML = `
    <div class="cat-card">
      <div class="cat-card-kicker">Модель ${m.id} · ${escapeHtml(e.categoryLabel)}</div>
      <h2>${escapeHtml(m.title)}</h2>
      <div class="cat-model-name">${escapeHtml(m.name)} · ${escapeHtml(e.factionLabel)}${m.custom ? ` · ${escapeHtml(ROLE_LABEL[m.custom.role] ?? m.custom.role)}${m.custom.sourceFile ? ` · ${escapeHtml(m.custom.sourceFile)}` : ''}` : ''}${isModelOverridden(m.id) ? ' · изменённая модель' : ''}</div>
      <p class="cat-desc">${escapeHtml(m.description)}</p>

      <h3>Размеры <span class="cat-h3-note">в игровых единицах</span></h3>
      <div class="cat-dims">
        <div class="cat-dim-main"><span>Длина (Z)</span><b>${fmt(e.dims.length)}</b></div>
        <div class="cat-dim-main"><span>Ширина (X)</span><b>${fmt(e.dims.width)}</b></div>
        <div class="cat-dim-main"><span>Высота (Y)</span><b>${fmt(e.dims.height)}</b></div>
        <div><span>Радиус модели</span><b>${fmt(e.radius)} ед.</b></div>
        <div><span>Радиус столкновения</span><b>${fmt(e.collisionWorld)} ед.</b></div>
        <div><span>Вершин / граней</span><b>${m.vertices.length} / ${m.faces.length}</b></div>
        <div><span>Треугольников</span><b>${e.tris.length}</b></div>
      </div>
      <div class="cat-note">1 ед. = 256 исходных единиц модели. Длина — вдоль оси Z (корма → нос), ширина — вдоль X, высота — вдоль Y.</div>

      <h3>Характеристики</h3>
      ${stats}
      ${edBlock}
    </div>`;
}

function renderAllPanel(): void {
  const rows = sortedBySize.map((e) => `
    <button class="cat-all-item ${e.model.id === selectedId ? 'selected' : ''}" type="button" data-entry-id="${e.model.id}">
      <span class="cat-all-num">${e.allNumber}</span>
      <span class="cat-all-name">${escapeHtml(e.model.title)}</span>
      <span class="cat-all-dims">Д ${fmt(e.dims.length)} · Ш ${fmt(e.dims.width)} · В ${fmt(e.dims.height)}</span>
    </button>`).join('');
  panelEl.innerHTML = `
    <div class="cat-card cat-card-all">
      <div class="cat-card-kicker">Общий стенд</div>
      <h2>Все вместе</h2>
      <p class="cat-desc">Все ${entries.length} моделей показаны в одном масштабе и отсортированы по размеру: 1 — самая крупная. Числа на стенде совпадают с номерами в списке. Клик по модели или строке открывает её отдельно; колесо — масштаб, перетаскивание — сдвиг.</p>
      <h3>Список по размеру</h3>
      <div class="cat-all-list">${rows}</div>
    </div>`;
}

function updateUi(): void {
  root.classList.toggle('mode-all', mode === 'all');
  root.classList.toggle('mode-single', mode === 'single');
  tabSingle.classList.toggle('active', mode === 'single');
  tabAll.classList.toggle('active', mode === 'all');
  tabSingle.setAttribute('aria-selected', String(mode === 'single'));
  tabAll.setAttribute('aria-selected', String(mode === 'all'));
  if (mode === 'single') {
    const e = selectedEntry();
    hintEl.textContent = 'Перетаскивайте мышью — вращение · колесо — масштаб · двойной клик — сброс вида';
    renderSinglePanel(e);
  } else {
    hintEl.textContent = 'Общий масштаб · колесо — масштаб · перетаскивание — сдвиг · клик по модели — открыть отдельно';
    renderAllPanel();
  }
  renderSidebar();
  syncUrl();
}

function setMode(next: ViewMode): void {
  if (mode === next) return;
  mode = next;
  if (mode === 'single') {
    yaw = DEFAULT_YAW;
    pitch = DEFAULT_PITCH;
    zoom = 1;
  } else {
    allZoom = 1;
    allPanX = 0;
    allPanY = 0;
  }
  updateUi();
  scheduleDraw();
}

function selectEntry(id: number, switchToSingle = true): void {
  if (!byId.has(id)) return;
  selectedId = id;
  if (switchToSingle && mode !== 'single') {
    mode = 'single';
    yaw = DEFAULT_YAW;
    pitch = DEFAULT_PITCH;
    zoom = 1;
  }
  updateUi();
  scheduleDraw();
}

// ------------------------------------------------------------------ отрисовка

function scheduleDraw(): void {
  needsDraw = true;
}

function resizeCanvas(): void {
  const rect = canvasWrap.getBoundingClientRect();
  const w = Math.max(200, Math.floor(rect.width));
  const h = Math.max(200, Math.floor(rect.height));
  const nextDpr = Math.min(2, window.devicePixelRatio || 1);
  const pw = Math.max(1, Math.floor(w * nextDpr));
  const ph = Math.max(1, Math.floor(h * nextDpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  cssW = w;
  cssH = h;
  dpr = nextDpr;
  scheduleDraw();
}

function renderSingle(): void {
  const e = selectedEntry();
  const fit = Math.min(cssW, cssH) * 0.74 / Math.max(0.08, e.radius * 2);
  const scale = fit * zoom;
  const cam = makeCamera({ x: 0, y: 0, z: 0 }, yaw, pitch, scale, cssW / 2, cssH / 2);
  if (showBox) drawBBox(ctx, cam, e.dims);
  drawPreparedModel(ctx, cam, e.tris, e.baseColor);
  drawScaleBar(ctx, cssW, cssH, scale);
}

interface AllLayout {
  items: Array<{ entry: CatalogEntry; x: number; y: number; r: number }>;
  width: number;
  height: number;
  center: Vec3;
}

let cachedLayout: AllLayout | null = null;

function allLayout(): AllLayout {
  if (cachedLayout) return cachedLayout;
  const gapX = 1.8;
  const gapY = 1.8;
  const maxRowWidth = 78;
  const rows: Array<{ items: Array<{ entry: CatalogEntry; x: number; r: number; y: number }>; maxR: number; width: number }> = [];
  let current: Array<{ entry: CatalogEntry; x: number; r: number; y: number }> = [];
  let cursorX = 0;
  let rowMaxR = 0;
  const flush = (): void => {
    if (current.length === 0) return;
    rows.push({ items: current, maxR: rowMaxR, width: cursorX - gapX });
    current = [];
    cursorX = 0;
    rowMaxR = 0;
  };
  for (const e of sortedBySize) {
    const r = Math.max(0.16, e.radius * 1.04);
    const itemWidth = 2 * r + gapX;
    if (current.length > 0 && cursorX + itemWidth > maxRowWidth) flush();
    const x = cursorX + r;
    current.push({ entry: e, x, r, y: 0 });
    cursorX += itemWidth;
    rowMaxR = Math.max(rowMaxR, r);
  }
  flush();
  let y = 0;
  let maxWidth = 0;
  for (const row of rows) {
    const rowHeight = 2 * row.maxR + gapY;
    const cy = y + row.maxR;
    for (const it of row.items) it.y = cy;
    maxWidth = Math.max(maxWidth, row.width);
    y += rowHeight;
  }
  const height = y - gapY;
  const center: Vec3 = { x: maxWidth / 2, y: height / 2, z: 0 };
  const items: AllLayout['items'] = [];
  for (const row of rows) {
    for (const it of row.items) items.push({ entry: it.entry, x: it.x, y: it.y, r: it.r });
  }
  cachedLayout = { items, width: Math.max(1, maxWidth), height: Math.max(1, height), center };
  return cachedLayout;
}

function renderAll(): void {
  const layout = allLayout();
  const padX = 26;
  const padTop = 26;
  const padBottom = 64;
  const fit = Math.min(
    (cssW - padX * 2) / layout.width,
    (cssH - padTop - padBottom) / layout.height,
  );
  const scale = Math.max(0.05, fit * allZoom);
  const cam = makeCamera(
    layout.center,
    ALL_YAW,
    ALL_PITCH,
    scale,
    cssW / 2 + allPanX,
    cssH / 2 + allPanY,
  );
  allHits = [];
  for (const it of layout.items) {
    // Модель ставится в мировую точку стенда; камера сама вычитает layout.center.
    drawPreparedModel(ctx, cam, it.entry.tris, it.entry.baseColor, { x: it.x, y: it.y, z: 0 });
    const center = projectPoint(cam, { x: it.x, y: it.y, z: 0 });
    const radiusPx = Math.max(2, it.r * scale);
    allHits.push({ entry: it.entry, x: center.x, y: center.y, radiusPx });
    // Номер стенда под моделью.
    const labelY = center.y + radiusPx + 13;
    const label = String(it.entry.allNumber);
    ctx.save();
    ctx.fillStyle = 'rgba(5, 10, 22, 0.8)';
    ctx.beginPath();
    ctx.arc(center.x, labelY, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 220, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#dff3ff';
    ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, center.x, labelY + 0.5);
    if (radiusPx * 2 > 105) {
      ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(210, 232, 255, 0.9)';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(it.entry.model.title, center.x, center.y - radiusPx - 5);
    }
    ctx.restore();
  }
  drawScaleBar(ctx, cssW, cssH, scale);
}

function render(): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Фон: тёмный градиент с лёгкой сеткой.
  const bg = ctx.createLinearGradient(0, 0, 0, cssH);
  bg.addColorStop(0, '#060a18');
  bg.addColorStop(1, '#03050d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cssW, cssH);
  ctx.save();
  ctx.strokeStyle = 'rgba(90, 140, 210, 0.07)';
  ctx.lineWidth = 1;
  const grid = 48;
  ctx.beginPath();
  for (let x = grid; x < cssW; x += grid) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, cssH);
  }
  for (let y = grid; y < cssH; y += grid) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(cssW, y + 0.5);
  }
  ctx.stroke();
  ctx.restore();
  if (mode === 'single') renderSingle();
  else renderAll();
}

// ------------------------------------------------------------------ анимация и ввод

let lastTs = 0;
function frame(ts: number): void {
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
  lastTs = ts;
  if (mode === 'single' && autoRotate && !dragging) {
    yaw += dt * 0.4;
    if (yaw > Math.PI * 2) yaw -= Math.PI * 2;
    needsDraw = true;
  }
  if (needsDraw) {
    needsDraw = false;
    render();
  }
  requestAnimationFrame(frame);
}

let pointerDown = false;
let lastX = 0;
let lastY = 0;
let downX = 0;
let downY = 0;
let moved = false;

canvas.addEventListener('pointerdown', (e) => {
  pointerDown = true;
  moved = false;
  dragging = false;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointerDown) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  if (!moved && Math.hypot(e.clientX - downX, e.clientY - downY) > 3) {
    moved = true;
    dragging = true;
  }
  if (!moved) return;
  if (mode === 'single') {
    yaw += dx * 0.009;
    pitch = clamp(pitch + dy * 0.006, -1.25, 1.25);
  } else {
    allPanX += dx;
    allPanY += dy;
  }
  scheduleDraw();
});

function handleAllClick(clientX: number, clientY: number): void {
  const rect = canvas.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  let best: AllHit | null = null;
  let bestD = Infinity;
  for (const hit of allHits) {
    const d = Math.hypot(hit.x - px, hit.y - py);
    if (d <= Math.max(hit.radiusPx, 10) + 6 && d < bestD) {
      bestD = d;
      best = hit;
    }
  }
  if (best) selectEntry(best.entry.model.id, true);
}

canvas.addEventListener('pointerup', (e) => {
  pointerDown = false;
  dragging = false;
  if (!moved && mode === 'all') handleAllClick(e.clientX, e.clientY);
});

canvas.addEventListener('pointercancel', () => {
  pointerDown = false;
  dragging = false;
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = Math.exp(-e.deltaY * 0.0012);
  if (mode === 'single') {
    zoom = clamp(zoom * k, 0.35, 5);
  } else {
    allZoom = clamp(allZoom * k, 0.4, 8);
  }
  scheduleDraw();
}, { passive: false });

canvas.addEventListener('dblclick', () => {
  if (mode === 'single') {
    yaw = DEFAULT_YAW;
    pitch = DEFAULT_PITCH;
    zoom = 1;
  } else {
    allZoom = 1;
    allPanX = 0;
    allPanY = 0;
  }
  scheduleDraw();
});

// ------------------------------------------------------------------ обработчики интерфейса

listEl.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-entry-id]');
  if (!target) return;
  selectEntry(Number(target.dataset.entryId), true);
});

panelEl.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-entry-id]');
  if (!target) return;
  selectEntry(Number(target.dataset.entryId), true);
});

tabSingle.addEventListener('click', () => setMode('single'));
tabAll.addEventListener('click', () => setMode('all'));

searchEl.addEventListener('input', () => {
  query = searchEl.value;
  renderSidebar();
});

resetBtn.addEventListener('click', () => {
  if (mode === 'single') {
    yaw = DEFAULT_YAW;
    pitch = DEFAULT_PITCH;
    zoom = 1;
  } else {
    allZoom = 1;
    allPanX = 0;
    allPanY = 0;
  }
  scheduleDraw();
});

autoRotateEl.addEventListener('change', () => {
  autoRotate = autoRotateEl.checked;
  scheduleDraw();
});

bboxEl.addEventListener('change', () => {
  showBox = bboxEl.checked;
  scheduleDraw();
});

if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => resizeCanvas()).observe(canvasWrap);
}
window.addEventListener('resize', () => resizeCanvas());

resizeCanvas();
updateUi();
requestAnimationFrame(frame);
// Подгружаем пользовательские модели из IndexedDB и перестраиваем каталог.
void initCustomModels().then((changed) => {
  if (changed) reloadEntries();
}).catch(() => { /* без IndexedDB каталог работает со встроенными моделями */ });
