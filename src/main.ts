// Точка входа: связывает ядро, рендер, ввод, звук и DOM-интерфейс.

import './style.css';
import { Game, VIEW_COUNT, type InputFrame, type Overlay } from './core/game';
import { GLScene } from './render/gl';
import { Scene2D } from './render/scene2d';
import { UI } from './ui/ui';
import { AudioEngine } from './audio/audio';
import { InputManager, emptyInput } from './input/input';
import { getSelectedPlayerShipModelId, initCustomModels } from './core/customModels';
import { getModel, modelRadius } from './core/models';

const SAVE_KEY = 'elite3web_save_v1';

const bgCanvas = document.getElementById('bg') as HTMLCanvasElement;
const glCanvas = document.getElementById('gl') as HTMLCanvasElement;
const hudCanvas = document.getElementById('hud') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
const touchRoot = document.getElementById('touch') as HTMLElement;

const game = new Game();
const audio = new AudioEngine();
const inputMgr = new InputManager();
const ui = new UI(uiRoot);
ui.bind(game, audio, {
  onNewGame: () => {
    game.newGame();
    ui.lastSignature = '';
    ui.update(true);
    audio.setMusicMode('station');
  },
  onLoad: () => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      game.loadSave(data);
      ui.lastSignature = '';
      ui.update(true);
      return true;
    } catch {
      return false;
    }
  },
  onSave: () => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(game.toSave()));
    } catch {
      // хранилище может быть недоступно
    }
  },
  onTitle: () => {
    game.setupTitle();
    ui.lastSignature = '';
    ui.update(true);
    audio.setMusicMode('title');
  },
  hasSave: () => {
    try {
      return localStorage.getItem(SAVE_KEY) !== null;
    } catch {
      return false;
    }
  },
});

const gl = new GLScene(glCanvas);
const scene = new Scene2D(bgCanvas, hudCanvas);

// ------------------------------------------------------------------ размеры
function resize(): void {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  scene.resize(bgCanvas, hudCanvas, W, H, dpr);
  gl.resize(W, H, dpr);
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ сенсор
function buildTouchControls(): void {
  const mk = (label: string, cls: string, down: string, up?: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.className = `t-btn ${cls}`;
    b.textContent = label;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture?.(e.pointerId);
      b.classList.add('pressed');
      audio.resume();
      inputMgr.touchDown(down);
    });
    const release = (e: Event) => {
      e.preventDefault();
      b.classList.remove('pressed');
      if (up) inputMgr.touchUp(up);
      else inputMgr.touchUp(down);
    };
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    b.addEventListener('pointerleave', release);
    return b;
  };
  const left = document.createElement('div');
  left.className = 'touch-cluster touch-left';
  const rowTop = document.createElement('div');
  rowTop.className = 't-row';
  rowTop.appendChild(mk('▲', '', 'TouchPitchU'));
  const rowMid = document.createElement('div');
  rowMid.className = 't-row';
  rowMid.appendChild(mk('◀', '', 'TouchYawL'));
  rowMid.appendChild(mk('▶', '', 'TouchYawR'));
  const rowBot = document.createElement('div');
  rowBot.className = 't-row';
  rowBot.appendChild(mk('▼', '', 'TouchPitchD'));
  const rowThr = document.createElement('div');
  rowThr.className = 't-row';
  rowThr.appendChild(mk('СКОР +', 'wide', 'TouchAccel'));
  rowThr.appendChild(mk('СКОР −', 'wide', 'TouchBrake'));
  left.append(rowTop, rowMid, rowBot, rowThr);

  const right = document.createElement('div');
  right.className = 'touch-cluster touch-right';
  right.appendChild(mk('ОГОНЬ', 'wide fire', 'cmd:fire'));
  right.appendChild(mk('ЦЕЛЬ', '', 'cmd:target'));
  right.appendChild(mk('РАКЕТА', '', 'cmd:launchMissile'));
  right.appendChild(mk('ECM', '', 'cmd:ecm'));
  right.appendChild(mk('СТЫК', '', 'cmd:autoDock'));
  right.appendChild(mk('J-ДВИГ', 'wide', 'TouchFast'));
  right.appendChild(mk('ВИД', '', 'cmd:view'));
  right.appendChild(mk('СИСТЕМА', '', 'cmd:systemMap'));
  right.appendChild(mk('КАРТА', '', 'cmd:chart'));
  right.appendChild(mk('СТАТУС', '', 'cmd:status'));
  right.appendChild(mk('ИНФО', '', 'cmd:labels'));
  right.appendChild(mk('ПАУЗА', '', 'cmd:pause'));

  touchRoot.append(left, right);
}
buildTouchControls();

const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
const touchCapable = coarsePointer || (navigator.maxTouchPoints ?? 0) > 0;

function updateTouchVisibility(): void {
  const visible = touchCapable && game.mode === 'flight' && !game.overlay && !game.player.dead && !game.cutscene && !game.battleOffer && !game.mineDockOffer && !game.mineDock;
  touchRoot.classList.toggle('active', visible);
}

// ------------------------------------------------------------------ клавиатура
function openFlightOverlay(o: Overlay): void {
  if (game.mode !== 'flight' || game.overlay || game.cutscene || game.battleOffer || game.mineDockOffer || game.mineDock) return;
  inputMgr.clearKeys();
  inputMgr.clearPending();
  if (o === 'chart' || o === 'localChart') {
    game.openChart();
    if (o === 'localChart') {
      game.overlay = 'localChart';
      game.chart.cursorX = game.commander.systemSeed[3];
      game.chart.cursorY = game.commander.systemSeed[1];
      game.selectNearestToCursor();
    }
  } else if (o === 'info') {
    game.chart.selectedProps = game.currentSystem;
    game.overlay = 'info';
  } else if (o === 'pause') {
    game.overlay = 'pause';
  } else {
    game.overlay = o;
  }
  ui.lastSignature = '';
  ui.update(true);
}

window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement | null;
  if (target && target.tagName === 'INPUT') {
    // Поле ввода не должно перехватываться полётными командами.
    if (e.code === 'Enter') {
      e.preventDefault();
      target.blur();
      if (target.id === 'market-qty') {
        const btn = uiRoot.querySelector<HTMLButtonElement>('[data-act="market-buy"]');
        btn?.click();
      } else if (target.id === 'chart-search-input') {
        const btn = uiRoot.querySelector<HTMLButtonElement>('[data-act="chart-search-btn"]');
        btn?.click();
      }
    } else if (e.code === 'Escape') {
      e.preventDefault();
      target.blur();
    }
    return;
  }
  if (e.code === 'AltLeft' || e.code === 'AltRight') {
    // Alt удерживается — показываем подписи кораблей; не даём браузеру открыть меню
    e.preventDefault();
    inputMgr.keys.add(e.code);
    return;
  }
  if (e.repeat) {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    return;
  }
  audio.resume();
  // 1. Сначала интерфейс/оверлеи/меню
  if (ui.handleKey(e)) {
    e.preventDefault();
    return;
  }
  const g = game;
  if (g.mineDock) {
    e.preventDefault();
    return;
  }
  if (g.mode === 'flight' && !g.overlay) {
    // 2. Клавиши, открывающие экраны в полёте
    const overlayKeys: Record<string, Overlay> = {
      Escape: 'pause',
      KeyI: 'chart',
      KeyO: 'localChart',
      KeyP: 'info',
      KeyK: 'market',
      KeyL: 'status',
      Enter: 'cargo',
      KeyB: 'systemMap',
    };
    if (e.code in overlayKeys) {
      e.preventDefault();
      inputMgr.clearKeys();
      openFlightOverlay(overlayKeys[e.code]);
      return;
    }
    // 3. Полётные команды
    inputMgr.keyDown(e);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Tab'].includes(e.code)) {
      e.preventDefault();
    }
    return;
  }
  if (g.mode === 'flight' && g.overlay) {
    // UI.handleKey не обработал — игнорируем
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  }
});

window.addEventListener('keyup', (e) => {
  inputMgr.keyUp(e);
});
window.addEventListener('blur', () => inputMgr.clearKeys());
window.addEventListener('pointerdown', () => audio.resume(), { once: false });

// ------------------------------------------------------------------ обработка сенсорных команд
function consumeTouchCommands(): void {
  if (inputMgr.touchPending.has('view')) {
    inputMgr.touchPending.delete('view');
    game.setView((game.view + 1) % VIEW_COUNT);
    ui.update(true);
  }
  if (inputMgr.touchPending.has('chart')) {
    inputMgr.touchPending.delete('chart');
    if (game.mode === 'flight' && !game.overlay) openFlightOverlay('chart');
  }
  if (inputMgr.touchPending.has('systemMap')) {
    inputMgr.touchPending.delete('systemMap');
    if (game.mode === 'flight' && !game.overlay) openFlightOverlay('systemMap');
  }
  if (inputMgr.touchPending.has('status')) {
    inputMgr.touchPending.delete('status');
    if (game.mode === 'flight' && !game.overlay) openFlightOverlay('status');
  }
  if (inputMgr.touchPending.has('pause')) {
    inputMgr.touchPending.delete('pause');
    if (game.mode === 'flight' && !game.overlay) openFlightOverlay('pause');
  }
  if (inputMgr.touchPending.has('labels')) {
    inputMgr.touchPending.delete('labels');
    touchLabels = !touchLabels;
  }
}

// ------------------------------------------------------------------ музыка по ситуации
function updateMusic(): void {
  if (!audio.enabled || !game.config.music) {
    audio.setMusicMode('none');
    return;
  }
  let mode: 'title' | 'station' | 'space' | 'combat' | 'none' = 'none';
  if (game.mode === 'title') mode = 'title';
  else if (game.mode === 'station') mode = 'station';
  else if (game.mode === 'flight') {
    let hostile = false;
    for (const o of game.objects) {
      if (o && o.active && o.kind === 'ship' && (o.hostility & 0x04)) { hostile = true; break; }
    }
    if (game.cutscene?.purpose === 'battleOut' || game.battleTrip) hostile = true;
    mode = hostile ? 'combat' : 'space';
  }
  audio.setMusicMode(mode);
}

// ------------------------------------------------------------------ главный цикл
let touchLabels = false;
let lastTime = performance.now();
let acc = 0;
const STEP = 1 / 60;
(ui as unknown as { lastSignature: string }).lastSignature = '';
ui.update(true);

function frame(now: number): void {
  // Первый кадр rAF может иметь метку времени раньше performance.now() из
  // момента запуска — отрицательный dt ломает анимации с "% 1" и радиусом дуг.
  const dt = Math.max(0, Math.min(0.25, (now - lastTime) / 1000));
  lastTime = now;
  acc += dt;

  consumeTouchCommands();

  let steps = 0;
  while (acc >= STEP && steps < 5) {
    const active = game.mode === 'flight' && !game.overlay && !game.player.dead && !game.cutscene && !game.battleOffer && !game.mineDockOffer && !game.mineDock;
    const stepInput: InputFrame = active ? inputMgr.poll() : emptyInput();
    game.step(stepInput);
    acc -= STEP;
    steps++;
  }
  if (steps === 5) acc = 0;
  // Если шаг не выполнялся, одноразовые команды остаются в очереди до следующего шага;
  // для неактивных состояний очередь очищается, чтобы команды не «выстрелили» позже.
  if (game.mode !== 'flight' || game.overlay || game.player.dead || game.cutscene || game.battleOffer || game.mineDockOffer || game.mineDock) {
    inputMgr.clearPending();
  }

  for (const s of game.drainSfx()) audio.playSfx(s);
  updateMusic();
  const altHeld = inputMgr.keys.has('AltLeft') || inputMgr.keys.has('AltRight');
  game.labelsVisible = game.mode === 'flight' && (altHeld || touchLabels);
  updateTouchVisibility();

  gl.render(game, Math.min(2, window.devicePixelRatio || 1));
  scene.render(game, dt);
  game.fastTravelActive = false;
  ui.update();

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Пользовательские модели из редактора (IndexedDB) — до старта титула.
void initCustomModels().then(() => {
  if (game.titleObject) {
    const id = getSelectedPlayerShipModelId();
    const model = getModel(id);
    game.titleObject.modelId = id;
    game.titleObject.model = model;
    game.titleObject.radius = modelRadius(model);
  }
}).catch(() => { /* без IndexedDB работаем со встроенными моделями */ });

// Отладочный доступ (удобно для e2e-тестов)
(window as unknown as { __ELITE__: unknown }).__ELITE__ = {
  game,
  ui,
  audio,
  input: inputMgr,
  scene,
  gl,
  openFlightOverlay,
};
