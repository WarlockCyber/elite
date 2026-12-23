// DOM-интерфейс: титул, станция (рынок, оборудование), карты, статус, пауза.

import type { Game, GameMode, Overlay, SystemMapObject } from '../core/game';
import { drawSystemMap, pickSystemMapObject } from '../render/systemMap';
import { getPlanetAppearance } from '../render/planet';
import {
  GOODS,
  EQUIPMENT,
  cargoCapacity,
  cargoUsed,
  cashTenths,
  combatRank,
  equipmentName,
  formatCredits,
  formatCreditsShort,
  isTonnage,
  laserName,
  legalStatusName,
  MAX_FUEL,
  MAX_MISSILES,
  RANKS,
} from '../core/trade';
import { economyName, governmentName, prettySystemName, systemName, type SystemProperties } from '../core/galaxy';
import { MISSION_TEXT, warRankName } from '../core/missions';
import type { ActiveJob } from '../core/jobs';
import { FACTION_IDS, factionAttitudeText, factionName, factionOfSystem } from '../core/factions';
import { isBorderSystem, zoneLabel, type BorderLine } from '../core/war';
import type { AudioEngine } from '../audio/audio';

export interface UICallbacks {
  onNewGame: () => void;
  onLoad: () => boolean;
  onSave: () => void;
  onTitle: () => void;
  hasSave: () => boolean;
}

export class UI {
  root: HTMLElement;
  game!: Game;
  audio!: AudioEngine;
  cb!: UICallbacks;
  mode: GameMode = 'title';
  overlay: Overlay = null;
  marketSelected = 0;
  marketQty = 1;
  equipSelected = 0;
  equipHover = 0;
  jobsSelected = 0;
  lastSignature = '';
  chartCanvas: HTMLCanvasElement | null = null;
  /** Выбранный на карте системы объект хранится в игре и подсвечивается на HUD. */
  get systemMapSelectedId(): string | null {
    return this.game.selectedMapObjectId;
  }
  set systemMapSelectedId(id: string | null) {
    this.game.selectedMapObjectId = id ?? null;
  }
  private systemMapClickAt = 0;
  private systemMapClickId = '';
  chartInfoExpanded = false;
  searchQuery = '';
  searchResult = '';
  controlsFrom: 'title' | 'pause' | 'station' = 'title';

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('input', (e) => this.onInput(e));
    this.root.addEventListener('change', (e) => this.onInput(e));
    this.root.addEventListener('dblclick', (e) => this.onDblClick(e));
    this.root.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (t && t.id === 'chart-canvas') this.handleChartPointer(e);
      else if (t && t.id === 'system-map-canvas') this.handleSystemMapPointer(e);
    });
  }

  bind(game: Game, audio: AudioEngine, cb: UICallbacks): void {
    this.game = game;
    this.audio = audio;
    this.cb = cb;
  }

  // Вызывается из main при смене состояния; рендер по сигнатуре.
  update(force = false): void {
    const sig = this.signature();
    if (!force && sig === this.lastSignature) return;
    this.lastSignature = sig;
    this.render();
  }

  private signature(): string {
    const g = this.game;
    if (!g) return '';
    const parts: unknown[] = [g.mode, g.overlay, g.frame === 0 ? 0 : 0,
      g.pendingOffer?.id ?? '',
      g.mineDockOffer ? `mine:${g.mineDockOffer.asteroidIndex}:${g.mineDockOffer.mineName}` : '',
      g.mineDock ? `dock:${g.mineDock.asteroidIndex}:${Math.floor(g.mineDock.elapsed)}` : '',
      g.dockedMineIndex ?? '',
      g.mineDelivery ? `${g.mineDelivery.id}:${g.mineDelivery.tons}` : '',
      g.battleOffer ? `${g.battleOffer.key}:${g.battleOffer.title}` : '',
      g.cutscene ? `${g.cutscene.purpose}:${g.cutscene.stage}` : '',
      g.battleFlow ? `${g.battleFlow.key}:${g.battleFlow.phase}:${g.battleFlow.collectedFighters}` : '',
      g.activeJob ? `${g.activeJob.id}:${g.activeJob.fragmentsCollected}:${g.activeJob.asteroidDestroyed}:${g.activeJob.cargoTons}` : '',
      [...g.completedJobIds].join(','),
      g.missionPhase, g.missionDestName,
      g.commander.mission1, g.commander.mission3, g.commander.missionFlags,
      g.commander.alienComputer, g.commander.mineralLife, g.commander.invasion,
      g.commander.rankState, g.commander.shipUpgrade, g.commander.jumpFlags,
      g.currentWarRegion()];
    if (g.mode === 'station') {
      const c = g.commander;
      parts.push(
        g.docked.tab, g.docked.selected, g.docked.message, g.docked.messageFrames > 0,
        g.docked.marketSide, g.docked.quantityText, g.docked.laserType, g.docked.direction,
        this.marketSelected, this.marketQty, this.equipSelected, this.jobsSelected,
        c.cashHigh, c.cashLow, c.fuel, c.missiles, c.freeCargo, c.cargo.join(','),
        c.marketStock.join(','), g.market.prices.join(','), g.market.fuelPrice,
        c.technology, c.government, g.currentName, g.galaxyIndex, c.rating, c.legalStatus,
        g.commander.lasers.join(','), g.commander.ecm, g.commander.largeCargo,
        g.commander.fuelScoops, g.commander.dockComputer, g.commander.energyBomb,
        g.commander.energyUnit, g.commander.escapePod, g.commander.galacticDrive,
        g.commander.alienComputer, g.commander.mineralLife, g.commander.missionFlags,
        g.commander.shipUpgrade,
        g.war.battle ? `${g.war.battle.key}:${Math.ceil(g.war.battle.framesLeft / 60)}` : '',
        JSON.stringify(g.war.ownership),
      );
    }
    if (g.overlay === 'chart' || g.overlay === 'localChart') {
      const c = g.chart;
      parts.push(c.cursorX, c.cursorY, c.selectedName, c.selectedFuel, c.selectedX, c.selectedY,
        c.showInfo, this.chartInfoExpanded, this.searchQuery, this.searchResult,
        g.targetName, g.targetDistance, g.player.jumpFrames > 0,
        JSON.stringify(g.war.ownership),
        g.war.battle ? `${g.war.battle.key}:${Math.ceil(g.war.battle.framesLeft / 60)}` : '');
    }
    if (g.overlay === 'market' || g.overlay === 'status' || g.overlay === 'cargo' || g.overlay === 'info') {
      const c = g.commander;
      parts.push(c.cargo.join(','), c.cashHigh, c.cashLow, c.fuel, c.freeCargo,
        g.market.prices.join(','), g.market.stock.join(','), g.market.fuelPrice,
        c.rating, c.legalStatus, c.lasers.join(','), c.ecm, c.largeCargo, c.fuelScoops,
        c.dockComputer, c.energyBomb, c.energyUnit, c.escapePod, c.galacticDrive,
        c.missiles, g.currentName, g.targetName, g.targetDistance, g.currentSystem.technology,
        g.currentSystem.government, g.currentSystem.economy, g.currentSystem.population,
        g.currentSystem.productivity, g.chart.selectedName, g.chart.selectedFuel,
        g.chart.selectedX, g.chart.selectedY, g.chart.selectedProps?.economy,
        g.chart.selectedProps?.government, g.chart.selectedProps?.technology,
        g.chart.selectedProps?.population, g.chart.selectedProps?.productivity,
        g.mode,
        g.war.battle ? `${g.war.battle.key}:${Math.ceil(g.war.battle.framesLeft / 60)}` : '',
      );
    }
    if (g.overlay === 'pause') {
      parts.push(g.config.brake, g.config.stop, g.config.invertYaw, g.config.invertPitch, g.config.sound, g.config.music);
    }
    if (g.overlay === 'systemMap') {
      parts.push(
        this.systemMapSelectedId,
        g.navTargetId,
        g.currentName,
        g.getSystemMapObjects().map((o) => `${o.id}:${o.pos.x.toFixed(1)}:${o.pos.z.toFixed(1)}`).join('|'),
      );
    }
    if (g.overlay === 'jumpPlanet') {
      parts.push(
        g.jumpSelectIndex,
        g.jumpSelectFromChart ?? '',
        g.targetSeed ? g.targetSeed.join(',') : '',
        g.targetName,
        g.getJumpPlanetOptions().map((o) => `${o.name}:${Math.round(o.orbit)}`).join('|'),
      );
    }
    if (g.overlay === 'systemPlanets') {
      parts.push(
        g.systemPlanetsSeed ? g.systemPlanetsSeed.join(',') : '',
        g.systemPlanetsName,
        g.systemPlanetsFromChart ?? '',
      );
    }
    if (g.mode === 'gameover') {
      parts.push(g.gameoverReason, g.commander.rating);
    }
    return JSON.stringify(parts);
  }

  // --------------------------------------------------------------- рендер
  render(): void {
    const g = this.game;
    const root = this.root;
    if (!g) return;
    if (g.mode === 'title') {
      if (g.overlay === 'controls') {
        root.innerHTML = this.renderControls(false);
      } else {
        root.innerHTML = this.renderTitle();
      }
      return;
    }
    if (g.mode === 'gameover') {
      root.innerHTML = this.renderGameOver();
      return;
    }
    if (g.mode === 'station') {
      let html: string;
      if (g.overlay && g.overlay !== 'pause') {
        html = this.renderOverlay();
      } else if (g.dockedMineIndex !== null) {
        html = this.renderMineHangar();
      } else {
        html = this.renderStation();
      }
      if (g.pendingOffer) html += this.renderOffer();
      root.innerHTML = html;
      this.afterRender();
      return;
    }
    // полёт
    if (g.cutscene) {
      root.innerHTML = this.renderCutscene();
    } else if (g.battleOffer) {
      root.innerHTML = this.renderBattleOffer();
    } else if (g.mineDockOffer) {
      root.innerHTML = this.renderMineDockOffer();
    } else if (g.overlay) {
      root.innerHTML = this.renderOverlay();
    } else {
      root.innerHTML = '';
    }
    this.afterRender();
  }

  private afterRender(): void {
    const g = this.game;
    if (g.overlay === 'chart' || g.overlay === 'localChart') {
      const canvas = this.root.querySelector<HTMLCanvasElement>('#chart-canvas');
      if (canvas) {
        this.chartCanvas = canvas;
        this.drawChart(canvas, g.overlay === 'localChart');
      }
    }
    if (g.overlay === 'systemMap') {
      const canvas = this.root.querySelector<HTMLCanvasElement>('#system-map-canvas');
      if (canvas) this.drawSystemMapCanvas(canvas);
    }
    // фокус на скрытом поле ввода количества/поиска обрабатывается через input
  }

  private renderTitle(): string {
    const hasSave = this.cb?.hasSave?.() ?? false;
    return `
    <div class="screen title-screen">
      <div class="title-glow"></div>
      <div class="title-block">
        <div class="title-kicker">ФАНАТСКИЙ ПОРТ · ZX SPECTRUM · 128K</div>
        <h1 class="title-main">ELITE <span>3</span></h1>
        <div class="title-sub">КЛАДОВСКАЯ ВЕРСИЯ</div>
        <div class="title-desc">Космический симулятор · современный рендер · русский интерфейс</div>
        <div class="title-buttons">
          <button class="btn btn-primary" data-act="title-new">НОВЫЙ КОМАНДИР</button>
          <button class="btn" data-act="title-load" ${hasSave ? '' : 'disabled'}>ЗАГРУЗИТЬ</button>
          <button class="btn" data-act="title-controls">УПРАВЛЕНИЕ</button>
        </div>
        <div class="title-hint">Клавиатура · геймпад · сенсорный экран</div>
        <a class="title-catalog-link" href="./objects.html" target="_blank" rel="noopener">КАТАЛОГ КОРАБЛЕЙ И ОБЪЕКТОВ ↗</a>
      </div>
      <div class="title-footer">Неофициальный фанатский проект. Оригинальная Elite © D. Braben, I. Bell; Elite 3 (кладовская версия) — фанатская модификация.</div>
    </div>`;
  }

  private renderControls(backButton: boolean): string {
    return `
    <div class="screen overlay-screen">
      <div class="panel controls-panel">
        <div class="panel-head">
          <div class="panel-title">УПРАВЛЕНИЕ</div>
          ${backButton ? '<button class="btn btn-sm" data-act="close-overlay">Назад (Esc)</button>' : '<button class="btn btn-sm" data-act="controls-back">Назад</button>'}
        </div>
        <div class="controls-grid">
          <div class="controls-col">
            <h4>Полёт</h4>
            <ul>
              <li><b>Стрелки ← → / N M</b> — рыскание (поворот влево/вправо)</li>
              <li><b>Стрелки ↑ ↓ / S X</b> — тангаж</li>
              <li><b>Пробел / W</b> — увеличить скорость</li>
              <li><b>Shift</b> — сбавить скорость</li>
              <li><b>1 2 3 4</b> — вид: перед, зад, лево, право; <b>5</b> — от третьего лица (сверху сзади)</li>
              <li><b>A</b> — огонь лазером</li>
              <li><b>T</b> — захват цели ракеты, <b>U</b> — снять</li>
              <li><b>F</b> — пуск ракеты</li>
              <li><b>E</b> — E.C.M., <b>W</b> — энергетическая бомба</li>
              <li><b>Q</b> — спасательная капсула</li>
              <li><b>C</b> — стыковочный компьютер</li>
              <li><b>Y</b> — маскировка</li>
              <li><b>Alt</b> (удерживать) — подписи кораблей: тип, энергия, капитан</li>
            </ul>
          </div>
          <div class="controls-col">
            <h4>Навигация и экраны</h4>
            <ul>
              <li><b>H</b> — гиперпрыжок к цели</li>
              <li><b>G + H</b> — галактический прыжок</li>
              <li><b>J</b> (удерживать) — J-двигатель: сверхсветовой полёт, пока в сканере нет кораблей; обычные астероиды его не выключают, только большой астероид с шахтой на пути</li>
              <li><b>B</b> — тактическая карта системы: выбрать объект и задать курс к нему</li>
              <li><b>I</b> — карта галактики</li>
              <li><b>O</b> — ближняя карта</li>
              <li><b>P</b> — информация о системе</li>
              <li><b>K</b> — цены рынка</li>
              <li><b>L</b> — статус командира</li>
              <li><b>Enter</b> — трюм и груз</li>
              <li><b>Esc</b> — пауза / закрыть экран</li>
            </ul>
            <h4>Карта</h4>
            <ul>
              <li><b>Стрелки / WASD</b> — курсор</li>
              <li><b>D</b> — выбрать ближайшую к курсору</li>
              <li><b>T</b> — сделать целью, <b>H</b> — прыжок</li>
              <li><b>P</b> — подробности системы</li>
            </ul>
            <h4>Геймпад</h4>
            <ul>
              <li>Левый стик — рыскание/тангаж, RT — скорость+, LT — скорость−</li>
              <li>A — огонь, X — цель, B — ракета, Y — E.C.M.</li>
              <li>Start — пауза, Back — карта</li>
            </ul>
          </div>
        </div>
      </div>
    </div>`;
  }

  private renderGameOver(): string {
    const g = this.game;
    return `
    <div class="screen overlay-screen">
      <div class="panel gameover-panel">
        <div class="panel-title danger">КОМАНДИР ПОГИБ</div>
        <p class="gameover-reason">${escapeHtml(g.gameoverReason)}</p>
        <p>Итоговый боевой рейтинг: <b>${g.commander.rating}</b> (${combatRank(g.commander.rating & 0xffff, g.commander.rankState)})</p>
        <div class="btn-row">
          <button class="btn btn-primary" data-act="gameover-title">В ГЛАВНОЕ МЕНЮ</button>
        </div>
      </div>
    </div>`;
  }

  private renderOffer(): string {
    const offer = this.game.pendingOffer!;
    return `
      <div class="screen overlay-screen">
        <div class="panel offer-panel">
          <div class="panel-title">${escapeHtml(offer.title)}</div>
          <p class="offer-text">${escapeHtml(offer.text)}</p>
          <div class="btn-row offer-actions">
            <button class="btn btn-primary" data-act="offer-accept">${escapeHtml(offer.acceptText ?? 'Принять (Y)')}</button>
            <button class="btn" data-act="offer-decline">${escapeHtml(offer.declineText ?? 'Отказаться (N)')}</button>
          </div>
        </div>
      </div>`;
  }

  private renderBattleOffer(): string {
    const offer = this.game.battleOffer!;
    return `
      <div class="screen overlay-screen">
        <div class="panel offer-panel battle-offer-panel">
          <div class="panel-kicker">ГЛОБАЛЬНОЕ СОБЫТИЕ · ВОЙНА С ТАРГОНАМИ</div>
          <div class="panel-title">${escapeHtml(offer.title)}</div>
          <p class="offer-text">${escapeHtml(offer.text)}</p>
          <div class="btn-row offer-actions">
            <button class="btn btn-primary" data-act="battle-offer-accept">Участвовать (Y)</button>
            <button class="btn" data-act="battle-offer-decline">Отказаться (N)</button>
          </div>
        </div>
      </div>`;
  }

  private renderMineDockOffer(): string {
    const o = this.game.mineDockOffer!;
    return `
      <div class="screen overlay-screen">
        <div class="panel offer-panel">
          <div class="panel-kicker">ШАХТА НА АСТЕРОИДЕ</div>
          <div class="panel-title">СТЫКОВКА С ШАХТОЙ?</div>
          <p class="offer-text">${escapeHtml(o.mineName)} запрашивает: хотите состыковаться? Компьютер шахты возьмёт управление кораблём и посадит его в ангар. Добываемый ресурс: ${escapeHtml(o.resource)}.</p>
          <div class="btn-row offer-actions">
            <button class="btn btn-primary" data-act="mine-offer-accept">Стыковаться (Y)</button>
            <button class="btn" data-act="mine-offer-decline">Отказаться (N)</button>
          </div>
        </div>
      </div>`;
  }

  /** Меню ангара шахты: информация о шахте и контракт на перевозку ресурса. */
  private renderMineHangar(): string {
    const g = this.game;
    const c = g.commander;
    const info = g.getMineHangarInfo();
    if (!info) return '';
    const offer = g.getMineDeliveryOffer();
    const active = g.mineDelivery;
    const cap = cargoCapacity(c);
    const activeBlock = active ? `<div class="mission-box job-active">
        <h4>АКТИВНЫЙ КОНТРАКТ ШАХТЫ</h4>
        <div class="mission-line">Перевезти ${active.tons} т «${escapeHtml(active.resource)}» в систему ${escapeHtml(active.destName)}.</div>
        <div class="mission-line">Награда: ${formatCredits(active.reward)} — выплачивается при стыковке со станцией в целевой системе.</div>
        <div class="btn-row"><button class="btn btn-sm" data-act="mine-abandon-delivery">ОТКАЗАТЬСЯ ОТ КОНТРАКТА</button></div>
      </div>` : '';
    const offerBlock = !active && offer ? `<div class="mission-box">
        <h4>КОНТРАКТ НА ПЕРЕВОЗКУ</h4>
        <div class="mission-line">Доставить ${offer.tons} т добытого ресурса «${escapeHtml(offer.resource)}» на станцию в системе ${escapeHtml(offer.destName)}.</div>
        <div class="mission-line">Груз займёт ${offer.tons} т трюма. Награда: <b>${formatCredits(offer.reward)}</b> (после стыковки в целевой системе).</div>
        <div class="btn-row"><button class="btn btn-primary" data-act="mine-accept-delivery" ${c.freeCargo < offer.tons ? 'disabled' : ''}>ВЗЯТЬ КОНТРАКТ (2)</button></div>
        ${c.freeCargo < offer.tons ? `<div class="muted small">Не хватает места в трюме: нужно ${offer.tons} т.</div>` : ''}
      </div>` : (!active ? '<div class="muted small">Контрактов сейчас нет.</div>' : '');
    return `
      <div class="screen station-screen">
        <div class="panel station-panel">
          <div class="panel-head">
            <div class="panel-title">АНГАР ШАХТЫ · ${escapeHtml(info.mineName.toUpperCase())}</div>
            <div class="head-right">
              <span class="cash">${formatCredits(cashTenths(c))}</span>
            </div>
          </div>
          <div class="station-grid">
            <div class="station-info">
              <div class="station-name">${escapeHtml(info.mineName.toUpperCase())}</div>
              <div class="station-sub">${escapeHtml(info.description)}</div>
              <div class="stat-lines">
                <div><span>Астероид</span><b>${escapeHtml(info.asteroidName)}</b></div>
                <div><span>Добыча</span><b style="color:#ffd166">${escapeHtml(info.resource)}</b></div>
                <div><span>Кредиты</span><b>${formatCredits(cashTenths(c))}</b></div>
                <div><span>Трюм</span><b>${this.cargoUsedNow()} / ${cap} т</b></div>
                <div><span>Свободно</span><b>${c.freeCargo} т</b></div>
              </div>
              ${activeBlock}
              ${offerBlock}
            </div>
            <div class="station-actions">
              <button class="btn btn-primary big" data-act="station-launch">▶ ВЫЛЕТ (1)</button>
              <button class="btn" data-act="overlay-cargo">ТРЮМ (Enter)</button>
              <button class="btn" data-act="overlay-status">СТАТУС (L)</button>
              <button class="btn btn-danger" data-act="to-title">В МЕНЮ</button>
            </div>
          </div>
          ${g.docked.message ? `<div class="station-message">${escapeHtml(g.docked.message)}</div>` : ''}
        </div>
      </div>`;
  }

  private renderCutscene(): string {
    const g = this.game;
    const cs = g.cutscene!;
    let title = '';
    let sub = '';
    if (cs.purpose === 'battleOut') {
      if (cs.stage === 'pickup') {
        title = 'ПЕРЕБРОСКА К МЕСТУ БОЯ';
        sub = `Военный транспорт забирает ваш корабль и доставляет в систему ${prettySystemName(cs.battleName).toUpperCase()}`;
      } else {
        title = `БИТВА ЗА ПЛАНЕТУ ${prettySystemName(cs.battleName).toUpperCase()}`;
        sub = 'Военный транспорт высаживает ваш корабль в зоне боя';
      }
    } else if (cs.stage === 'pickup') {
      title = 'ВОЗВРАЩЕНИЕ С ПОЛЯ БОЯ';
      sub = 'Военный транспорт забирает ваш корабль';
    } else {
      title = `ВОЗВРАЩЕНИЕ В СИСТЕМУ ${prettySystemName(cs.originName).toUpperCase()}`;
      sub = 'Вы возвращены в исходную систему';
    }
    return `
      <div class="screen cutscene-screen">
        <div class="cutscene-bar"></div>
        <div class="cutscene-caption">
          <div class="cutscene-title">${escapeHtml(title)}</div>
          <div class="cutscene-sub">${escapeHtml(sub)}</div>
        </div>
        <div class="cutscene-bar"></div>
      </div>`;
  }

  /** Краткий список активных заданий и особых состояний для интерфейса. */
  missionSummary(): string[] {
    const g = this.game;
    const c = g.commander;
    const out: string[] = [];
    const has = (b: number) => (c.missionFlags & b) !== 0;
    // Глобальное событие: война с таргонами
    if (g.isCurrentThargoidZone()) {
      out.push('ВОЙНА С ТАРГОНАМИ: вы в зоне таргонов — у планеты их база и патруль, стыковка невозможна');
    } else {
      out.push('ВОЙНА С ТАРГОНАМИ: граница проходит по пограничным системам; красная зона занята таргонами');
    }
    if (g.war.battle) {
      const b = g.war.battle;
      const here = g.activeBattleHere();
      const phaseText: Record<string, string> = {
        fight: 'бой', base: 'атака таргонской базы',
        collect: 'сбор истребителей', depart: 'флот уходит в гипер',
      };
      if (here && g.battleFlow) {
        out.push(
          `БИТВА ЗА СИСТЕМУ ${prettySystemName(b.name).toUpperCase()} (вы здесь): ` +
          `${phaseText[g.battleFlow.phase] ?? g.battleFlow.phase}` +
          `${g.battleFlow.phase === 'collect' ? ` — ${g.battleFlow.collectedFighters} / ${g.battleFlow.totalFighters}` : ''}`,
        );
      } else {
        const secs = Math.ceil(b.framesLeft / 60);
        out.push(
          `БИТВА ЗА СИСТЕМУ ${prettySystemName(b.name).toUpperCase()}${here ? ' (вы здесь)' : ''}: ` +
          `${b.defender === 'human' ? 'атакуют таргоны' : 'атакуют люди'} — ${secs} с`,
        );
      }
      const tac = g.getBattleTacticalSummary();
      if (tac) {
        const fmt = (rows: { type: string; count: number }[]) =>
          rows.length ? rows.map((r) => `${r.type} ${r.count}`).join(', ') : '—';
        out.push(`ТАКТИЧЕСКИЙ ЭКРАН · ЛЮДИ (${tac.human.total}): ${fmt(tac.human.rows)}`);
        out.push(`ТАКТИЧЕСКИЙ ЭКРАН · ТАРГОНЫ (${tac.thargoids.total}): ${fmt(tac.thargoids.rows)}`);
      }
    }
    if (has(0x20)) {
      const evac = !!(c.rankState & 0x80) && ((c.rankState & 0x0e) >> 1) === 1;
      out.push(evac
        ? `Эвакуация: доставить беженцев в безопасную систему (${g.missionDestName || '—'})`
        : `Беженцы на борту → ${g.missionDestName || '—'}`);
    }
    if (has(0x40)) out.push('CLOAKING DEVICE установлено (клавиша Y)');
    else if (has(0x02)) out.push('Слух: в космосе появляется корабль с CLOAKING DEVICE — уничтожьте его и подберите контейнер');
    if (c.mission3 === 1 || c.mission3 === 3 || c.mission3 === 4) {
      const baseName = prettySystemName(systemName(g.galaxySeed));
      out.push(c.mission3 === 4
        ? 'Миссия 3: уничтожить таргонидов в особой системе'
        : `Миссия 3: особая система — ${baseName} (семя галактики)`);
    }
    if (c.mineralLife > 0 && !(c.mineralLife & 0x80)) {
      out.push(`MINERAL LIFE: живая колония (${c.cargo[12]} т). Кормите драгоценными камнями: 1 г на тонну при каждом прыжке`);
    } else if (c.mineralLife & 0x80) {
      out.push('MINERAL LIFE: колония погибла (очистится после высадки беженцев)');
    }
    if (c.alienComputer & 1) out.push('ALIEN COMPUTER установлен на борту');
    if (c.shipUpgrade) out.push('КОРАБЛЬ: COBRA MK4 (быстрый полёт — J)');
    if (c.invasion >= 2) {
      const region = g.currentWarRegion();
      const regionText = region === 'occupied' ? 'оккупирована таргонидами'
        : region === 'resisting' ? 'сопротивляется' : 'вне зоны боёв';
      out.push(`ВТОРЖЕНИЕ ТАРГОНИДОВ: система ${regionText}`);
      if (c.rankState & 0x80) {
        const task = (c.rankState & 0x0e) >> 1;
        const tasks: Record<number, string> = {
          1: MISSION_TEXT.mission7Task1,
          2: MISSION_TEXT.mission7Task2,
          3: MISSION_TEXT.mission7Task3,
          4: MISSION_TEXT.mission7Task4,
        };
        if (tasks[task]) out.push(`Звание: ${warRankName(c.rankState)} · ${tasks[task]}`);
        else out.push('Вступите в силы Империи на планете, которая сопротивляется');
      } else {
        out.push('Вступить в силы Империи можно на планете, которая сопротивляется (Y)');
      }
    }
    if (g.mineDelivery) {
      const d = g.mineDelivery;
      out.push(`КОНТРАКТ ШАХТЫ «${d.mineName}»: ${d.tons} т «${d.resource}» → система ${d.destName} · награда ${formatCredits(d.reward)}`);
    }
    if (g.activeJob) {
      const j = g.activeJob;
      const reward = formatCredits(j.reward);
      if (j.kind === 'cargo') {
        out.push(`ЗАДАНИЕ «${j.title}»: груз «${j.cargoName ?? 'Особый груз'}» (${j.cargoTons ?? 0} т) → система ${j.destName ?? '—'} · награда ${reward}`);
      } else {
        const got = j.fragmentsCollected ?? 0;
        const need = j.fragmentsRequired ?? 0;
        const state = got >= need
          ? `осколки собраны (${got}/${need}) — вернитесь на станцию «${j.originName}»`
          : j.asteroidDestroyed
            ? `астероид уничтожен, соберите осколки (${got}/${need}) и вернитесь на станцию «${j.originName}»`
            : `найдите и уничтожьте особый астероид в системе ${j.targetName ?? '—'}, соберите ${need} осколков`;
        out.push(`ЗАДАНИЕ «${j.title}»: ${state} · награда ${reward}`);
      }
    }
    return out;
  }

  /** Занято в трюме с учётом особого груза активного задания. */
  private cargoUsedNow(): number {
    return cargoUsed(this.game.commander) + this.game.jobCargoTons() + this.game.mineCargoTons();
  }

  private jobProgressText(job: ActiveJob): string {
    if (job.kind === 'cargo') {
      return `Груз «${job.cargoName ?? 'Особый груз'}» (${job.cargoTons ?? 0} т) на борту. ` +
        `Следуйте в систему ${job.destName ?? '—'} и состыкуйтесь со станцией.`;
    }
    const need = job.fragmentsRequired ?? 0;
    const got = job.fragmentsCollected ?? 0;
    if (got >= need) {
      return `Все осколки собраны (${got}/${need}). Вернитесь на станцию «${job.originName}» ` +
        `в систему, где взяли задание.`;
    }
    if (job.asteroidDestroyed) {
      return `Астероид уничтожен. Осколки: ${got}/${need}. Соберите осколки (можно без топливного ковша — ` +
        `пролетая сквозь них) и вернитесь на станцию «${job.originName}».`;
    }
    return `Найдите особый астероид в системе ${job.targetName ?? '—'} (следуйте маркеру на HUD), ` +
      `уничтожьте его и соберите ${need} осколков. Затем вернитесь на станцию «${job.originName}».`;
  }

  private renderJobs(): string {
    const g = this.game;
    const offers = g.getStationJobs();
    const active = g.activeJob;
    const selected = Math.min(this.jobsSelected, Math.max(0, offers.length - 1));
    const rows = offers.map((job, idx) => {
      const sel = idx === selected;
      const kindLabel = job.kind === 'cargo' ? 'ГРУЗ' : 'АСТЕРОИД';
      const target = job.kind === 'cargo' ? `Система ${job.destName ?? '—'}` : `Система ${job.targetName ?? '—'}`;
      return `<tr class="market-row job-row ${sel ? 'selected' : ''}" data-act="job-row" data-arg="${idx}">
        <td class="col-id">${kindLabel}</td>
        <td class="col-name"><b>${escapeHtml(job.title)}</b><div class="job-desc muted small">${escapeHtml(job.description)}</div></td>
        <td class="col-unit">${escapeHtml(target)}</td>
        <td class="col-price">${formatCredits(job.reward)}</td>
        <td class="col-act"><button class="btn btn-sm btn-primary" data-act="job-accept" data-arg="${escapeHtml(job.id)}" ${active ? 'disabled' : ''}>Взять</button></td>
      </tr>`;
    }).join('');
    const activeBlock = active ? `<div class="mission-box job-active">
        <h4>АКТИВНОЕ ЗАДАНИЕ</h4>
        <div class="mission-line"><b>${escapeHtml(active.title)}</b> · награда ${formatCredits(active.reward)}</div>
        <div class="mission-line">${escapeHtml(active.description)}</div>
        <div class="mission-line">${escapeHtml(this.jobProgressText(active))}</div>
        <div class="btn-row"><button class="btn btn-sm" data-act="job-abandon">ОТКАЗАТЬСЯ ОТ ЗАДАНИЯ</button></div>
      </div>` : '';
    return `
      <div class="market-wrap jobs-wrap">
        ${activeBlock}
        <table class="data-table market-table jobs-table">
          <thead><tr><th>Тип</th><th>Задание</th><th>Цель</th><th>Награда</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5" class="muted">Доступных заданий нет</td></tr>'}</tbody>
        </table>
        ${g.docked.message ? `<div class="station-message ${g.docked.messageFrames > 0 ? '' : 'faded'}">${escapeHtml(g.docked.message)}</div>` : ''}
        <div class="muted small pad">${active
          ? 'У вас уже есть активное задание — завершите или отмените его, чтобы взять новое.'
          : '↑↓ — выбор · Enter — взять · Esc — назад'}</div>
      </div>`;
  }

  private renderMissionBox(): string {
    const lines = this.missionSummary();
    if (!lines.length) return '';
    return `<div class="mission-box">
      <h4>ЗАДАНИЯ И ОСОБЫЕ СОСТОЯНИЯ</h4>
      ${lines.map((l) => `<div class="mission-line">${escapeHtml(l)}</div>`).join('')}
    </div>`;
  }

  // --------------------------------------------------------------- станция
  private renderStation(): string {
    const g = this.game;
    const c = g.commander;
    const d = g.docked;
    const stationFaction = g.objects[0]?.faction ?? factionOfSystem(g.currentSystem.government);
    let body = '';
    if (d.tab === 'main') {
      body = `
        <div class="station-grid">
          <div class="station-info">
            <div class="station-name">СТАНЦИЯ «${escapeHtml(g.currentName.toUpperCase())}»</div>
            <div class="station-sub">${economyName(g.currentSystem.economy)} · ${governmentName(g.currentSystem.government)} · тех. уровень ${g.currentSystem.technology + 1}</div>
            <div class="station-sub">Владелец: ${escapeHtml(factionName(stationFaction))}</div>
            <div class="stat-lines">
              <div><span>Кредиты</span><b>${formatCredits(cashTenths(c))}</b></div>
              <div><span>Топливо</span><b>${(c.fuel / 10).toFixed(1)} / 7.0 св. лет</b></div>
              <div><span>Трюм</span><b>${this.cargoUsedNow()} / ${cargoCapacity(c)} т</b></div>
              <div><span>Ракеты</span><b>${c.missiles} / ${MAX_MISSILES}</b></div>
              <div><span>Рейтинг</span><b>${combatRank(c.rating & 0xffff, c.rankState)}</b></div>
              <div><span>Статус</span><b>${legalStatusName(c.legalStatus)}</b></div>
            </div>
            ${this.renderMissionBox()}
          </div>
          <div class="station-actions">
            <button class="btn btn-primary big" data-act="station-launch">▶ ВЫЛЕТ (1)</button>
            <button class="btn" data-act="station-market">РЫНОК (2)</button>
            <button class="btn" data-act="station-equipment">ОБОРУДОВАНИЕ (3)</button>
            <button class="btn" data-act="station-jobs">ЗАДАНИЯ (4)</button>
            <button class="btn" data-act="overlay-status">СТАТУС (L)</button>
            <button class="btn" data-act="overlay-cargo">ТРЮМ (Enter)</button>
            <button class="btn" data-act="overlay-chart">КАРТА ГАЛАКТИКИ (I)</button>
            <button class="btn" data-act="overlay-localChart">БЛИЖНЯЯ КАРТА (O)</button>
            <button class="btn" data-act="overlay-info">ИНФОРМАЦИЯ (P)</button>
            <button class="btn" data-act="save-game">СОХРАНИТЬ</button>
            <button class="btn btn-danger" data-act="to-title">В МЕНЮ</button>
          </div>
        </div>
        ${d.message ? `<div class="station-message">${escapeHtml(d.message)}</div>` : ''}`;
    } else if (d.tab === 'market') {
      body = this.renderMarket(true);
    } else if (d.tab === 'equipment') {
      body = this.renderEquipment();
    } else if (d.tab === 'jobs') {
      body = this.renderJobs();
    } else if (d.tab === 'equipmentLaser') {
      body = this.renderLaserDirection();
    }
    return `
      <div class="screen station-screen">
        <div class="panel station-panel">
          <div class="panel-head">
            <div class="panel-title">СТАНЦИЯ · ${escapeHtml(g.currentName.toUpperCase())}</div>
            <div class="head-right">
              <span class="cash">${formatCredits(cashTenths(c))}</span>
              <button class="btn btn-sm" data-act="station-main">НАЗАД</button>
            </div>
          </div>
          ${body}
        </div>
      </div>`;
  }

  private renderMarket(docked: boolean): string {
    const g = this.game;
    const c = g.commander;
    const prices = g.market.prices;
    const stock = c.marketStock;
    const selected = Math.min(this.marketSelected, 16);
    let rows = '';
    for (let i = 0; i < 17; i++) {
      const p = GOODS[i];
      const sel = i === selected;
      rows += `<tr class="market-row ${sel ? 'selected' : ''}" data-act="market-row" data-arg="${i}">
        <td class="col-name">${escapeHtml(p.ru)}</td>
        <td class="col-unit">${p.unit}</td>
        <td class="col-price">${formatCreditsShort(prices[i])}</td>
        <td class="col-stock">${stock[i]}</td>
        <td class="col-cargo">${c.cargo[i]}</td>
      </tr>`;
    }
    const sel = GOODS[selected];
    const price = prices[selected];
    const total = price * this.marketQty;
    return `
      <div class="market-wrap">
        <table class="data-table market-table">
          <thead><tr><th>Товар</th><th>Ед.</th><th>Цена, CR</th><th>Склад</th><th>Трюм</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="trade-bar">
          <div class="trade-sel">
            <div class="trade-name">${escapeHtml(sel.ru)} <span class="muted">(${sel.unit})</span></div>
            <div class="muted small">Свободно в трюме: ${c.freeCargo} т · Всего: ${this.cargoUsedNow()} / ${cargoCapacity(c)} т · Денег: ${formatCredits(cashTenths(c))}</div>
          </div>
          <div class="qty-box">
            <button class="btn btn-sm" data-act="market-qty-dec">−</button>
            <input id="market-qty" class="qty-input" type="number" min="1" max="99" value="${this.marketQty}" data-act="market-qty-input" />
            <button class="btn btn-sm" data-act="market-qty-inc">+</button>
          </div>
          <div class="trade-buttons">
            <button class="btn btn-primary" data-act="market-buy" ${!docked ? 'disabled' : ''}>КУПИТЬ · ${formatCredits(total)}</button>
            <button class="btn" data-act="market-sell" ${!docked ? 'disabled' : ''}>ПРОДАТЬ · ${formatCredits(total)}</button>
          </div>
        </div>
        ${!docked ? '<div class="muted small pad">Торговля доступна только после стыковки со станцией.</div>' : ''}
        ${g.docked.message ? `<div class="station-message ${g.docked.messageFrames > 0 ? '' : 'faded'}">${escapeHtml(g.docked.message)}</div>` : ''}
        <div class="muted small pad">↑↓ — выбор товара · ←→ — количество · Enter — купить · S — продать · Esc — назад</div>
      </div>`;
  }

  private renderEquipment(): string {
    const g = this.game;
    const list = g.equipmentList();
    const selected = Math.min(this.equipSelected, Math.max(0, list.length - 1));
    const rows = list.map((item, idx) => {
      const owned = this.equipmentOwned(item.key);
      const price = item.key === 'fuel'
        ? g.equipmentPrice(1)
        : g.equipmentPrice(item.id);
      return `<tr class="market-row ${idx === selected ? 'selected' : ''}" data-act="equip-row" data-arg="${idx}">
        <td class="col-id">${item.id}</td>
        <td class="col-name">${escapeHtml(item.name)}${owned ? ' <span class="owned">✓</span>' : ''}</td>
        <td class="col-price">${owned ? 'установлено' : formatCredits(price)}</td>
        <td class="col-act"><button class="btn btn-sm ${owned ? '' : 'btn-primary'}" data-act="equip-buy" data-arg="${item.id}">Купить</button></td>
      </tr>`;
    }).join('');
    return `
      <div class="market-wrap">
        <table class="data-table market-table">
          <thead><tr><th>№</th><th>Оборудование</th><th>Цена</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${g.docked.message ? `<div class="station-message ${g.docked.messageFrames > 0 ? '' : 'faded'}">${escapeHtml(g.docked.message)}</div>` : ''}
        <div class="muted small pad">↑↓ — выбор · Enter — купить · Esc — назад. Доступно по тех. уровню системы: ${g.commander.technology + 1}</div>
      </div>`;
  }

  private equipmentOwned(key: string): boolean {
    const c = this.game.commander;
    switch (key) {
      case 'fuel': return c.fuel >= MAX_FUEL;
      case 'missile': return c.missiles >= MAX_MISSILES;
      case 'largeCargo': return !!c.largeCargo;
      case 'ecm': return !!c.ecm;
      case 'fuelScoops': return !!c.fuelScoops;
      case 'escapePod': return !!c.escapePod;
      case 'energyBomb': return !!c.energyBomb;
      case 'energyUnit': return !!c.energyUnit;
      case 'dockComputer': return !!c.dockComputer;
      case 'galacticDrive': return !!c.galacticDrive;
      default: return false;
    }
  }

  private renderLaserDirection(): string {
    const g = this.game;
    const c = g.commander;
    const dirs = ['Передний', 'Задний', 'Левый', 'Правый'];
    const buttons = dirs.map((d, i) => `
      <button class="btn ${i === g.docked.direction ? 'btn-primary' : ''}" data-act="laser-dir" data-arg="${i}">
        ${i} · ${d}<br><span class="muted small">сейчас: ${laserName(c.lasers[i])}</span>
      </button>`).join('');
    return `
      <div class="laser-dir-panel">
        <div class="panel-subtitle">Установка: ${laserName(g.docked.laserType)}</div>
        <div class="muted">Выберите направление. Стоимость старого лазера вернётся на счёт.</div>
        <div class="laser-dir-buttons">${buttons}</div>
        <button class="btn btn-sm" data-act="station-equipment">Отмена (Esc)</button>
        ${g.docked.message ? `<div class="station-message">${escapeHtml(g.docked.message)}</div>` : ''}
      </div>`;
  }

  // --------------------------------------------------------------- оверлеи в полёте
  private renderOverlay(): string {
    const g = this.game;
    switch (g.overlay) {
      case 'status': return this.renderStatus();
      case 'cargo': return this.renderCargo();
      case 'market': return this.renderFlightMarket();
      case 'info': return this.renderInfo();
      case 'chart':
      case 'localChart': return this.renderChart(g.overlay === 'localChart');
      case 'systemMap': return this.renderSystemMap();
      case 'jumpPlanet': return this.renderJumpPlanet();
      case 'systemPlanets': return this.renderSystemPlanets();
      case 'pause': return this.renderPause();
      case 'controls': return this.renderControls(true);
      default: return '';
    }
  }

  private systemMapObjectsSorted(): SystemMapObject[] {
    const g = this.game;
    const list = g.getSystemMapObjects();
    const dist = (o: SystemMapObject): number =>
      Math.hypot(o.pos.x - g.player.pos.x, o.pos.y - g.player.pos.y, o.pos.z - g.player.pos.z);
    const order = (o: SystemMapObject): number =>
      o.kind === 'station' ? 0 : o.kind === 'planet' ? 1 : o.kind === 'jobAsteroid' ? 2 : 3;
    return [...list].sort((a, b) => order(a) - order(b) || dist(a) - dist(b));
  }

  /** Окно «Планеты системы»: список планет выбранной на карте системы с описаниями. */
  private renderSystemPlanets(): string {
    const g = this.game;
    const options = g.getSystemPlanetsWindow();
    const props = g.chart.selectedProps;
    const name = g.systemPlanetsName || g.chart.selectedName || '—';
    const zoneLabel = (zone?: 'inner' | 'middle' | 'outer'): string =>
      zone === 'inner' ? 'внутренняя орбита' : zone === 'middle' ? 'средняя орбита' : zone === 'outer' ? 'внешняя орбита' : '';
    const cards = options.map((o) => {
      const app = getPlanetAppearance(o.seed, o.biomeZone);
      const atmo = `rgb(${Math.round(app.atmo[0])}, ${Math.round(app.atmo[1])}, ${Math.round(app.atmo[2])})`;
      const badge = o.primary ? 'главная планета' : zoneLabel(o.biomeZone);
      const water = app.kind === 'gas'
        ? 'Плотная газовая атмосфера · твёрдой поверхности нет'
        : `Вода ${Math.round(app.waterFraction * 100)}% · суша ${Math.round(app.landFraction * 100)}%`;
      return `
        <div class="planet-card" data-planet-index="${o.index}">
          <div class="planet-card-head">
            <span class="planet-dot" style="background:${atmo}"></span>
            <span class="planet-name">${escapeHtml(o.name)}</span>
            <span class="planet-badge">${escapeHtml(badge)}</span>
          </div>
          <div class="planet-sub">Орбита ${Math.round(o.orbit)} · радиус ${o.radius} · ${escapeHtml(app.biome)}</div>
          <div class="planet-desc">${escapeHtml(app.description)}</div>
          <div class="planet-meta">${escapeHtml(water)}</div>
        </div>`;
    }).join('');
    const statLines = props ? `
      <div class="stat-lines">
        <div><span>Экономика</span><b>${economyName(props.economy)}</b></div>
        <div><span>Правительство</span><b>${governmentName(props.government)}</b></div>
        <div><span>Фракция</span><b>${escapeHtml(factionName(g.systemFactionAt(props.government, props.x, props.y)))}</b></div>
        <div><span>Тех. уровень</span><b>${props.technology + 1}</b></div>
        <div><span>Население</span><b>${(props.population / 10).toFixed(1)} млрд</b></div>
        <div><span>Производительность</span><b>${props.productivity}</b></div>
        <div><span>Расстояние</span><b>${(g.chart.selectedFuel / 10).toFixed(1)} св. лет</b></div>
      </div>` : '<div class="muted small">Нет данных о системе</div>';
    return `
      <div class="screen overlay-screen">
        <div class="panel wide system-planets-panel">
          <div class="panel-head">
            <div>
              <div class="panel-kicker">КАРТА СИСТЕМЫ · ${escapeHtml(name.toUpperCase())}</div>
              <div class="panel-title">ПЛАНЕТЫ СИСТЕМЫ: ${options.length}</div>
            </div>
            <button class="btn btn-sm" data-act="system-planets-close">Закрыть (Esc)</button>
          </div>
          <div class="system-planets-layout">
            <div class="info-block system-planets-info">
              <h4>${escapeHtml(name.toUpperCase())}</h4>
              ${statLines}
            </div>
            <div class="system-planets-list">${cards || '<div class="muted small">В системе нет планет</div>'}</div>
          </div>
          <div class="btn-row">
            <button class="btn btn-sm" data-act="system-planets-close">НАЗАД К КАРТЕ (Esc)</button>
            <button class="btn btn-sm btn-primary" data-act="system-planets-target">СДЕЛАТЬ ЦЕЛЬЮ (T)</button>
          </div>
          <div class="muted small">Планеты названы по системе: «${escapeHtml(name)} 1» — главная обитаемая, далее по порядку удаления от солнца. Клик по системе на карте I или O открывает это окно.</div>
        </div>
      </div>`;
  }

  /** Окно выбора планеты в системе-цели гиперпрыжка. */
  private renderJumpPlanet(): string {
    const g = this.game;
    const options = g.getJumpPlanetOptions();
    const canJump = g.canJumpToTarget();
    const selected = options.find((o) => o.index === g.jumpSelectIndex) ?? options[0];
    const zoneText = (zone?: 'inner' | 'middle' | 'outer'): string =>
      zone === 'inner' ? 'внутренняя орбита' : zone === 'middle' ? 'средняя орбита' : zone === 'outer' ? 'внешняя орбита' : '';
    const rows = options.map((o) => {
      const meta = o.primary
        ? `главная планета · орбита ${Math.round(o.orbit)}`
        : `${zoneText(o.biomeZone)} · орбита ${Math.round(o.orbit)}`;
      return `
        <button class="jump-planet-row ${o.index === g.jumpSelectIndex ? 'selected' : ''}" data-act="jump-planet-select" data-arg="${o.index}">
          <span class="jp-index">${o.index + 1}</span>
          <span class="jp-name">${escapeHtml(o.name)}</span>
          <span class="jp-meta">${escapeHtml(meta)}</span>
        </button>`;
    }).join('');
    const targetName = g.targetName || '—';
    const costText = canJump.ok
      ? `${(canJump.cost / 10).toFixed(1)} св. лет топлива · останется ${((g.commander.fuel - canJump.cost) / 10).toFixed(1)}`
      : (canJump.reason ?? 'Прыжок невозможен');
    return `
      <div class="screen overlay-screen">
        <div class="panel jump-planet-panel">
          <div class="panel-kicker">ГИПЕРПРЫЖОК · ЦЕЛЬ: ${escapeHtml(targetName.toUpperCase())}</div>
          <div class="panel-title">ВЫБЕРИТЕ ПЛАНЕТУ ПРИБЫТИЯ</div>
          <p class="offer-text">В системе ${escapeHtml(targetName)} ${options.length} ${options.length === 1 ? 'планета' : options.length < 5 ? 'планеты' : 'планет'}. Куда выйти из гиперпространства? Корабль появится в 1200–3000 от выбранной планеты. Расход: ${escapeHtml(costText)}.</p>
          <div class="jump-planet-list">${rows || '<div class="muted small">В системе нет планет</div>'}</div>
          <div class="muted small">↑↓ или W/S — выбор планеты, 1–${options.length} — прыжок к планете, Enter — подтвердить, Esc — назад.</div>
          <div class="btn-row offer-actions">
            <button class="btn btn-primary" data-act="jump-planet-confirm" ${selected ? '' : 'disabled'}>ПРЫЖОК К ПЛАНЕТЕ (Enter)</button>
            <button class="btn" data-act="jump-planet-cancel">НАЗАД (Esc)</button>
          </div>
        </div>
      </div>`;
  }

  private renderSystemMap(): string {
    const g = this.game;
    const objects = this.systemMapObjectsSorted();
    if (!this.systemMapSelectedId || !objects.some((o) => o.id === this.systemMapSelectedId)) {
      this.systemMapSelectedId = (g.navTargetId && objects.some((o) => o.id === g.navTargetId))
        ? g.navTargetId
        : (objects[0]?.id ?? null);
    }
    const selected = objects.find((o) => o.id === this.systemMapSelectedId) ?? null;
    const nav = g.getNavTarget();
    const displayTitle = (o: SystemMapObject): string => o.title;
    const distOf = (o: SystemMapObject): number =>
      Math.hypot(o.pos.x - g.player.pos.x, o.pos.y - g.player.pos.y, o.pos.z - g.player.pos.z);
    const kindLabel: Record<string, string> = {
      station: 'база / станция',
      planet: 'планета',
      miningAsteroid: 'шахта на астероиде',
      jobAsteroid: 'особый астероид задания',
    };
    let selectedBlock = '<div class="muted">Объект не выбран</div>';
    if (selected) {
      selectedBlock = `
        <div class="stat-lines">
          <div><span>Объект</span><b style="color:${selected.color}">${escapeHtml(displayTitle(selected))}</b></div>
          <div><span>Тип</span><b>${escapeHtml(kindLabel[selected.kind] ?? selected.kind)}</b></div>
          ${selected.resource ? `<div><span>Добыча</span><b style="color:#ffd166">${escapeHtml(selected.resource)}</b></div>` : ''}
          <div><span>Дистанция</span><b>${distOf(selected).toFixed(1)}</b></div>
          <div><span>Координаты</span><b>X ${selected.pos.x.toFixed(0)} · Z ${selected.pos.z.toFixed(0)}</b></div>
        </div>
        ${selected.description ? `<div class="muted small">${escapeHtml(selected.description)}</div>` : ''}`;
    }
    const rows = objects.map((o) => `
      <button class="system-map-row ${o.id === this.systemMapSelectedId ? 'selected' : ''}" data-act="system-map-select" data-arg="${escapeHtml(o.id)}">
        <span class="map-dot" style="background:${o.color}"></span>
        <span class="map-row-name">${escapeHtml(displayTitle(o))}</span>
        <span class="map-row-dist">${distOf(o).toFixed(1)}</span>
      </button>`).join('');
    const navLine = nav
      ? `<div class="muted small">Текущая цель: <b style="color:${nav.color}">${escapeHtml(displayTitle(nav))}</b> · ${distOf(nav).toFixed(1)}</div>`
      : '<div class="muted small">Цель навигации не выбрана.</div>';
    return `
    <div class="screen overlay-screen">
      <div class="panel wide system-map-panel">
        <div class="panel-head">
          <div class="panel-title">КАРТА СИСТЕМЫ · ${escapeHtml(g.currentName.toUpperCase())}</div>
          <button class="btn btn-sm" data-act="close-overlay">Закрыть (Esc)</button>
        </div>
        <div class="chart-layout system-map-layout">
          <div class="chart-canvas-wrap">
            <canvas id="system-map-canvas" width="560" height="560"></canvas>
          </div>
          <div class="chart-side">
            <div class="info-block mini">
              <h4>ВЫБРАННЫЙ ОБЪЕКТ</h4>
              ${selectedBlock}
              <div class="btn-row">
                <button class="btn btn-sm btn-primary" data-act="system-map-go" data-arg="${selected ? escapeHtml(selected.id) : ''}" ${selected ? '' : 'disabled'}>ЛЕТЕТЬ К ОБЪЕКТУ (Enter)</button>
                <button class="btn btn-sm" data-act="system-map-clear">СБРОСИТЬ УКАЗАТЕЛЬ</button>
              </div>
              ${navLine}
            </div>
            <div class="info-block mini system-map-list-block">
              <h4>СТАЦИОНАРНЫЕ ОБЪЕКТЫ (${objects.length})</h4>
              <div class="system-map-list">${rows || '<div class="muted small">Объектов нет</div>'}</div>
            </div>
            <div class="muted small">Клик по карте или по списку — выбрать объект; двойной клик, Enter или кнопка — задать курс. Стрелки ↑↓ — выбор. <b>B</b> — открыть/закрыть карту, <b>B</b>-указатель появится на HUD.</div>
          </div>
        </div>
      </div>
    </div>`;
  }

  private drawSystemMapCanvas(canvas: HTMLCanvasElement): void {
    const g = this.game;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawSystemMap(ctx, g, { x: 0, y: 0, w: canvas.width, h: canvas.height }, {
      mini: false,
      selectedId: this.systemMapSelectedId,
      navTargetId: g.navTargetId,
    });
  }

  private systemMapPickAt(e: PointerEvent | MouseEvent): SystemMapObject | null {
    const canvas = this.root.querySelector<HTMLCanvasElement>('#system-map-canvas');
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const W = canvas.width;
    const H = canvas.height;
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
    const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * H;
    return pickSystemMapObject(this.game, { x: 0, y: 0, w: W, h: H }, px, py, 22, false);
  }

  handleSystemMapPointer(e: PointerEvent | MouseEvent): void {
    const picked = this.systemMapPickAt(e);
    if (!picked) return;
    const now = performance.now();
    const isDouble = picked.id === this.systemMapClickId && now - this.systemMapClickAt < 420;
    this.systemMapClickId = picked.id;
    this.systemMapClickAt = now;
    this.systemMapSelectedId = picked.id;
    if (isDouble) {
      // Повторный клик по тому же объекту задаёт курс (в браузере dblclick может
      // не дойти из-за перерисовки DOM после первого клика).
      this.goSystemMapTarget(picked.id);
      return;
    }
    this.audio.playSfx('beep');
    this.update(true);
  }

  private goSystemMapTarget(id: string | null): void {
    const g = this.game;
    if (!id) return;
    if (!g.setNavTarget(id)) return;
    const nav = g.getNavTarget();
    g.overlay = null;
    if (nav) {
      g.setHudMessage(`КУРС: ${nav.title.toUpperCase()}`, 160);
    }
    this.audio.playSfx('beep');
    this.update(true);
  }

  private handleSystemMapKey(e: KeyboardEvent): boolean {
    const g = this.game;
    const code = e.code;
    if (code === 'Escape' || code === 'KeyB') {
      g.overlay = null;
      this.update(true);
      return true;
    }
    const objects = this.systemMapObjectsSorted();
    if (objects.length === 0) return true;
    let idx = objects.findIndex((o) => o.id === this.systemMapSelectedId);
    if (idx < 0) idx = 0;
    if (code === 'ArrowUp' || code === 'KeyW') {
      this.systemMapSelectedId = objects[(idx - 1 + objects.length) % objects.length].id;
      this.audio.playSfx('beep');
      this.update(true);
      return true;
    }
    if (code === 'ArrowDown' || code === 'KeyS') {
      this.systemMapSelectedId = objects[(idx + 1) % objects.length].id;
      this.audio.playSfx('beep');
      this.update(true);
      return true;
    }
    if (code === 'Enter' || code === 'Space') {
      this.goSystemMapTarget(this.systemMapSelectedId ?? objects[idx].id);
      return true;
    }
    if (code === 'KeyX' || code === 'Backspace') {
      g.setNavTarget(null);
      this.systemMapSelectedId = null;
      this.update(true);
      return true;
    }
    return true;
  }

  private renderStatus(): string {
    const g = this.game;
    const c = g.commander;
    const cargoRows = GOODS.map((p, i) => c.cargo[i] > 0
      ? `<tr><td>${escapeHtml(p.ru)}</td><td>${c.cargo[i]}</td><td>${p.unit}</td></tr>` : '').join('');
    const eq: string[] = [];
    if (c.ecm) eq.push('E.C.M.');
    if (c.fuelScoops) eq.push('Топливный ковш');
    if (c.escapePod) eq.push('Спасательная капсула');
    if (c.energyBomb) eq.push('Энергетическая бомба');
    if (c.energyUnit) eq.push('Энергетический блок');
    if (c.dockComputer) eq.push('Стыковочный компьютер');
    if (c.galacticDrive) eq.push('Галактический гиперпривод');
    if (c.largeCargo) eq.push('Большой грузовой отсек');
    if (c.missionFlags & 0x40) eq.push('Устройство маскировки');
    return `
      <div class="screen overlay-screen">
        <div class="panel wide">
          <div class="panel-head">
            <div class="panel-title">СТАТУС КОМАНДИРА</div>
            <button class="btn btn-sm" data-act="close-overlay">Закрыть (Esc)</button>
          </div>
          <div class="status-grid">
            <div>
              <div class="stat-big">${escapeHtml(c.name)}</div>
              <div class="stat-lines">
                <div><span>Рейтинг</span><b>${c.rating} · ${combatRank(c.rating & 0xffff, c.rankState)}</b></div>
                <div><span>Правовой статус</span><b>${legalStatusName(c.legalStatus)}</b></div>
                <div><span>Деньги</span><b>${formatCredits(cashTenths(c))}</b></div>
                <div><span>Система</span><b>${escapeHtml(g.currentName)} · галактика ${g.galaxyIndex + 1}</b></div>
                <div><span>Топливо</span><b>${(c.fuel / 10).toFixed(1)} / 7.0 св. лет</b></div>
                <div><span>Трюм</span><b>${this.cargoUsedNow()} / ${cargoCapacity(c)} т</b></div>
                <div><span>Ракеты</span><b>${c.missiles} / ${MAX_MISSILES}</b></div>
                <div><span>Переходов</span><b>${c.jumpCount}</b></div>
              </div>
              <h4>Лазеры</h4>
              <div class="stat-lines">
                <div><span>Передний</span><b>${laserName(c.lasers[0])}</b></div>
                <div><span>Задний</span><b>${laserName(c.lasers[1])}</b></div>
                <div><span>Левый</span><b>${laserName(c.lasers[2])}</b></div>
                <div><span>Правый</span><b>${laserName(c.lasers[3])}</b></div>
              </div>
              <h4>Фракции</h4>
              <div class="stat-lines">
                ${FACTION_IDS.map((id) => `<div><span>${escapeHtml(factionName(id))}</span><b>${escapeHtml(factionAttitudeText(id, { legalStatus: c.legalStatus }))}</b></div>`).join('')}
              </div>
            </div>
            <div>
              <h4>Трюм</h4>
              <table class="data-table compact">
                <tbody>${cargoRows || '<tr><td class="muted">Трюм пуст</td></tr>'}</tbody>
              </table>
              <h4>Оборудование</h4>
              <div class="eq-list">${eq.length ? eq.map((e) => `<span class="chip">${e}</span>`).join('') : '<span class="muted">Нет установленного оборудования</span>'}</div>
              ${c.alienComputer & 1 ? '<div class="eq-list" style="margin-top:6px"><span class="chip">ALIEN COMPUTER</span></div>' : ''}
              <h4>Задания</h4>
              <div class="mission-list">
                ${this.missionSummary().length
                  ? this.missionSummary().map((l) => `<div class="mission-line">${escapeHtml(l)}</div>`).join('')
                  : '<span class="muted">Активных заданий нет</span>'}
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }

  private renderCargo(): string {
    const g = this.game;
    const c = g.commander;
    const jobCargo = g.activeJob && g.activeJob.kind === 'cargo'
      ? `<tr><td>${escapeHtml(g.activeJob.cargoName ?? 'Особый груз')} <span class="muted">(задание)</span></td><td>т</td><td>${g.activeJob.cargoTons ?? 0}</td><td>—</td></tr>`
      : '';
    const mineCargo = g.mineDelivery
      ? `<tr><td>${escapeHtml(g.mineDelivery.resource)} <span class="muted">(контракт шахты)</span></td><td>т</td><td>${g.mineDelivery.tons}</td><td>—</td></tr>`
      : '';
    const rows = GOODS.map((p, i) => `<tr class="${c.cargo[i] ? '' : 'muted-row'}">
      <td>${escapeHtml(p.ru)}</td><td>${p.unit}</td><td>${c.cargo[i]}</td>
      <td>${formatCreditsShort(g.market.prices[i])}</td></tr>`).join('') + jobCargo + mineCargo;
    return `
      <div class="screen overlay-screen">
        <div class="panel wide">
          <div class="panel-head">
            <div class="panel-title">ТРЮМ · ${this.cargoUsedNow()} / ${cargoCapacity(c)} Т</div>
            <button class="btn btn-sm" data-act="close-overlay">Закрыть (Esc)</button>
          </div>
          <table class="data-table compact">
            <thead><tr><th>Товар</th><th>Ед.</th><th>Количество</th><th>Цена здесь</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <div class="muted small pad">Свободно: ${c.freeCargo} т · Деньги: ${formatCredits(cashTenths(c))}</div>
        </div>
      </div>`;
  }

  private renderFlightMarket(): string {
    const g = this.game;
    const c = g.commander;
    const rows = GOODS.map((p, i) => `<tr>
      <td>${escapeHtml(p.ru)}</td><td>${p.unit}</td>
      <td>${formatCreditsShort(g.market.prices[i])}</td>
      <td>${g.market.stock[i]}</td><td>${c.cargo[i]}</td></tr>`).join('');
    return `
      <div class="screen overlay-screen">
        <div class="panel wide">
          <div class="panel-head">
            <div class="panel-title">ЦЕНЫ РЫНКА · ${escapeHtml(g.currentName.toUpperCase())}</div>
            <button class="btn btn-sm" data-act="close-overlay">Закрыть (Esc)</button>
          </div>
          <table class="data-table compact">
            <thead><tr><th>Товар</th><th>Ед.</th><th>Цена, CR</th><th>Склад</th><th>Трюм</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <div class="muted small pad">Сделки доступны только на станции. Свободно в трюме: ${c.freeCargo} т.</div>
        </div>
      </div>`;
  }

  private renderInfo(): string {
    const g = this.game;
    const cur = g.currentSystem;
    const sel = g.chart.selectedProps;
    const targetProps = g.targetSeed ? g.chart.selectedProps : undefined;
    void targetProps;
    const block = (title: string, p: SystemProperties | undefined, extra?: string) => {
      if (!p) return `<div class="info-block"><h4>${title}</h4><div class="muted">Не выбрано</div></div>`;
      return `<div class="info-block">
        <h4>${title}: ${escapeHtml(prettySystemName(p.name).toUpperCase())}</h4>
        <div class="stat-lines">
          <div><span>Координаты</span><b>(${p.x}, ${p.y})</b></div>
          <div><span>Экономика</span><b>${economyName(p.economy)}</b></div>
          <div><span>Правительство</span><b>${governmentName(p.government)}</b></div>
          <div><span>Фракция</span><b>${escapeHtml(factionName(g.systemFactionAt(p.government, p.x, p.y)))}</b></div>
          <div><span>Тех. уровень</span><b>${p.technology + 1}</b></div>
          <div><span>Население</span><b>${(p.population / 10).toFixed(1)} млрд</b></div>
          <div><span>Производительность</span><b>${p.productivity}</b></div>
          ${extra ?? ''}
        </div>
      </div>`;
    };
    const targetFuel = g.chart.selectedName && g.chart.selectedFuel
      ? `<div><span>Расход топлива</span><b>${(g.chart.selectedFuel / 10).toFixed(1)} св. лет</b></div>` : '';
    return `
      <div class="screen overlay-screen">
        <div class="panel wide">
          <div class="panel-head">
            <div class="panel-title">ИНФОРМАЦИЯ О СИСТЕМАХ</div>
            <button class="btn btn-sm" data-act="close-overlay">Закрыть (Esc)</button>
          </div>
          <div class="info-grid">
            ${block('Текущая система', cur)}
            ${block('Цель на карте', sel, targetFuel)}
          </div>
          <div class="muted small pad">Выберите систему на карте (I), чтобы увидеть её характеристики.</div>
        </div>
      </div>`;
  }

  private renderChart(local: boolean): string {
    const g = this.game;
    const c = g.chart;
    const target = g.targetSeed ? g.targetName : '—';
    const canJump = g.canJumpToTarget();
    const jumpBtn = g.mode === 'flight'
      ? `<button class="btn btn-primary" data-act="chart-jump" ${canJump.ok ? '' : 'disabled'}>ГИПЕРПРЫЖОК (H)</button>`
      : '';
    const fuelLeft = (g.commander.fuel / 10).toFixed(1);
    return `
      <div class="screen overlay-screen">
        <div class="panel wide chart-panel">
          <div class="panel-head">
            <div class="panel-title">${local ? 'БЛИЖНЯЯ КАРТА' : 'КАРТА ГАЛАКТИКИ'} · ГАЛАКТИКА ${g.galaxyIndex + 1}</div>
            <button class="btn btn-sm" data-act="close-overlay">Закрыть (Esc)</button>
          </div>
          <div class="chart-layout">
            <div class="chart-canvas-wrap">
              <canvas id="chart-canvas" width="560" height="560"></canvas>
            </div>
            <div class="chart-side">
              <div class="info-block">
                <h4>КУРСОР</h4>
                <div class="stat-lines">
                  <div><span>Координаты</span><b>(${c.cursorX}, ${c.cursorY})</b></div>
                  <div><span>Ближайшая</span><b>${escapeHtml(c.selectedName || '—')}</b></div>
                  <div><span>Зона</span><b>${escapeHtml(zoneLabel(c.cursorX, c.cursorY, g.warZoneAt(c.cursorX, c.cursorY)))}</b></div>
                  ${g.war.battle ? `<div><span>Битва</span><b>${escapeHtml(prettySystemName(g.war.battle.name))} · ${Math.ceil(g.war.battle.framesLeft / 60)} с (${g.war.battle.defender === 'human' ? 'атакуют таргоны' : 'атакуют люди'})</b></div>` : ''}
                  <div><span>Топливо</span><b>${c.selectedFuel ? (c.selectedFuel / 10).toFixed(1) + ' св. лет' : '0'}</b></div>
                </div>
              </div>
              <div class="info-block">
                <h4>ЦЕЛЬ</h4>
                <div class="stat-lines">
                  <div><span>Система</span><b>${escapeHtml(target)}</b></div>
                  <div><span>Стоимость</span><b>${g.targetDistance ? (g.targetDistance / 10).toFixed(1) + ' св. лет' : '—'}</b></div>
                  <div><span>В баке</span><b>${fuelLeft} св. лет</b></div>
                </div>
                <div class="btn-row">
                  <button class="btn btn-sm" data-act="chart-select-target">СДЕЛАТЬ ЦЕЛЬЮ (T)</button>
                  <button class="btn btn-sm" data-act="chart-info-toggle">ПОДРОБНЕЕ (P)</button>
                </div>
                <div class="btn-row">
                  <button class="btn btn-sm btn-primary" data-act="chart-planets" ${g.chart.selectedSeed ? '' : 'disabled'}>ПЛАНЕТЫ СИСТЕМЫ</button>
                </div>
                ${!canJump.ok && g.mode === 'flight' ? `<div class="muted small">${escapeHtml(canJump.reason ?? '')}</div>` : ''}
              </div>
              ${c.showInfo && c.selectedProps ? this.renderSystemMini(c.selectedProps) : ''}
              <div class="chart-search">
                <input id="chart-search-input" class="text-input" type="text" placeholder="Поиск системы по имени" value="${escapeHtml(this.searchQuery)}" data-act="chart-search-input" />
                <button class="btn btn-sm" data-act="chart-search-btn">НАЙТИ</button>
              </div>
              ${this.searchResult ? `<div class="muted small">${escapeHtml(this.searchResult)}</div>` : ''}
              <div class="btn-row">
                ${jumpBtn}
              </div>
              <div class="muted small">
                ${local ? 'Показаны соседние системы. ' : ''}Красная область — зона таргонов; неровная граница проходит по пограничным системам. Периодически за одну из пограничных систем идёт битва — по её итогам система переходит к людям или таргонам.<br>
                Клик по системе — открыть окно с её планетами; клик по пустому месту — навести курсор, двойной клик — выбрать целью. Курсор: стрелки/WASD, D — ближайшая, T — цель, P — подробности${g.mode === 'flight' ? ', H — выбор планеты и прыжок' : ''}.
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }

  private renderSystemMini(p: SystemProperties): string {
    const g = this.game;
    return `<div class="info-block mini">
      <h4>${escapeHtml(prettySystemName(p.name).toUpperCase())}</h4>
      <div class="stat-lines">
        <div><span>Экономика</span><b>${economyName(p.economy)}</b></div>
        <div><span>Правительство</span><b>${governmentName(p.government)}</b></div>
        <div><span>Фракция</span><b>${escapeHtml(factionName(g.systemFactionAt(p.government, p.x, p.y)))}</b></div>
        <div><span>Тех. уровень</span><b>${p.technology + 1}</b></div>
        <div><span>Население</span><b>${(p.population / 10).toFixed(1)} млрд</b></div>
        <div><span>Производительность</span><b>${p.productivity}</b></div>
      </div>
    </div>`;
  }

  private renderPause(): string {
    const g = this.game;
    return `
      <div class="screen overlay-screen">
        <div class="panel pause-panel">
          <div class="panel-title">ПАУЗА</div>
          <div class="btn-col">
            <button class="btn btn-primary" data-act="close-overlay">ПРОДОЛЖИТЬ</button>
            <button class="btn" data-act="pause-controls">УПРАВЛЕНИЕ</button>
            <button class="btn" data-act="pause-toggle-brake">АВТОТОРМОЖЕНИЕ: ${g.config.brake ? 'ВКЛ' : 'ВЫКЛ'} (D)</button>
            <button class="btn" data-act="pause-toggle-stop">МГНОВЕННЫЙ СТОП: ${g.config.stop ? 'ВКЛ' : 'ВЫКЛ'} (R)</button>
            <button class="btn" data-act="pause-toggle-invyaw">ИНВЕРСИЯ РЫСКАНИЯ: ${g.config.invertYaw ? 'ВКЛ' : 'ВЫКЛ'} (B)</button>
            <button class="btn" data-act="pause-toggle-invpitch">ИНВЕРСИЯ ТАНГАЖА: ${g.config.invertPitch ? 'ВКЛ' : 'ВЫКЛ'} (Y)</button>
            <button class="btn" data-act="pause-toggle-sound">ЗВУК: ${g.config.sound ? 'ВКЛ' : 'ВЫКЛ'} (S)</button>
            <button class="btn" data-act="pause-toggle-music">МУЗЫКА: ${g.config.music ? 'ВКЛ' : 'ВЫКЛ'}</button>
            <button class="btn btn-danger" data-act="to-title">ВЫЙТИ В МЕНЮ</button>
          </div>
        </div>
      </div>`;
  }

  // --------------------------------------------------------------- события
  private onClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>('[data-act]');
    if (!el) return;
    const act = el.dataset.act!;
    const arg = el.dataset.arg;
    this.dispatch(act, arg, e);
  }

  private onDblClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    if (target.id === 'chart-canvas') {
      const g = this.game;
      if (g.chart.selectedSeed) {
        g.setTargetFromChart();
        g.setHudMessage(`ЦЕЛЬ: ${g.targetName.toUpperCase()} · ${(g.targetDistance / 10).toFixed(1)} СВ. ЛЕТ`, 150);
      }
      this.update(true);
    } else if (target.id === 'system-map-canvas') {
      const picked = this.systemMapPickAt(e);
      if (picked) {
        this.systemMapSelectedId = picked.id;
        this.goSystemMapTarget(picked.id);
      }
    }
  }

  private onInput(e: Event): void {
    const el = e.target as HTMLInputElement;
    if (!el || !el.dataset) return;
    const act = el.dataset.act;
    if (act === 'market-qty-input') {
      const v = parseInt(el.value, 10);
      if (!Number.isNaN(v)) this.marketQty = Math.max(1, Math.min(99, v));
      return;
    }
    if (act === 'chart-search-input') {
      this.searchQuery = el.value;
    }
  }

  private dispatch(act: string, arg: string | undefined, e?: Event): void {
    const g = this.game;
    switch (act) {
      case 'title-new':
        this.audio.resume();
        this.cb.onNewGame();
        return;
      case 'title-load':
        this.audio.resume();
        this.cb.onLoad();
        return;
      case 'title-controls':
        g.overlay = 'controls';
        this.controlsFrom = 'title';
        this.update(true);
        return;
      case 'controls-back':
        g.overlay = null;
        this.update(true);
        return;
      case 'gameover-title':
        this.cb.onTitle();
        return;
      case 'offer-accept':
        g.acceptOffer();
        this.update(true);
        return;
      case 'offer-decline':
        g.declineOffer();
        this.update(true);
        return;
      case 'battle-offer-accept':
        this.audio.resume();
        g.acceptBattleOffer();
        this.update(true);
        return;
      case 'battle-offer-decline':
        g.declineBattleOffer();
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'mine-offer-accept':
        g.acceptMineDockOffer();
        this.update(true);
        return;
      case 'mine-offer-decline':
        g.declineMineDockOffer();
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'mine-accept-delivery': {
        const res = g.acceptMineDelivery();
        if (!res.ok) {
          g.docked.message = res.error ?? 'Ошибка';
          g.docked.messageFrames = 200;
          this.audio.playSfx('error');
        }
        this.update(true);
        return;
      }
      case 'mine-abandon-delivery':
        g.abandonMineDelivery();
        this.update(true);
        return;
      case 'close-overlay':
        if (g.mode === 'station' && g.overlay === 'pause') {
          g.overlay = null;
        } else if (g.mode === 'station') {
          g.overlay = null;
        } else {
          g.overlay = null;
        }
        this.update(true);
        return;
      case 'to-title':
        this.cb.onTitle();
        return;
      case 'save-game':
        this.cb.onSave();
        g.docked.message = 'СОХРАНЕНО';
        g.docked.messageFrames = 180;
        this.update(true);
        return;
      case 'station-launch':
        g.launchFromStation();
        this.audio.resume();
        this.update(true);
        return;
      case 'station-main':
        g.docked.tab = 'main';
        g.docked.message = '';
        this.update(true);
        return;
      case 'station-market':
        g.docked.tab = 'market';
        g.docked.marketSide = 'buy';
        this.marketSelected = 0;
        this.marketQty = 1;
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'station-equipment':
        g.docked.tab = 'equipment';
        this.equipSelected = 0;
        g.docked.message = '';
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'station-jobs':
        g.docked.tab = 'jobs';
        this.jobsSelected = 0;
        g.docked.message = '';
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'job-row':
        this.jobsSelected = Number(arg) || 0;
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'job-accept': {
        const res = g.acceptJob(arg ?? '');
        g.docked.message = res.ok ? (res.message ?? 'ЗАДАНИЕ ПРИНЯТО') : (res.error ?? 'Ошибка');
        g.docked.messageFrames = 240;
        if (res.ok) { this.audio.playSfx('ok'); this.jobsSelected = 0; }
        this.update(true);
        return;
      }
      case 'job-abandon': {
        const res = g.abandonJob();
        g.docked.message = res.ok ? (res.message ?? 'ЗАДАНИЕ ОТМЕНЕНО') : (res.error ?? 'Ошибка');
        g.docked.messageFrames = 240;
        if (res.ok) this.audio.playSfx('beep');
        this.update(true);
        return;
      }
      case 'overlay-status':
        g.overlay = 'status';
        this.update(true);
        return;
      case 'overlay-cargo':
        g.overlay = 'cargo';
        this.update(true);
        return;
      case 'overlay-info':
        if (g.mode === 'flight') g.chart.selectedProps = g.chart.selectedProps ?? g.currentSystem;
        g.overlay = 'info';
        this.update(true);
        return;
      case 'overlay-chart':
        g.overlay = null;
        g.openChart();
        this.update(true);
        return;
      case 'overlay-localChart':
        g.overlay = null;
        g.openChart();
        g.overlay = 'localChart';
        g.chart.cursorX = g.commander.systemSeed[3];
        g.chart.cursorY = g.commander.systemSeed[1];
        g.selectNearestToCursor();
        this.update(true);
        return;
      case 'market-row':
        this.marketSelected = Number(arg);
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'market-qty-inc':
        this.marketQty = Math.min(99, this.marketQty + 1);
        this.update(true);
        return;
      case 'market-qty-dec':
        this.marketQty = Math.max(1, this.marketQty - 1);
        this.update(true);
        return;
      case 'market-buy': {
        const res = g.buy(this.marketSelected, this.marketQty);
        g.docked.message = res.ok ? `Куплено: ${GOODS[this.marketSelected].ru} × ${this.marketQty}` : (res.error ?? 'Ошибка');
        g.docked.messageFrames = 180;
        if (res.ok) this.marketQty = 1;
        this.update(true);
        return;
      }
      case 'market-sell': {
        const res = g.sell(this.marketSelected, this.marketQty);
        g.docked.message = res.ok ? `Продано: ${GOODS[this.marketSelected].ru} × ${this.marketQty}` : (res.error ?? 'Ошибка');
        g.docked.messageFrames = 180;
        if (res.ok) this.marketQty = 1;
        this.update(true);
        return;
      }
      case 'equip-row':
        this.equipSelected = Number(arg);
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'equip-buy': {
        const id = Number(arg);
        this.buyEquipment(id);
        return;
      }
      case 'laser-dir':
        g.confirmLaserDirection(Number(arg));
        this.update(true);
        return;
      case 'system-map-select':
        if (arg) {
          this.systemMapSelectedId = arg;
          this.audio.playSfx('beep');
          this.update(true);
        }
        return;
      case 'system-map-go':
        this.goSystemMapTarget(arg || this.systemMapSelectedId);
        return;
      case 'system-map-clear':
        g.setNavTarget(null);
        this.systemMapSelectedId = null;
        g.setHudMessage('УКАЗАТЕЛЬ СБРОШЕН', 100);
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'pause-controls':
        g.overlay = 'controls';
        this.controlsFrom = 'pause';
        this.update(true);
        return;
      case 'pause-toggle-brake':
        g.config.brake = !g.config.brake;
        this.update(true);
        return;
      case 'pause-toggle-stop':
        g.config.stop = !g.config.stop;
        this.update(true);
        return;
      case 'pause-toggle-invyaw':
        g.config.invertYaw = !g.config.invertYaw;
        this.update(true);
        return;
      case 'pause-toggle-invpitch':
        g.config.invertPitch = !g.config.invertPitch;
        this.update(true);
        return;
      case 'pause-toggle-sound':
        g.config.sound = !g.config.sound;
        this.audio.setEnabled(g.config.sound);
        this.update(true);
        return;
      case 'pause-toggle-music':
        g.config.music = !g.config.music;
        this.audio.musicEnabled = g.config.music;
        if (!g.config.music) this.audio.setMusicMode('none');
        else this.audio.setMusicMode('space');
        this.update(true);
        return;
      case 'chart-select-target':
        g.setTargetFromChart();
        this.update(true);
        return;
      case 'chart-info-toggle':
        g.chart.showInfo = !g.chart.showInfo;
        this.update(true);
        return;
      case 'chart-planets':
        g.openSystemPlanets();
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'system-planets-close':
        g.closeSystemPlanets();
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'system-planets-target':
        g.setTargetFromChart();
        g.closeSystemPlanets();
        this.audio.playSfx('ok');
        this.update(true);
        return;
      case 'chart-jump':
        if (g.mode === 'flight') {
          g.openJumpPlanetSelect();
        }
        this.update(true);
        return;
      case 'jump-planet-select':
        g.jumpSelectIndex = Math.max(0, Number(arg) || 0);
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'jump-planet-confirm':
        if (g.mode === 'flight') {
          g.startJump(g.jumpSelectIndex);
          this.audio.playSfx('ok');
        }
        this.update(true);
        return;
      case 'jump-planet-cancel':
        g.cancelJumpPlanetSelect();
        this.audio.playSfx('beep');
        this.update(true);
        return;
      case 'chart-search-btn':
        this.doSearch();
        return;
      default:
        break;
    }
    if (e) e.preventDefault();
  }

  private buyEquipment(id: number): void {
    const g = this.game;
    const res = g.buyEquipment(id);
    if (res.ok && res.needsDirection) {
      this.update(true);
      return;
    }
    this.update(true);
  }

  private doSearch(): void {
    const g = this.game;
    const q = this.searchQuery.trim();
    if (!q) {
      this.searchResult = 'Введите имя системы';
      this.update(true);
      return;
    }
    if (g.searchSystemByName(q)) {
      this.searchResult = `Найдено: ${g.chart.selectedName}`;
    } else {
      this.searchResult = `Система «${q}» не найдена`;
    }
    this.update(true);
  }

  // --------------------------------------------------------------- клавиатура в меню
  handleKey(e: KeyboardEvent): boolean {
    const g = this.game;
    if (!g) return false;
    const code = e.code;

    if (g.mode === 'title') {
      if (g.overlay === 'controls') {
        if (code === 'Escape' || code === 'Enter') { g.overlay = null; this.update(true); return true; }
        return false;
      }
      if (code === 'Enter' || code === 'Space') { this.audio.resume(); this.cb.onNewGame(); return true; }
      if (code === 'KeyC') { g.overlay = 'controls'; this.controlsFrom = 'title'; this.update(true); return true; }
      if (code === 'KeyL' && this.cb.hasSave()) { this.audio.resume(); this.cb.onLoad(); return true; }
      return false;
    }
    if (g.mode === 'gameover') {
      if (code === 'Enter' || code === 'Space' || code === 'Escape') { this.cb.onTitle(); return true; }
      return false;
    }

    if (g.cutscene) {
      // Кат-сцена: клавиши не открывают экраны и не управляют полётом.
      return true;
    }
    if (g.battleOffer) {
      if (code === 'KeyY' || code === 'Enter') {
        g.acceptBattleOffer();
        this.audio.playSfx('ok');
        this.update(true);
        return true;
      }
      if (code === 'KeyN' || code === 'Escape') {
        g.declineBattleOffer();
        this.audio.playSfx('beep');
        this.update(true);
        return true;
      }
      return true;
    }

    if (g.mineDock) {
      // Автоматическая стыковка: управление у компьютера шахты.
      return true;
    }
    if (g.mineDockOffer) {
      if (code === 'KeyY' || code === 'Enter') {
        g.acceptMineDockOffer();
        this.audio.playSfx('beep');
        this.update(true);
        return true;
      }
      if (code === 'KeyN' || code === 'Escape') {
        g.declineMineDockOffer();
        this.audio.playSfx('beep');
        this.update(true);
        return true;
      }
      return true;
    }

    if (g.pendingOffer) {
      if (code === 'KeyY' || code === 'Enter') {
        g.acceptOffer();
        this.audio.playSfx('ok');
        this.update(true);
        return true;
      }
      if (code === 'KeyN' || code === 'Escape') {
        g.declineOffer();
        this.audio.playSfx('beep');
        this.update(true);
        return true;
      }
      return true;
    }

    // Закрытие оверлеев
    if (g.overlay) {
      if (g.overlay === 'chart' || g.overlay === 'localChart') {
        return this.handleChartKey(e);
      }
      if (g.overlay === 'systemMap') {
        return this.handleSystemMapKey(e);
      }
      if (g.overlay === 'pause') {
        return this.handlePauseKey(e);
      }
      if (g.overlay === 'controls') {
        if (code === 'Escape' || code === 'Enter') {
          g.overlay = this.controlsFrom === 'pause' ? 'pause' : null;
          this.update(true);
          return true;
        }
        return false;
      }
      if (g.overlay === 'jumpPlanet') {
        return this.handleJumpPlanetKey(e);
      }
      if (g.overlay === 'systemPlanets') {
        return this.handleSystemPlanetsKey(e);
      }
      if (code === 'Escape') {
        g.overlay = null;
        this.update(true);
        return true;
      }
      return false;
    }

    if (g.mode === 'station') {
      return this.handleStationKey(e);
    }
    return false;
  }

  private handlePauseKey(e: KeyboardEvent): boolean {
    const g = this.game;
    const code = e.code;
    if (code === 'Escape' || code === 'Space') {
      g.overlay = null; this.update(true); return true;
    }
    if (code === 'KeyD') { g.config.brake = !g.config.brake; this.update(true); return true; }
    if (code === 'KeyR') { g.config.stop = !g.config.stop; this.update(true); return true; }
    if (code === 'KeyB') { g.config.invertYaw = !g.config.invertYaw; this.update(true); return true; }
    if (code === 'KeyY') { g.config.invertPitch = !g.config.invertPitch; this.update(true); return true; }
    if (code === 'KeyS') {
      g.config.sound = !g.config.sound;
      this.audio.setEnabled(g.config.sound);
      this.update(true); return true;
    }
    if (code === 'KeyC') { g.overlay = 'controls'; this.controlsFrom = 'pause'; this.update(true); return true; }
    if (code === 'KeyQ' || code === 'KeyM') { this.cb.onTitle(); return true; }
    return false;
  }

  private handleStationKey(e: KeyboardEvent): boolean {
    const g = this.game;
    const code = e.code;
    if (g.dockedMineIndex !== null) {
      if (code === 'Digit1' || code === 'Space') { this.dispatch('station-launch', undefined); return true; }
      if (code === 'Digit2' || code === 'KeyY') { this.dispatch('mine-accept-delivery', undefined); return true; }
      if (code === 'KeyX' || code === 'Backspace') { this.dispatch('mine-abandon-delivery', undefined); return true; }
      if (code === 'KeyL') { g.overlay = 'status'; this.update(true); return true; }
      if (code === 'Enter' || code === 'KeyC') { g.overlay = 'cargo'; this.update(true); return true; }
      return true;
    }
    const d = g.docked;
    if (code === 'Escape') {
      if (d.tab === 'equipmentLaser') { d.tab = 'equipment'; this.update(true); return true; }
      if (d.tab !== 'main') { d.tab = 'main'; d.message = ''; this.update(true); return true; }
      // пауза в меню станции не нужна
      return true;
    }
    if (d.tab === 'main') {
      if (code === 'Digit1') { this.dispatch('station-launch', undefined); return true; }
      if (code === 'Digit2') { this.dispatch('station-market', undefined); return true; }
      if (code === 'Digit3') { this.dispatch('station-equipment', undefined); return true; }
      if (code === 'Digit4') { this.dispatch('station-jobs', undefined); return true; }
      if (code === 'KeyL') { g.overlay = 'status'; this.update(true); return true; }
      if (code === 'Enter' || code === 'KeyC') { g.overlay = 'cargo'; this.update(true); return true; }
      if (code === 'KeyI') { this.dispatch('overlay-chart', undefined); return true; }
      if (code === 'KeyO') { this.dispatch('overlay-localChart', undefined); return true; }
      if (code === 'KeyP') { g.overlay = 'info'; this.update(true); return true; }
      if (code === 'KeyS') { this.dispatch('save-game', undefined); return true; }
      return true;
    }
    if (d.tab === 'market') {
      if (code === 'ArrowUp' || code === 'KeyW') { this.marketSelected = (this.marketSelected + 16) % 17; this.update(true); return true; }
      if (code === 'ArrowDown' || code === 'KeyS') { this.marketSelected = (this.marketSelected + 1) % 17; this.update(true); return true; }
      if (code === 'ArrowLeft' || code === 'KeyA') { this.marketQty = Math.max(1, this.marketQty - 1); this.update(true); return true; }
      if (code === 'ArrowRight' || code === 'KeyD') { this.marketQty = Math.min(99, this.marketQty + 1); this.update(true); return true; }
      if (code === 'Enter') { this.dispatch('market-buy', undefined); return true; }
      if (code === 'KeyF') { this.dispatch('market-sell', undefined); return true; }
      if (/^Digit[0-9]$/.test(code)) {
        const v = code === 'Digit0' ? 10 : Number(code.slice(5));
        this.marketQty = v;
        this.update(true);
        return true;
      }
      return true;
    }
    if (d.tab === 'equipment') {
      const list = g.equipmentList();
      if (code === 'ArrowUp' || code === 'KeyW') { this.equipSelected = (this.equipSelected + list.length - 1) % list.length; this.update(true); return true; }
      if (code === 'ArrowDown' || code === 'KeyS') { this.equipSelected = (this.equipSelected + 1) % list.length; this.update(true); return true; }
      if (code === 'Enter') {
        const item = list[Math.min(this.equipSelected, list.length - 1)];
        if (item) this.buyEquipment(item.id);
        return true;
      }
      return true;
    }
    if (d.tab === 'jobs') {
      const offers = g.getStationJobs();
      if (offers.length) {
        if (code === 'ArrowUp' || code === 'KeyW') {
          this.jobsSelected = (this.jobsSelected + offers.length - 1) % offers.length;
          this.update(true);
          return true;
        }
        if (code === 'ArrowDown' || code === 'KeyS') {
          this.jobsSelected = (this.jobsSelected + 1) % offers.length;
          this.update(true);
          return true;
        }
        if (code === 'Enter') {
          const job = offers[Math.min(this.jobsSelected, offers.length - 1)];
          if (job) this.dispatch('job-accept', job.id);
          return true;
        }
      }
      if (code === 'KeyX' || code === 'Backspace') {
        this.dispatch('job-abandon', undefined);
        return true;
      }
      return true;
    }
    if (d.tab === 'equipmentLaser') {
      if (/^Digit[0-3]$/.test(code)) {
        g.confirmLaserDirection(Number(code.slice(5)));
        this.update(true);
        return true;
      }
      return true;
    }
    return false;
  }

  private handleSystemPlanetsKey(e: KeyboardEvent): boolean {
    const g = this.game;
    const code = e.code;
    if (code === 'Escape' || code === 'Enter' || code === 'Space' || code === 'KeyN' || code === 'Backspace') {
      g.closeSystemPlanets();
      this.audio.playSfx('beep');
      this.update(true);
      return true;
    }
    if (code === 'KeyT') {
      g.setTargetFromChart();
      g.closeSystemPlanets();
      this.audio.playSfx('ok');
      this.update(true);
      return true;
    }
    return true;
  }

  private handleJumpPlanetKey(e: KeyboardEvent): boolean {
    const g = this.game;
    const code = e.code;
    const options = g.getJumpPlanetOptions();
    if (code === 'Escape' || code === 'KeyN' || code === 'Backspace') {
      g.cancelJumpPlanetSelect();
      this.audio.playSfx('beep');
      this.update(true);
      return true;
    }
    if (options.length === 0) {
      g.cancelJumpPlanetSelect();
      this.update(true);
      return true;
    }
    let idx = options.findIndex((o) => o.index === g.jumpSelectIndex);
    if (idx < 0) idx = 0;
    if (code === 'ArrowUp' || code === 'KeyW') {
      g.jumpSelectIndex = options[(idx - 1 + options.length) % options.length].index;
      this.audio.playSfx('beep');
      this.update(true);
      return true;
    }
    if (code === 'ArrowDown' || code === 'KeyS') {
      g.jumpSelectIndex = options[(idx + 1) % options.length].index;
      this.audio.playSfx('beep');
      this.update(true);
      return true;
    }
    if (code === 'Enter' || code === 'Space') {
      g.startJump(g.jumpSelectIndex);
      this.audio.playSfx('ok');
      this.update(true);
      return true;
    }
    const digit = /^Digit([1-9])$/.exec(code);
    if (digit) {
      const pick = options.find((o) => o.index === Number(digit[1]) - 1);
      if (pick) {
        g.jumpSelectIndex = pick.index;
        g.startJump(pick.index);
        this.audio.playSfx('ok');
        this.update(true);
      }
      return true;
    }
    return true;
  }

  private handleChartKey(e: KeyboardEvent): boolean {
    const g = this.game;
    const c = g.chart;
    const code = e.code;
    if (code === 'Escape') { g.overlay = null; this.update(true); return true; }
    const step = e.shiftKey ? 5 : 1;
    let moved = false;
    if (code === 'ArrowLeft' || code === 'KeyA') { c.cursorX = Math.max(0, c.cursorX - step); moved = true; }
    if (code === 'ArrowRight' || code === 'KeyD' && false) { /* D занята выбором */ }
    if (code === 'ArrowRight') { c.cursorX = Math.min(255, c.cursorX + step); moved = true; }
    if (code === 'ArrowUp' || code === 'KeyW') { c.cursorY = Math.min(255, c.cursorY + step); moved = true; }
    if (code === 'ArrowDown' || code === 'KeyS') { c.cursorY = Math.max(0, c.cursorY - step); moved = true; }
    if (moved) {
      g.selectNearestToCursor();
      this.update(true);
      return true;
    }
    if (code === 'KeyD') { g.selectNearestToCursor(); this.update(true); return true; }
    if (code === 'KeyT' || code === 'Space') { g.setTargetFromChart(); this.update(true); return true; }
    if (code === 'KeyP') { c.showInfo = !c.showInfo; this.update(true); return true; }
    if (code === 'KeyH') {
      if (g.mode === 'flight') {
        g.openJumpPlanetSelect();
        this.update(true);
      }
      return true;
    }
    if (code === 'KeyR') {
      const input = this.root.querySelector<HTMLInputElement>('#chart-search-input');
      input?.focus();
      return true;
    }
    return true;
  }

  // --------------------------------------------------------------- отрисовка карты
  private drawChart(canvas: HTMLCanvasElement, local: boolean): void {
    const g = this.game;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    const c = g.chart;
    const systems = g.getGalaxySystems();
    const cur = g.commander.systemSeed;
    const curX = cur[3];
    const curY = cur[1];

    // фон
    const bg = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.75);
    bg.addColorStop(0, '#0d1430');
    bg.addColorStop(0.6, '#070b1c');
    bg.addColorStop(1, '#03040c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // параметры отображения
    let scale: number;
    let ox: number;
    let oy: number;
    const margin = 26;
    if (local) {
      scale = 5.2;
      ox = W / 2 - curX * scale;
      oy = H / 2 + curY * scale;
    } else {
      scale = (Math.min(W, H) - margin * 2) / 256;
      ox = margin;
      oy = H - margin;
    }
    const toX = (x: number) => ox + x * scale;
    const toY = (y: number) => oy - y * scale;

    // Зона таргонов: область правее ломаной границы, проходящей по системам
    const border: BorderLine = g.getWarBorder();
    const zonePoly: Array<[number, number]> = [];
    for (let y = 0; y <= 256; y += 4) zonePoly.push([border.borderXAt(Math.min(255, y)), y]);
    zonePoly.push([420, 256], [420, 0]);
    ctx.beginPath();
    zonePoly.forEach(([gx, gy], i) => {
      const px = toX(gx);
      const py = toY(gy);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = local ? 'rgba(190, 40, 40, 0.10)' : 'rgba(190, 40, 40, 0.13)';
    ctx.fill();
    // Пунктирная ломаная граница
    ctx.strokeStyle = 'rgba(255, 90, 80, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    for (let y = 0; y <= 256; y += 4) {
      const px = toX(border.borderXAt(Math.min(255, y)));
      const py = toY(y);
      if (y === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (!local) {
      ctx.fillStyle = 'rgba(255, 100, 90, 0.75)';
      ctx.font = '700 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ЗОНА ТАРГОНОВ', toX(212), toY(247));
    }
    // рамка и сетка
    ctx.strokeStyle = 'rgba(80, 120, 200, 0.25)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const px = W * i / 4;
      const py = H * i / 4;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke();
    }

    // топливный круг вокруг текущей системы
    const fuel = g.commander.fuel;
    const rx = (fuel / 4) * scale;
    const ry = (fuel / 2) * scale;
    ctx.strokeStyle = 'rgba(110, 231, 168, 0.65)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(toX(curX), toY(curY), Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // системы
    for (const s of systems) {
      const sx = toX(s.x);
      const sy = toY(s.y);
      if (sx < -10 || sx > W + 10 || sy < -10 || sy > H + 10) continue;
      const isCur = s.x === curX && s.y === curY;
      const isTarget = g.targetSeed && s.x === g.targetSeed[3] && s.y === g.targetSeed[1];
      const isSelected = c.selectedSeed && s.x === c.selectedSeed[3] && s.y === c.selectedSeed[1];
      const inThargoid = g.systemOwner(s.x, s.y) === 'thargoids';
      let color = inThargoid ? 'rgba(255, 105, 90, 0.9)' : 'rgba(170, 200, 255, 0.75)';
      let r = Math.max(1.3, scale * 0.55);
      if (isCur) { color = inThargoid ? '#ff8a7a' : '#6ee7a8'; r = Math.max(3, scale * 1.2); }
      else if (isTarget) { color = inThargoid ? '#ffb0a0' : '#ffd166'; r = Math.max(2.6, scale * 1.0); }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      // пограничные системы — тонкое оранжевое кольцо (за них идут битвы)
      if (isBorderSystem(s.x, s.y, border)) {
        ctx.strokeStyle = 'rgba(255, 180, 90, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 1.8, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (isCur) {
        ctx.strokeStyle = 'rgba(110, 231, 168, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (isTarget) {
        ctx.strokeStyle = 'rgba(255, 209, 102, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (local && scale * 1 > 1) {
        const dist = Math.hypot(s.x - curX, s.y - curY);
        if (dist < 40) {
          ctx.fillStyle = isSelected ? '#ffffff' : 'rgba(190, 215, 255, 0.75)';
          ctx.font = '600 11px "Segoe UI", sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(prettySystemName(s.name), sx + 7, sy + 4);
        }
      }
    }

    // Активная битва за систему
    if (g.war.battle) {
      const bx = toX(g.war.battle.x);
      const by = toY(g.war.battle.y);
      if (bx > -20 && bx < W + 20 && by > -20 && by < H + 20) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(6, scale * 2.2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(bx - 8, by); ctx.lineTo(bx + 8, by);
        ctx.moveTo(bx, by - 8); ctx.lineTo(bx, by + 8);
        ctx.stroke();
        if (!local) {
          ctx.fillStyle = '#ffd166';
          ctx.font = '700 11px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('БОЙ', bx, by - Math.max(9, scale * 2.2) - 4);
        }
      }
    }

    // цель — линия от текущей системы
    if (g.targetSeed) {
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(toX(curX), toY(curY));
      ctx.lineTo(toX(g.targetSeed[3]), toY(g.targetSeed[1]));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // курсор
    const cx = toX(c.cursorX);
    const cy = toY(c.cursorY);
    ctx.strokeStyle = 'rgba(255, 230, 120, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy); ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10); ctx.lineTo(cx, cy + 10);
    ctx.stroke();
    if (c.selectedName) {
      ctx.fillStyle = 'rgba(255, 240, 190, 0.95)';
      ctx.font = '600 13px "Segoe UI", sans-serif';
      ctx.textAlign = cx > W * 0.75 ? 'right' : 'left';
      const tx = cx + (cx > W * 0.75 ? -14 : 14);
      ctx.fillText(prettySystemName(c.selectedName), tx, cy - 10);
      if (c.selectedFuel) {
        ctx.font = '500 11px "Segoe UI", sans-serif';
        ctx.fillStyle = 'rgba(180, 215, 255, 0.8)';
        ctx.fillText(`${(c.selectedFuel / 10).toFixed(1)} св. лет`, tx, cy + 6);
      }
    }
  }

  /** Ближайшая к точке (px, py) система на канве карты (в пределах радиуса попадания). */
  private chartSystemAt(px: number, py: number, W: number, H: number, local: boolean): { seed: number[]; name: string; d: number } | null {
    const g = this.game;
    const cur = g.commander.systemSeed;
    const curX = cur[3];
    const curY = cur[1];
    const margin = 26;
    const scale = local ? 5.2 : (Math.min(W, H) - margin * 2) / 256;
    const ox = local ? W / 2 - curX * scale : margin;
    const oy = local ? H / 2 + curY * scale : H - margin;
    const threshold = local ? 14 : 10;
    let best: { seed: number[]; name: string; d: number } | null = null;
    for (const s of g.getGalaxySystems()) {
      const sx = ox + s.x * scale;
      const sy = oy - s.y * scale;
      if (sx < -threshold || sx > W + threshold || sy < -threshold || sy > H + threshold) continue;
      const d = Math.hypot(sx - px, sy - py);
      if (d <= threshold && (!best || d < best.d)) {
        best = { seed: [...s.seed], name: prettySystemName(s.name), d };
      }
    }
    return best;
  }

  /** Клик по канвасу карты: по системе — окно её планет, по пустому месту — навести курсор. */
  handleChartPointer(e: PointerEvent | MouseEvent): void {
    const g = this.game;
    const canvas = this.root.querySelector<HTMLCanvasElement>('#chart-canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const W = canvas.width;
    const H = canvas.height;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const py = ((e.clientY - rect.top) / rect.height) * H;
    const local = g.overlay === 'localChart';
    // Клик по планетной системе открывает окно со списком её планет (и на карте I, и на карте O).
    const hit = this.chartSystemAt(px, py, W, H, local);
    if (hit) {
      g.selectSystemOnChart(hit.seed);
      if (g.openSystemPlanets(hit.seed)) {
        this.audio.playSfx('beep');
        this.update(true);
        return;
      }
    }
    const cur = g.commander.systemSeed;
    const curX = cur[3];
    const curY = cur[1];
    let mapX: number;
    let mapY: number;
    if (local) {
      const scale = 5.2;
      mapX = curX + (px - W / 2) / scale;
      mapY = curY - (py - H / 2) / scale;
    } else {
      const margin = 26;
      const scale = (Math.min(W, H) - margin * 2) / 256;
      mapX = (px - margin) / scale;
      mapY = (H - margin - py) / scale;
    }
    g.chart.cursorX = Math.max(0, Math.min(255, Math.round(mapX)));
    g.chart.cursorY = Math.max(0, Math.min(255, Math.round(mapY)));
    g.selectNearestToCursor();
    this.update(true);
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

void EQUIPMENT;
void equipmentName;
void RANKS;
void isTonnage;
