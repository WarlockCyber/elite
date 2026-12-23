// Редактор моделей (editor.html): загрузка OBJ/STL/.ship.json, осмотр и
// расстановка точек (сопла, турели, ангары, маячки), характеристики и размеры,
// сохранение в IndexedDB, экспорт .ship.json и выбор корабля игрока.

import './editor.css';
import {
  allModels,
  cloneModelDef,
  getBuiltInModel,
  getCustomModels,
  isBuiltInModelId,
  isModelOverridden,
  modelRadius,
  type ExhaustPoint,
  type ModelDef,
  type Vec3,
} from '../core/models';
import { FACTIONS, factionOfModel } from '../core/factions';
import {
  alignModelOrientation,
  axisVectorFromKey,
  buildModelFromMesh,
  copyGeometryInto,
  deserializeCustomModel,
  modelSummary,
  nextCustomModelId,
  parseMeshFile,
  replaceModelGeometryWithMesh,
  rotatePoint,
  serializeCustomModel,
  transformModelGeometry,
  type ModelOrientation,
} from '../core/modelImport';
import {
  deleteCustomModel,
  initCustomModels,
  listStoredModels,
  saveCustomModel,
  setSelectedPlayerShipModelId,
} from '../core/customModels';
import {
  buildTriangles,
  clamp,
  drawBBox,
  drawPreparedModel,
  drawPreparedModelPerspective,
  drawScaleBar,
  makeCamera,
  makeThirdPersonCamera,
  measureDims,
  normV,
  projectPerspective,
  projectPoint,
  raycastModel,
  type Dims,
  type PreparedTri,
} from '../catalog/render3d';
import { exhaustFlameCenter, exhaustFlameState } from '../render/exhaust';

type MarkerKind = 'exhaust' | 'hardpoint' | 'hangar' | 'beacon';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('ed-canvas');
const canvasWrap = $<HTMLDivElement>('ed-canvas-wrap');
const ctx = canvas.getContext('2d')!;
const previewCanvas = $<HTMLCanvasElement>('ed-preview-canvas');
const previewCtx = previewCanvas.getContext('2d')!;
const canvasHint = $<HTMLDivElement>('ed-canvas-hint');
const orientationEl = $<HTMLSelectElement>('ed-orientation');
const radiusEl = $<HTMLInputElement>('ed-radius');
const fileInput = $<HTMLInputElement>('ed-file');
const importStatus = $<HTMLDivElement>('ed-import-status');
const flipNormalsBtn = $<HTMLButtonElement>('ed-flip');
const upAxisEl = $<HTMLSelectElement>('ed-up-axis');
const fwdAxisEl = $<HTMLSelectElement>('ed-fwd-axis');
const applyOrientBtn = $<HTMLButtonElement>('ed-apply-orient');
const uprightYBtn = $<HTMLButtonElement>('ed-upright-y');
const orientStateEl = $<HTMLDivElement>('ed-orient-state');
const modelsEl = $<HTMLDivElement>('ed-models');
const modelsCountEl = $<HTMLSpanElement>('ed-models-count');
const builtInEl = $<HTMLDivElement>('ed-builtin');
const builtInSearchEl = $<HTMLInputElement>('ed-builtin-search');
const builtInCountEl = $<HTMLSpanElement>('ed-builtin-count');
const importTargetEl = $<HTMLDivElement>('ed-import-target');
const newBtn = $<HTMLButtonElement>('ed-new');
const modeViewBtn = $<HTMLButtonElement>('ed-mode-view');
const modeMarkerBtn = $<HTMLButtonElement>('ed-mode-marker');
const markerTypeEl = $<HTMLSelectElement>('ed-marker-type');
const resetBtn = $<HTMLButtonElement>('ed-reset');
const autoRotateEl = $<HTMLInputElement>('ed-autorotate');
const bboxEl = $<HTMLInputElement>('ed-bbox');
const rescaleBtn = $<HTMLButtonElement>('ed-rescale');
const formWrap = $<HTMLDivElement>('ed-form-wrap');
const emptyEl = $<HTMLDivElement>('ed-empty');
const statsEl = $<HTMLDivElement>('ed-stats');
const markersEl = $<HTMLDivElement>('ed-markers');
const saveBtn = $<HTMLButtonElement>('ed-save');
const playBtn = $<HTMLButtonElement>('ed-play');
const exportBtn = $<HTMLButtonElement>('ed-export');
const deleteBtn = $<HTMLButtonElement>('ed-delete');
const statusEl = $<HTMLDivElement>('ed-status');

const field = {
  title: $<HTMLInputElement>('ed-title'),
  name: $<HTMLInputElement>('ed-name'),
  desc: $<HTMLTextAreaElement>('ed-desc'),
  faction: $<HTMLSelectElement>('ed-faction'),
  role: $<HTMLSelectElement>('ed-role'),
  speed: $<HTMLInputElement>('ed-speed'),
  energy: $<HTMLInputElement>('ed-energy'),
  laser: $<HTMLInputElement>('ed-laser'),
  rating: $<HTMLInputElement>('ed-rating'),
  bounty: $<HTMLInputElement>('ed-bounty'),
  cargo: $<HTMLInputElement>('ed-cargo'),
  collision: $<HTMLInputElement>('ed-collision'),
  launch: $<HTMLInputElement>('ed-launch'),
};

const DEFAULT_YAW = 0.66;
const DEFAULT_PITCH = 0.3;

let editing: ModelDef | null = null;
let builtInQuery = '';
let tris: PreparedTri[] = [];
let dims: Dims = measureDims({ vertices: [] });
let baseColor: [number, number, number] = [0.8, 0.85, 0.95];
let markerMode = false;
let markerType: MarkerKind = 'exhaust';
let yaw = DEFAULT_YAW;
let pitch = DEFAULT_PITCH;
let zoom = 1;
let autoRotate = true;
let showBox = true;
let dragging = false;
let needsDraw = true;
let cssW = 800;
let cssH = 600;
let dpr = 1;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmt(n: number): string {
  if (n >= 100) return n.toFixed(0);
  if (n >= 10) return n.toFixed(1);
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(3);
}

function setStatus(text: string, err = false): void {
  statusEl.textContent = text;
  statusEl.classList.toggle('err', err);
}

function setImportStatus(text: string): void {
  importStatus.textContent = text;
}

// ------------------------------------------------------------------ геометрия

function recomputeGeometry(): void {
  if (!editing) {
    tris = [];
    dims = measureDims({ vertices: [] });
    statsEl.innerHTML = '';
    return;
  }
  dims = measureDims(editing);
  tris = buildTriangles(editing, dims.center);
  const faction = editing.custom?.faction ?? factionOfModel(editing.id);
  baseColor = [...(FACTIONS[faction]?.color ?? [0.8, 0.85, 0.95])] as [number, number, number];
  renderStats();
}

function renderStats(): void {
  if (!editing) {
    statsEl.innerHTML = '';
    return;
  }
  const s = modelSummary(editing);
  statsEl.innerHTML = `
    <div>Модель <b>${editing.id}</b> · вершин <b>${s.vertices}</b> · граней <b>${s.faces}</b> · треугольников <b>${s.triangles}</b></div>
    <div>Длина (Z) <b>${fmt(s.length)}</b> · ширина (X) <b>${fmt(s.width)}</b> · высота (Y) <b>${fmt(s.height)}</b></div>
    <div>Радиус модели <b>${fmt(s.radius)}</b> ед. · сопел <b>${editing.exhausts?.length ?? 0}</b> · турелей <b>${editing.hardpoints?.length ?? 0}</b> · ангаров <b>${editing.hangarBays?.length ?? 0}</b> · маячков <b>${editing.beacons?.length ?? 0}</b></div>`;
}

// ------------------------------------------------------------------ форма

function fillForm(model: ModelDef): void {
  field.title.value = model.title;
  field.name.value = model.name;
  field.desc.value = model.description;
  const faction = model.custom?.faction ?? factionOfModel(model.id);
  field.faction.value = faction === 'empire' || faction === 'pirates' ? faction : 'trade';
  const role = model.custom?.role ?? 'trader';
  field.role.value = role === 'combat' || role === 'explorer' || role === 'liner' ? role : 'trader';
  field.speed.value = String(model.maxSpeed);
  field.energy.value = String(model.maxEnergy);
  field.laser.value = String(model.laserChance);
  field.rating.value = String(model.rating);
  field.bounty.value = String(model.bounty);
  field.cargo.value = String(model.cargo);
  field.collision.value = (model.collision / 256).toFixed(3);
  field.launch.value = String(model.launchMask);
  radiusEl.value = modelRadius(model).toFixed(2);
}

function numField(el: HTMLInputElement, fallback: number, min: number, max: number): number {
  const v = Number(el.value);
  if (!Number.isFinite(v)) return fallback;
  return clamp(v, min, max);
}

function collectFormIntoEditing(): void {
  if (!editing) return;
  const m = editing;
  m.title = field.title.value.trim() || m.title || 'Пользовательский корабль';
  m.name = field.name.value.trim() || m.name || `Custom${m.id}`;
  m.description = field.desc.value.trim() || m.description || 'Пользовательская модель.';
  // У встроенных объектов (id 0–60) фракция и роль заданы типом модели —
  // пользовательскую мета-информацию для них не создаём, чтобы работали
  // штатные правила фракций и спавна.
  if (!isBuiltInModelId(m.id)) {
    m.custom = {
      faction: field.faction.value === 'empire' || field.faction.value === 'pirates' ? field.faction.value : 'trade',
      role: field.role.value === 'combat' || field.role.value === 'explorer' || field.role.value === 'liner' ? field.role.value : 'trader',
      sourceFile: m.custom?.sourceFile,
      createdAt: m.custom?.createdAt ?? Date.now(),
    };
  }
  m.maxSpeed = Math.round(numField(field.speed, 24, 0, 255));
  m.maxEnergy = Math.round(numField(field.energy, 120, 20, 254));
  m.laserChance = Math.round(numField(field.laser, 120, 0, 255));
  m.rating = Math.round(numField(field.rating, 300, 0, 100000));
  m.bounty = Math.round(numField(field.bounty, 0, 0, 255));
  m.cargo = Math.round(numField(field.cargo, 0, 0, 15));
  m.collision = Math.round(numField(field.collision, 0.9, 0.06, 1) * 256);
  m.launchMask = Math.round(numField(field.launch, 0, 0, 7));
}

// ------------------------------------------------------------------ точки

function markerKindLabel(kind: MarkerKind): string {
  return kind === 'exhaust' ? 'Сопла двигателей' : kind === 'hardpoint' ? 'Турели / орудия' : kind === 'hangar' ? 'Ангары / шлюзы' : 'Маячки';
}

function renderMarkers(): void {
  if (!editing) {
    markersEl.innerHTML = '';
    return;
  }
  const m = editing;
  const parts: string[] = [];
  const exhausts = m.exhausts ?? [];
  parts.push(`<div class="ed-marker-group"><div class="ed-marker-group-title">${markerKindLabel('exhaust')} (${exhausts.length})</div>`);
  if (exhausts.length === 0) {
    parts.push('<div class="ed-marker-empty">Нет сопел — выберите «Ставить точки» → «Сопло двигателя» и кликните по корме.</div>');
  }
  exhausts.forEach((e, i) => {
    parts.push(`
      <div class="ed-marker-item" data-kind="exhaust" data-index="${i}">
        <div class="ed-marker-row">
          <span class="ed-mini-label">#${i + 1}</span>
          <input class="ed-input" data-field="px" title="позиция X" type="number" step="0.05" value="${e.pos.x.toFixed(3)}" />
          <input class="ed-input" data-field="py" title="позиция Y" type="number" step="0.05" value="${e.pos.y.toFixed(3)}" />
          <input class="ed-input" data-field="pz" title="позиция Z" type="number" step="0.05" value="${e.pos.z.toFixed(3)}" />
          <input class="ed-input" data-field="sc" title="размер" type="number" step="0.1" min="0.2" max="4" value="${(e.scale ?? 1).toFixed(2)}" />
          <button class="ed-marker-del" type="button" data-del="${i}" title="Удалить">×</button>
        </div>
        <div class="ed-marker-row">
          <span class="ed-mini-label">напр.</span>
          <input class="ed-input" data-field="dx" title="направление X" type="number" step="0.05" value="${e.dir.x.toFixed(3)}" />
          <input class="ed-input" data-field="dy" title="направление Y" type="number" step="0.05" value="${e.dir.y.toFixed(3)}" />
          <input class="ed-input" data-field="dz" title="направление Z" type="number" step="0.05" value="${e.dir.z.toFixed(3)}" />
        </div>
      </div>`);
  });
  parts.push('</div>');

  const simple: Array<{ kind: MarkerKind; list: Vec3[] }> = [
    { kind: 'hardpoint', list: m.hardpoints ?? [] },
    { kind: 'hangar', list: m.hangarBays ?? [] },
    { kind: 'beacon', list: m.beacons ?? [] },
  ];
  for (const { kind, list } of simple) {
    parts.push(`<div class="ed-marker-group"><div class="ed-marker-group-title">${markerKindLabel(kind)} (${list.length})</div>`);
    if (list.length === 0) parts.push('<div class="ed-marker-empty">Нет точек</div>');
    list.forEach((p, i) => {
      parts.push(`
        <div class="ed-marker-row" data-kind="${kind}" data-index="${i}">
          <span class="ed-mini-label">#${i + 1}</span>
          <input class="ed-input" data-field="px" title="X" type="number" step="0.05" value="${p.x.toFixed(3)}" />
          <input class="ed-input" data-field="py" title="Y" type="number" step="0.05" value="${p.y.toFixed(3)}" />
          <input class="ed-input" data-field="pz" title="Z" type="number" step="0.05" value="${p.z.toFixed(3)}" />
          <button class="ed-marker-del" type="button" data-del="${i}" title="Удалить">×</button>
        </div>`);
    });
    parts.push('</div>');
  }
  markersEl.innerHTML = parts.join('');
  renderStats();
}

function markerSimpleList(kind: MarkerKind): Vec3[] | null {
  if (!editing) return null;
  if (kind === 'hardpoint') {
    if (!editing.hardpoints) editing.hardpoints = [];
    return editing.hardpoints;
  }
  if (kind === 'hangar') {
    if (!editing.hangarBays) editing.hangarBays = [];
    return editing.hangarBays;
  }
  if (kind === 'beacon') {
    if (!editing.beacons) editing.beacons = [];
    return editing.beacons;
  }
  return null;
}

markersEl.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (!el.matches('input[data-field]')) return;
  const row = el.closest<HTMLElement>('[data-kind]');
  if (!row || !editing) return;
  const kind = row.dataset.kind as MarkerKind;
  const index = Number(row.dataset.index);
  const key = el.dataset.field ?? '';
  const value = Number(el.value);
  if (!Number.isFinite(value)) return;
  if (kind === 'exhaust') {
    const list = editing.exhausts ? editing.exhausts : (editing.exhausts = []);
    const ex = list[index];
    if (!ex) return;
    if (key === 'px') ex.pos.x = value;
    else if (key === 'py') ex.pos.y = value;
    else if (key === 'pz') ex.pos.z = value;
    else if (key === 'dx') ex.dir.x = value;
    else if (key === 'dy') ex.dir.y = value;
    else if (key === 'dz') ex.dir.z = value;
    else if (key === 'sc') ex.scale = clamp(value, 0.1, 5);
  } else {
    const list = markerSimpleList(kind);
    const p = list?.[index];
    if (!p) return;
    if (key === 'px') p.x = value;
    else if (key === 'py') p.y = value;
    else if (key === 'pz') p.z = value;
  }
  scheduleDraw();
});

markersEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('.ed-marker-del');
  if (!btn || !editing) return;
  const row = btn.closest<HTMLElement>('[data-kind]');
  if (!row) return;
  const kind = row.dataset.kind as MarkerKind;
  const index = Number(row.dataset.del);
  if (kind === 'exhaust') {
    if (editing.exhausts) editing.exhausts.splice(index, 1);
  } else {
    const list = markerSimpleList(kind);
    if (list) list.splice(index, 1);
  }
  renderMarkers();
  scheduleDraw();
});

function addMarkerAt(point: Vec3, normal: Vec3): void {
  if (!editing) return;
  const pos = { x: point.x, y: point.y, z: point.z };
  if (markerType === 'exhaust') {
    const list = editing.exhausts ? editing.exhausts : (editing.exhausts = []);
    const ex: ExhaustPoint = { pos, dir: normV(normal), scale: 1 };
    list.push(ex);
  } else {
    const list = markerSimpleList(markerType);
    if (!list) return;
    list.push(pos);
  }
  renderMarkers();
  scheduleDraw();
}

// ------------------------------------------------------------------ модель

function showForm(show: boolean): void {
  formWrap.classList.toggle('ed-form-hidden', !show);
  emptyEl.style.display = show ? 'none' : 'block';
}

function updateImportTarget(): void {
  if (editing && isBuiltInModelId(editing.id)) {
    importTargetEl.textContent = `Файл заменит модель объекта «${editing.title}» (id ${editing.id})`;
  } else if (editing) {
    importTargetEl.textContent = 'Файл создаст новую пользовательскую модель';
  } else {
    importTargetEl.textContent = 'Файл создаст новую пользовательскую модель или заменит модель выбранного существующего объекта';
  }
}

function updateActionLabels(): void {
  const builtIn = !!editing && isBuiltInModelId(editing.id);
  if (builtIn) {
    saveBtn.textContent = 'Сохранить изменения объекта';
    deleteBtn.textContent = isModelOverridden(editing!.id) ? 'Сбросить к встроенной' : 'Сбросить изменения';
    field.faction.disabled = true;
    field.role.disabled = true;
  } else {
    saveBtn.textContent = 'Сохранить модель';
    deleteBtn.textContent = 'Удалить модель';
    field.faction.disabled = false;
    field.role.disabled = false;
  }
  updateImportTarget();
}

function loadModel(model: ModelDef): void {
  editing = model;
  if (!isBuiltInModelId(editing.id) && !editing.custom) {
    editing.custom = { faction: 'trade', role: 'trader', createdAt: Date.now() };
  }
  yaw = DEFAULT_YAW;
  pitch = DEFAULT_PITCH;
  zoom = 1;
  fillForm(editing);
  recomputeGeometry();
  renderMarkers();
  showForm(true);
  updateActionLabels();
  flipNormalsBtn.disabled = false;
  upAxisEl.value = '-Y';
  fwdAxisEl.value = '+Z';
  setOrientationState('верх −Y (вверх экрана), нос +Z — если модель лежит/стоит не так, выберите её оси выше');
  canvasHint.textContent = 'Перетаскивайте мышью — вращение · колесо — масштаб · двойной клик — сброс вида';
  setStatus('');
  refreshModelList();
  scheduleDraw();
}

/** Открыть встроенный объект (id 0–60) для редактирования. Если сохранена
 *  пользовательская замена — открывается она, иначе копия встроенной модели. */
function openBuiltInModel(id: number): void {
  const overridden = isModelOverridden(id);
  const source = overridden
    ? allModels().find((m) => m.id === id) ?? getBuiltInModel(id)
    : getBuiltInModel(id);
  const model = cloneModelDef(source);
  loadModel(model);
  setStatus(overridden
    ? `Открыт изменённый объект «${model.title}» (id ${id}) — загрузите новую модель или отредактируйте текущую`
    : `Открыт встроенный объект «${model.title}» (id ${id}) — загрузите .obj/.stl, чтобы заменить его модель`);
}

function resetEditor(): void {
  editing = null;
  tris = [];
  dims = measureDims({ vertices: [] });
  showForm(false);
  markersEl.innerHTML = '';
  statsEl.innerHTML = '';
  updateActionLabels();
  canvasHint.textContent = 'Загрузите модель .obj, .stl или .ship.json слева или выберите существующий объект';
  setStatus('');
  refreshModelList();
  scheduleDraw();
}

function handleFlipNormals(): void {
  if (!editing) return;
  for (const n of editing.normals) {
    n.x = -n.x; n.y = -n.y; n.z = -n.z;
  }
  for (const f of editing.faces) {
    if (f.normal) {
      f.normal = { x: -f.normal.x, y: -f.normal.y, z: -f.normal.z };
    }
  }
  recomputeGeometry();
  setStatus('Нормали перевёрнуты — не забудьте сохранить модель');
  scheduleDraw();
}

function rotateGeometry(axis: 'x' | 'y' | 'z'): void {
  if (!editing) return;
  const angle = Math.PI / 2;
  transformModelGeometry(editing, (p) => rotatePoint(p, axis, angle));
  setOrientationState('после поворота — проверьте верх и нос');
  recomputeGeometry();
  renderMarkers();
  setStatus(`Повёрнуто на 90° вокруг ${axis.toUpperCase()} — не забудьте сохранить`);
  scheduleDraw();
}

/** Подпись текущей ориентации в панели. Если передан текст, показываем его. */
function setOrientationState(note?: string): void {
  orientStateEl.textContent = note
    ? `Сейчас: ${note}`
    : 'Сейчас: верх −Y (вверх экрана), нос +Z';
}

/** Применить выбранные пользователем оси «верх» и «нос» к геометрии модели. */
function applyOrientation(upKey?: string, fwdKey?: string): void {
  if (!editing) return;
  const upSel = upKey ?? upAxisEl.value;
  const fwdSel = fwdKey ?? fwdAxisEl.value;
  const upVec = axisVectorFromKey(upSel);
  const fwdVec = axisVectorFromKey(fwdSel);
  if (!upVec || !fwdVec) {
    setStatus('Не удалось разобрать ось ориентации', true);
    return;
  }
  if (!alignModelOrientation(editing, upVec, fwdVec)) {
    setStatus('Верх и нос не могут быть вдоль одной оси — выберите разные оси', true);
    return;
  }
  // После выравнивания верх модели — −Y (экран), нос — +Z.
  upAxisEl.value = '-Y';
  fwdAxisEl.value = '+Z';
  setOrientationState();
  recomputeGeometry();
  renderMarkers();
  const label = (k: string): string => k.replace('-', '−');
  setStatus(`Ориентация применена (верх ${label(upSel)}, нос ${label(fwdSel)}) — не забудьте сохранить`);
  scheduleDraw();
}

function rescaleModel(): void {
  if (!editing) return;
  const current = modelRadius(editing);
  const next = clamp(Number(radiusEl.value) || current, 0.05, 6);
  if (!(current > 1e-9)) return;
  const k = next / current;
  if (Math.abs(k - 1) < 1e-6) return;
  for (const v of editing.vertices) { v.x *= k; v.y *= k; v.z *= k; }
  const scalePos = (p: Vec3): void => { p.x *= k; p.y *= k; p.z *= k; };
  for (const e of editing.exhausts ?? []) scalePos(e.pos);
  for (const list of [editing.hardpoints, editing.hangarBays, editing.beacons]) {
    if (list) for (const p of list) scalePos(p);
  }
  radiusEl.value = next.toFixed(2);
  recomputeGeometry();
  renderMarkers();
  setStatus(`Масштаб применён: радиус ${fmt(next)} ед.`);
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
  resizePreviewCanvas();
  scheduleDraw();
}

function currentCamera() {
  const radius = editing ? Math.max(modelRadius(editing), 0.05) : 1;
  const fit = Math.min(cssW, cssH) * 0.36 / radius;
  const scale = fit * zoom;
  return makeCamera({ x: 0, y: 0, z: 0 }, yaw, pitch, scale, cssW / 2, cssH / 2);
}

/** Маленькая сфера-маркер сопла: объёмный градиент, ободок и блик. */
function drawExhaustSphere(x: number, y: number, r: number): void {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.12, x, y, r);
  g.addColorStop(0, '#fff4dc');
  g.addColorStop(0.38, '#ffb45e');
  g.addColorStop(0.82, '#d86a22');
  g.addColorStop(1, '#7a3410');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 224, 184, 0.85)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.beginPath();
  ctx.arc(x - r * 0.32, y - r * 0.36, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
}

function drawMarkers(cam: ReturnType<typeof currentCamera>): void {
  if (!editing) return;
  const c = dims.center;
  const proj = (p: Vec3) => projectPoint(cam, { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z });
  const radius = Math.max(0.1, modelRadius(editing));
  ctx.save();
  // Сопла: маленькая объёмная сфера (направление выхлопа задаётся в форме точки).
  (editing.exhausts ?? []).forEach((e, i) => {
    const p = proj(e.pos);
    drawExhaustSphere(p.x, p.y, Math.max(5, Math.min(7, radius * 0.35 + 3)));
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffcf9a';
    ctx.fillText(`С${i + 1}`, p.x + 9, p.y);
  });
  // Турели — ромб.
  (editing.hardpoints ?? []).forEach((pt, i) => {
    const p = proj(pt);
    ctx.fillStyle = '#6fe3ff';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 6); ctx.lineTo(p.x + 6, p.y); ctx.lineTo(p.x, p.y + 6); ctx.lineTo(p.x - 6, p.y);
    ctx.closePath();
    ctx.fill();
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`Т${i + 1}`, p.x + 8, p.y);
  });
  // Ангары — квадрат.
  (editing.hangarBays ?? []).forEach((pt, i) => {
    const p = proj(pt);
    ctx.fillStyle = '#9df58a';
    ctx.fillRect(p.x - 5, p.y - 5, 10, 10);
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`А${i + 1}`, p.x + 8, p.y);
  });
  // Маячки — круг.
  (editing.beacons ?? []).forEach((pt, i) => {
    const p = proj(pt);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`М${i + 1}`, p.x + 8, p.y);
  });
  ctx.restore();
}

// ------------------------------------------------------------------ мини-окно «Вид 5 · в игре»

let previewW = 464;
let previewH = 261;
/** Тик анимации превью (для мерцания пламени сопел). */
let previewFrame = 0;

/** Подогнать буфер канваса превью под его CSS-размер и DPR. */
function resizePreviewCanvas(): void {
  const rect = previewCanvas.getBoundingClientRect();
  const w = Math.max(120, Math.round((rect.width || 232) * dpr));
  const h = Math.max(68, Math.round((rect.height || 130) * dpr));
  if (previewCanvas.width !== w || previewCanvas.height !== h) {
    previewCanvas.width = w;
    previewCanvas.height = h;
  }
  previewW = w;
  previewH = h;
  scheduleDraw();
}

// Звёзды фона превью: детерминированный набор точек в долях кадра.
const PREVIEW_STARS: Array<{ x: number; y: number; r: number; a: number }> = (() => {
  let seed = 0x51a7;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const out: Array<{ x: number; y: number; r: number; a: number }> = [];
  for (let i = 0; i < 46; i++) {
    out.push({ x: rnd(), y: rnd(), r: 0.5 + rnd() * 1.1, a: 0.25 + rnd() * 0.55 });
  }
  return out;
})();

/** Нарисовать мини-окно: как выбранная модель выглядит в игре в виде 5 (третье лицо).
 *  Камера и FOV — те же, что в src/core/game.ts (THIRD_PERSON_BACK/UP/LOOK_AHEAD, 48°). */
function drawPreview(): void {
  const W = previewW;
  const H = previewH;
  const p = previewCtx;
  p.setTransform(1, 0, 0, 1, 0, 0);
  // Фон — тёмный космос с редкими звёздами.
  const bg = p.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#060b1c');
  bg.addColorStop(1, '#02040c');
  p.fillStyle = bg;
  p.fillRect(0, 0, W, H);
  for (const st of PREVIEW_STARS) {
    p.fillStyle = `rgba(210, 230, 255, ${st.a})`;
    p.beginPath();
    p.arc(st.x * W, st.y * H, st.r * (W / 232), 0, Math.PI * 2);
    p.fill();
  }
  if (!editing) {
    p.fillStyle = 'rgba(150, 180, 220, 0.75)';
    p.font = `600 ${Math.round(W * 0.038)}px "Segoe UI", system-ui, sans-serif`;
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    p.fillText('Загрузите модель', W / 2, H / 2 + H * 0.08);
    return;
  }
  const cam = makeThirdPersonCamera(W, H);
  drawPreparedModelPerspective(p, cam, tris, baseColor);
  // Пламя сопел — как в игре: мерцающий огненный шарик (в аддитивном режиме).
  if (editing.exhausts && editing.exhausts.length > 0) {
    const shipRadius = Math.max(0.1, modelRadius(editing));
    p.save();
    p.globalCompositeOperation = 'lighter';
    editing.exhausts.forEach((ex, i) => {
      const dir = normV(ex.dir);
      const flame = exhaustFlameState({
        frame: previewFrame,
        seed: 3.1 + i * 7.3,
        speed: 12,
        acceleration: 1.0,
        shipRadius,
        scale: ex.scale,
      });
      const centerW = exhaustFlameCenter(ex.pos, dir, flame.radius);
      const proj = projectPerspective(cam, centerW);
      if (proj.depth <= 0.05) return;
      const rpx = Math.max(1.2, (cam.focal * flame.radius) / proj.depth);
      const gain = Math.max(0.5, Math.min(1.25, 0.62 + 0.5 * flame.intensity));
      const rgb = (hot: number): [number, number, number] => [
        Math.min(255, Math.round(flame.color[0] * 255)),
        Math.min(255, Math.round((flame.color[1] + hot * 0.35) * 255)),
        Math.min(255, Math.round((flame.color[2] + hot * 0.55) * 255)),
      ];
      const ball = (r: number, alpha: number, hot: number): void => {
        const [cr, cg, cb] = rgb(hot);
        const a = Math.max(0, Math.min(1, alpha * gain));
        const g = p.createRadialGradient(proj.x, proj.y, 0, proj.x, proj.y, r);
        g.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${a})`);
        g.addColorStop(0.45, `rgba(${cr}, ${cg}, ${cb}, ${a * 0.55})`);
        g.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        p.fillStyle = g;
        p.beginPath();
        p.arc(proj.x, proj.y, r, 0, Math.PI * 2);
        p.fill();
      };
      ball(rpx * 2.0, 0.36, 0);
      ball(rpx * 1.15, 0.62, 0.4);
      ball(rpx * 0.55, 0.95, 0.8);
    });
    p.restore();
  }
}

function render(): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
  drawPreview();
  if (!editing) return;
  const cam = currentCamera();
  if (showBox) drawBBox(ctx, cam, dims);
  drawPreparedModel(ctx, cam, tris, baseColor);
  // Опорные оси координат модели (X — красная, Y — зелёная, Z — синяя).
  const axisLen = Math.max(0.25, modelRadius(editing) * 0.55);
  const c = dims.center;
  const o = projectPoint(cam, { x: -c.x, y: -c.y, z: -c.z });
  const axes: Array<{ v: Vec3; color: string }> = [
    { v: { x: axisLen, y: 0, z: 0 }, color: 'rgba(255, 110, 100, 0.85)' },
    { v: { x: 0, y: axisLen, z: 0 }, color: 'rgba(120, 235, 130, 0.85)' },
    { v: { x: 0, y: 0, z: axisLen }, color: 'rgba(110, 170, 255, 0.85)' },
  ];
  ctx.save();
  ctx.lineWidth = 1.5;
  const axisLabels = ['X', 'Y↓ вниз', 'Z нос'];
  axes.forEach((a, i) => {
    const p = projectPoint(cam, { x: a.v.x - c.x, y: a.v.y - c.y, z: a.v.z - c.z });
    ctx.strokeStyle = a.color;
    ctx.beginPath();
    ctx.moveTo(o.x, o.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = a.color;
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(axisLabels[i] ?? '', p.x + 4, p.y);
  });
  ctx.restore();
  drawMarkers(cam);
  drawScaleBar(ctx, cssW, cssH, cam.scale);
}

let lastTs = 0;
function frame(ts: number): void {
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
  lastTs = ts;
  if (editing && autoRotate && !dragging) {
    yaw += dt * 0.4;
    if (yaw > Math.PI * 2) yaw -= Math.PI * 2;
    needsDraw = true;
  }
  previewFrame++;
  if (needsDraw) {
    needsDraw = false;
    render();
  } else if (editing && (editing.exhausts?.length ?? 0) > 0) {
    // Мерцание огненных шариков в мини-окне — без перерисовки основного вьюпорта.
    drawPreview();
  }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ ввод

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
  yaw += dx * 0.009;
  pitch = clamp(pitch + dy * 0.006, -1.25, 1.25);
  scheduleDraw();
});

canvas.addEventListener('pointerup', (e) => {
  pointerDown = false;
  dragging = false;
  if (moved || !editing || !markerMode) return;
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const cam = currentCamera();
  const sx = (px - cam.cx) / cam.scale;
  const sy = (py - cam.cy) / cam.scale;
  const origin = {
    x: cam.r.x * sx + cam.d.x * sy,
    y: cam.r.y * sx + cam.d.y * sy,
    z: cam.r.z * sx + cam.d.z * sy,
  };
  const hit = raycastModel(tris, origin, cam.f);
  if (!hit) {
    setStatus('Клик мимо модели — точка не добавлена', true);
    return;
  }
  const pos = {
    x: hit.point.x + dims.center.x,
    y: hit.point.y + dims.center.y,
    z: hit.point.z + dims.center.z,
  };
  addMarkerAt(pos, hit.normal);
  setStatus(`Добавлена точка: ${markerKindLabel(markerType)}`);
});

canvas.addEventListener('pointercancel', () => {
  pointerDown = false;
  dragging = false;
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = Math.exp(-e.deltaY * 0.0012);
  zoom = clamp(zoom * k, 0.3, 6);
  scheduleDraw();
}, { passive: false });

canvas.addEventListener('dblclick', () => {
  yaw = DEFAULT_YAW;
  pitch = DEFAULT_PITCH;
  zoom = 1;
  scheduleDraw();
});

// ------------------------------------------------------------------ загрузка и сохранение

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    const lower = file.name.toLowerCase();
    const existing = !!editing && isBuiltInModelId(editing.id);
    if (lower.endsWith('.json')) {
      const text = await file.text();
      const model = deserializeCustomModel(text);
      if (existing && editing) {
        const radius = clamp(Number(radiusEl.value) || modelRadius(editing), 0.05, 6);
        copyGeometryInto(editing, model, { radius, copyMarkers: true });
        radiusEl.value = modelRadius(editing).toFixed(2);
        recomputeGeometry();
        renderMarkers();
        scheduleDraw();
        setImportStatus(`Загружено в объект «${editing.title}»: ${file.name} (${editing.vertices.length} вершин, ${editing.faces.length} граней)`);
        setStatus('Модель применена к существующему объекту — проверьте форму, точки и сохраните изменения.');
      } else {
        loadModel(model);
        setImportStatus(`Загружена модель: ${model.title}`);
        setStatus(`Импортирована модель ${model.title} (.ship.json) — проверьте и сохраните`);
      }
    } else {
      const buf = await file.arrayBuffer();
      const input: ArrayBuffer | string = lower.endsWith('.obj') ? new TextDecoder().decode(buf) : buf;
      const mesh = parseMeshFile(file.name, input);
      const orientation = orientationEl.value as ModelOrientation;
      const radius = clamp(Number(radiusEl.value) || 1, 0.05, 6);
      if (existing && editing) {
        replaceModelGeometryWithMesh(editing, mesh, {
          orientation,
          radius,
          sourceFile: file.name,
        });
        radiusEl.value = modelRadius(editing).toFixed(2);
        recomputeGeometry();
        renderMarkers();
        scheduleDraw();
        setImportStatus(`Загружено в объект «${editing.title}»: ${file.name} (${editing.vertices.length} вершин, ${editing.faces.length} граней)`);
        setStatus('Модель заменена у существующего объекта (точки очищены) — расставьте точки заново и сохраните изменения.');
      } else {
        const title = file.name.replace(/\.(obj|stl)$/i, '').replace(/[_\-.]+/g, ' ').trim() || 'Пользовательский корабль';
        const model = buildModelFromMesh(mesh, {
          id: nextCustomModelId(),
          title,
          name: title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `Custom${Date.now() % 100000}`,
          description: `Пользовательская модель из файла ${file.name}.`,
          faction: 'trade',
          role: 'trader',
          radius,
          maxSpeed: 24,
          maxEnergy: 120,
          laserChance: 120,
          collisionWorld: Math.max(0.15, radius),
          rating: 300,
          bounty: 0,
          cargo: 0,
          launchMask: 0,
          orientation,
          sourceFile: file.name,
        });
        loadModel(model);
        setImportStatus(`Загружено: ${file.name} (${model.vertices.length} вершин, ${model.faces.length} граней)`);
        setStatus('Модель загружена. Расставьте точки, задайте характеристики и сохраните.');
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setImportStatus(`Ошибка: ${msg}`);
    setStatus(`Не удалось загрузить файл: ${msg}`, true);
  }
  fileInput.value = '';
});

flipNormalsBtn.addEventListener('click', handleFlipNormals);

newBtn.addEventListener('click', () => {
  resetEditor();
  fileInput.click();
});

function applyModeButtons(): void {
  modeViewBtn.classList.toggle('active', !markerMode);
  modeMarkerBtn.classList.toggle('active', markerMode);
  canvas.classList.toggle('placing', markerMode);
  markerTypeEl.disabled = !markerMode;
}

modeViewBtn.addEventListener('click', () => {
  markerMode = false;
  applyModeButtons();
});
modeMarkerBtn.addEventListener('click', () => {
  markerMode = true;
  applyModeButtons();
  if (editing) setStatus('Режим точек: кликните по поверхности модели');
});
markerTypeEl.addEventListener('change', () => {
  markerType = markerTypeEl.value as MarkerKind;
});

resetBtn.addEventListener('click', () => {
  yaw = DEFAULT_YAW;
  pitch = DEFAULT_PITCH;
  zoom = 1;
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
rescaleBtn.addEventListener('click', rescaleModel);
applyOrientBtn.addEventListener('click', () => applyOrientation());
uprightYBtn.addEventListener('click', () => {
  upAxisEl.value = '+Y';
  fwdAxisEl.value = '+Z';
  applyOrientation('+Y', '+Z');
});

field.faction.addEventListener('change', () => {
  if (!editing) return;
  const f = field.faction.value === 'empire' || field.faction.value === 'pirates' ? field.faction.value : 'trade';
  editing.custom = {
    ...(editing.custom ?? { role: 'trader' as const }),
    faction: f,
  };
  recomputeGeometry();
  scheduleDraw();
});

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-rot]'))) {
  btn.addEventListener('click', () => rotateGeometry(btn.dataset.rot as 'x' | 'y' | 'z'));
}

async function saveAndRefresh(play: boolean): Promise<void> {
  if (!editing) {
    setStatus('Сначала загрузите модель', true);
    return;
  }
  try {
    collectFormIntoEditing();
    const saved = editing;
    await saveCustomModel(saved);
    if (play) setSelectedPlayerShipModelId(saved.id);
    recomputeGeometry();
    renderMarkers();
    updateActionLabels();
    await refreshModelList();
    const builtIn = isBuiltInModelId(saved.id);
    setStatus(play
      ? `Сохранено. Корабль игрока теперь «${saved.title}» (модель ${saved.id}) — появится на титуле и в виде от третьего лица.`
      : builtIn
        ? `Изменения объекта «${saved.title}» (модель ${saved.id}) сохранены — замена действует в игре и каталоге`
        : `Сохранено: ${saved.title} (модель ${saved.id})`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus(`Ошибка сохранения: ${msg}`, true);
  }
}

saveBtn.addEventListener('click', () => { void saveAndRefresh(false); });
playBtn.addEventListener('click', () => { void saveAndRefresh(true); });

exportBtn.addEventListener('click', () => {
  if (!editing) return;
  collectFormIntoEditing();
  const text = serializeCustomModel(editing);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (editing.name || `ship-${editing.id}`).replace(/[^A-Za-z0-9]+/g, '-').toLowerCase();
  a.href = url;
  a.download = `${slug}.ship.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  setStatus(`Экспортировано: ${slug}.ship.json`);
});

deleteBtn.addEventListener('click', async () => {
  if (!editing) return;
  const id = editing.id;
  const title = editing.title;
  if (isBuiltInModelId(id)) {
    await deleteCustomModel(id);
    const builtin = cloneModelDef(getBuiltInModel(id));
    loadModel(builtin);
    setImportStatus('');
    setStatus(`Изменения для «${title}» сброшены — встроенная модель восстановлена`);
    return;
  }
  await deleteCustomModel(id);
  resetEditor();
  setImportStatus('');
  setStatus(`Модель «${title}» удалена`);
});

modelsEl.addEventListener('click', async (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-model-id]');
  if (!btn) return;
  const id = Number(btn.dataset.modelId);
  let model = getCustomModels().find((m) => m.id === id) ?? null;
  if (!model) {
    const stored = await listStoredModels();
    model = stored.find((m) => m.id === id) ?? null;
  }
  if (model) {
    loadModel(model);
    setStatus(`Открыта модель «${model.title}» (id ${model.id})`);
  }
});

function renderBuiltInList(): void {
  const models = allModels().filter((m) => isBuiltInModelId(m.id));
  const q = builtInQuery.trim().toLowerCase();
  const filtered = q
    ? models.filter((m) => `${m.id} ${m.name} ${m.title} ${m.description}`.toLowerCase().includes(q))
    : models;
  const modified = models.filter((m) => isModelOverridden(m.id)).length;
  builtInCountEl.textContent = q
    ? `(${filtered.length}/${models.length})`
    : modified > 0
      ? `(${models.length}, изм. ${modified})`
      : `(${models.length})`;
  builtInEl.innerHTML = filtered.length > 0
    ? filtered.map((m) => `
      <button class="ed-builtin-item ${editing && editing.id === m.id && isBuiltInModelId(editing.id) ? 'active' : ''}" type="button" data-builtin-id="${m.id}">
        <span class="ed-model-title">${escapeHtml(m.title)}${isModelOverridden(m.id) ? '<span class="ed-builtin-badge">изменён</span>' : ''}</span>
        <span class="ed-model-sub">id ${m.id} · ${escapeHtml(m.name)} · ${m.vertices.length} вершин</span>
      </button>`).join('')
    : '<div class="ed-note">Ничего не найдено</div>';
}

builtInEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-builtin-id]');
  if (!btn) return;
  openBuiltInModel(Number(btn.dataset.builtinId));
});
builtInSearchEl.addEventListener('input', () => {
  builtInQuery = builtInSearchEl.value;
  renderBuiltInList();
});

async function refreshModelList(): Promise<void> {
  renderBuiltInList();
  const stored = await listStoredModels();
  const list = stored.filter((m) => !isBuiltInModelId(m.id));
  list.sort((a, b) => b.id - a.id);
  modelsCountEl.textContent = list.length > 0 ? `(${list.length})` : '';
  modelsEl.innerHTML = list.length > 0
    ? list.map((m) => `
      <button class="ed-model-item ${editing && editing.id === m.id && !isBuiltInModelId(editing.id) ? 'active' : ''}" type="button" data-model-id="${m.id}">
        <span class="ed-model-title">${escapeHtml(m.title)}</span>
        <span class="ed-model-sub">id ${m.id} · ${m.vertices.length} вершин · ${m.faces.length} граней</span>
      </button>`).join('')
    : '<div class="ed-note">Пока нет сохранённых моделей</div>';
}

// ------------------------------------------------------------------ старт

if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => resizeCanvas()).observe(canvasWrap);
}
window.addEventListener('resize', () => resizeCanvas());

applyModeButtons();
resizeCanvas();
resizePreviewCanvas();
showForm(false);
updateActionLabels();
renderBuiltInList();
requestAnimationFrame(frame);
void initCustomModels().then(() => refreshModelList()).catch(() => { /* ignore */ });

// Отладочный доступ для e2e-проверок редактора.
(window as unknown as { __EDITOR__: unknown }).__EDITOR__ = {
  get editing(): ModelDef | null { return editing; },
  loadModel,
  openBuiltInModel,
  rotateGeometry,
  applyOrientation,
  addMarkerAt,
  collectFormIntoEditing,
  isOverridden: (id: number) => isModelOverridden(id),
  builtInCount: () => allModels().filter((m) => isBuiltInModelId(m.id)).length,
  /** Принудительная перерисовка вьюпорта (для детерминированных проверок). */
  forceRender: () => { needsDraw = false; render(); },
  previewInfo: () => ({ width: previewCanvas.width, height: previewCanvas.height }),
  allModelsCount: () => allModels().length,
};
