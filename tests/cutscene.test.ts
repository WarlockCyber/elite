import { describe, expect, it } from 'vitest';
import {
  Game,
  CUTSCENE_APPROACH_FRAMES,
  CUTSCENE_DEPART_FRAMES,
  CUTSCENE_LOAD_FRAMES,
  MILITARY_TRANSPORT_MODEL_ID,
  type InputFrame,
} from '../src/core/game';
import { getModel, modelRadius } from '../src/core/models';
import { factionOfModel } from '../src/core/factions';
import { WAR_BATTLE_DURATION_FRAMES } from '../src/core/war';

const idle = (over: Partial<InputFrame> = {}): InputFrame => ({
  yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false, ...over,
});

function stepUntil(g: Game, cond: () => boolean, max = 600): boolean {
  for (let i = 0; i < max; i++) {
    g.step(idle());
    if (cond()) return true;
  }
  return cond();
}

function firstLaunchWithOffer(): Game {
  const g = new Game();
  g.newGame();
  g.launchFromStation(); // обычный (не тихий) вылет — срабатывает тестовый триггер битвы
  for (let i = 0; i < 47; i++) g.step(idle());
  return g;
}

describe('военный транспорт (модель 24)', () => {
  it('модель сгенерирована: id 24, имя, фракция Империи, размер 6× Cobra', () => {
    const m = getModel(MILITARY_TRANSPORT_MODEL_ID);
    expect(MILITARY_TRANSPORT_MODEL_ID).toBe(24);
    expect(m.id).toBe(24);
    expect(m.name).toBe('MilitaryTransport');
    expect(m.title).toContain('Военный транспорт');
    expect(factionOfModel(24)).toBe('empire');
    expect(m.faces.length).toBeGreaterThan(12);
    expect(modelRadius(m)).toBeCloseTo(modelRadius(getModel(9)) * 6, 5);
  });
});

describe('предложение участия в битве после первого вылета', () => {
  it('после первого вылета со станции появляется окно битвы с названием планеты', () => {
    const g = new Game();
    g.newGame();
    expect(g.battleOffer).toBeNull();
    g.launchFromStation();
    for (let i = 0; i < 47; i++) g.step(idle());
    expect(g.mode).toBe('flight');
    expect(g.war.battle).toBeTruthy();
    expect(g.battleOffer).toBeTruthy();
    const offer = g.battleOffer!;
    expect(offer.key).toBe(g.war.battle!.key);
    expect(offer.title).toContain('БИТВА ЗА ПЛАНЕТУ');
    expect(offer.title).toContain(offer.name.toUpperCase());
    expect(offer.text).toContain(offer.name);
    expect(g.activeBattleHere()).toBe(false);
  });

  it('пока окно открыто, полёт и война заморожены', () => {
    const g = firstLaunchWithOffer();
    const frames = g.war.battle!.framesLeft;
    const z0 = g.player.pos.z;
    for (let i = 0; i < 10; i++) g.step(idle({ accelerate: 1 }));
    expect(g.war.battle!.framesLeft).toBe(frames);
    expect(g.player.pos.z).toBe(z0);
    expect(g.battleOffer).toBeTruthy();
  });

  it('отказ: битва идёт без игрока, без кат-сцены и переноса', () => {
    const g = firstLaunchWithOffer();
    const origin = g.currentName;
    const frames = g.war.battle!.framesLeft;
    g.declineBattleOffer();
    expect(g.battleOffer).toBeNull();
    expect(g.battleTrip).toBeNull();
    expect(g.cutscene).toBeNull();
    g.step(idle());
    expect(g.war.battle!.framesLeft).toBe(frames - 1);
    expect(g.currentName).toBe(origin);
    // битва завершается без участия игрока
    g.war.battle!.framesLeft = 1;
    g.step(idle());
    expect(g.war.battle).toBeNull();
    expect(g.cutscene).toBeNull();
    expect(g.currentName).toBe(origin);
  });

  it('согласие: кат-сцена с транспортом, перенос в систему битвы и боевой режим', () => {
    const g = firstLaunchWithOffer();
    const originSeed = [...g.commander.systemSeed];
    const battleKey = g.war.battle!.key;
    g.acceptBattleOffer();
    expect(g.battleOffer).toBeNull();
    expect(g.battleTrip?.battleKey).toBe(battleKey);
    expect(g.cutscene?.purpose).toBe('battleOut');
    expect(g.cutscene?.stage).toBe('pickup');
    expect(g.player.controlsLocked).toBe(true);
    const transport = g.getRenderObjects().find((o) => o.modelId === MILITARY_TRANSPORT_MODEL_ID);
    expect(transport?.faction).toBe('empire');
    expect(transport?.model.name).toBe('MilitaryTransport');
    // камера кат-сцены не совпадает с видом из кабины
    expect(g.getCameraEye()).not.toEqual(g.player.pos);

    // за время подлёта система ещё исходная
    for (let i = 0; i < CUTSCENE_APPROACH_FRAMES; i++) g.step(idle());
    expect(g.commander.systemSeed).toEqual(originSeed);

    const reachedDelivery = stepUntil(g, () => g.cutscene?.stage === 'delivery', CUTSCENE_LOAD_FRAMES + CUTSCENE_DEPART_FRAMES + 40);
    expect(reachedDelivery).toBe(true);
    expect(g.commander.systemSeed).not.toEqual(originSeed);
    expect(g.war.battle?.key).toBe(battleKey);
    expect(g.activeBattleHere()).toBe(true);
    expect(g.cutscene?.purpose).toBe('battleOut');
    expect(g.objects.some((o) => o && o.faction === 'thargoids')).toBe(true);

    const finished = stepUntil(g, () => g.cutscene === null, 260);
    expect(finished).toBe(true);
    expect(g.mode).toBe('flight');
    expect(g.player.controlsLocked).toBe(false);
    expect(g.player.tunnelPhase).toBe(0);
    expect(g.activeBattleHere()).toBe(true);
    expect(g.war.battle!.framesLeft).toBe(WAR_BATTLE_DURATION_FRAMES);
    if (!g.isCurrentThargoidZone()) {
      // высадка в стороне от станции — игрок не в охранной зоне
      expect(g.isStationProtected()).toBe(false);
    }
  });

  it('после боя транспорт возвращает игрока в исходную систему и на прежнее место', () => {
    const g = firstLaunchWithOffer();
    const originSeed = [...g.commander.systemSeed];
    const originName = g.currentName;
    const originPos = { ...g.player.pos };
    const originBasis = {
      r: { ...g.player.basis.r }, d: { ...g.player.basis.d }, f: { ...g.player.basis.f },
    };
    g.acceptBattleOffer();
    expect(stepUntil(g, () => g.cutscene?.stage === 'delivery', 220)).toBe(true);
    expect(stepUntil(g, () => g.cutscene === null, 260)).toBe(true);
    expect(g.currentName).not.toBe(originName);

    // завершаем битву: уничтожаем все корабли таргонов и проходим фазы
    // (база → сбор истребителей → уход флота → возврат игрока)
    for (const o of g.objects) {
      if (o && o.active && o.kind === 'ship' && o.faction === 'thargoids') {
        g.destroyObject(o.slot, 'laser', false, 'human');
      }
    }
    expect(stepUntil(g, () => g.war.battle === null, 4000)).toBe(true);
    expect(g.cutscene?.purpose).toBe('battleBack');
    expect(g.cutscene?.stage).toBe('pickup');

    expect(stepUntil(g, () => g.cutscene?.stage === 'delivery', 220)).toBe(true);
    expect(g.commander.systemSeed).toEqual(originSeed);
    expect(g.currentName).toBe(originName);

    expect(stepUntil(g, () => g.cutscene === null, 260)).toBe(true);
    expect(g.mode).toBe('flight');
    expect(g.player.controlsLocked).toBe(false);
    expect(g.battleTrip).toBeNull();
    expect(g.currentName).toBe(originName);
    expect(g.player.pos.x).toBeCloseTo(originPos.x, 5);
    expect(g.player.pos.y).toBeCloseTo(originPos.y, 5);
    expect(g.player.pos.z).toBeCloseTo(originPos.z, 5);
    expect(g.player.basis.f.x).toBeCloseTo(originBasis.f.x, 5);
    expect(g.player.basis.f.z).toBeCloseTo(originBasis.f.z, 5);
    expect(g.objects[0]?.kind).toBe('station');
  });

  it('игрока увозят только после сбора истребителей и ухода флота в гипер', () => {
    const g = firstLaunchWithOffer();
    const originName = g.currentName;
    g.acceptBattleOffer();
    expect(stepUntil(g, () => g.cutscene?.stage === 'delivery', 220)).toBe(true);
    expect(stepUntil(g, () => g.cutscene === null, 260)).toBe(true);
    expect(g.currentName).not.toBe(originName);
    // уничтожаем всех таргонов — запускается победный сценарий
    for (const o of g.objects) {
      if (o && o.active && o.kind === 'ship' && o.faction === 'thargoids') {
        g.destroyObject(o.slot, 'laser', false, 'human');
      }
    }
    let sawCollect = false;
    let sawDepart = false;
    let takenEarly = false;
    for (let i = 0; i < 5000 && g.war.battle; i++) {
      g.step(idle());
      const phase = g.battleFlow?.phase;
      if (phase === 'collect') sawCollect = true;
      if (phase === 'depart') sawDepart = true;
      if ((phase === 'collect' || phase === 'depart') && g.cutscene) takenEarly = true;
    }
    expect(sawCollect).toBe(true);
    expect(sawDepart).toBe(true);
    expect(takenEarly).toBe(false);
    expect(g.war.battle).toBeNull();
    expect(g.cutscene?.purpose).toBe('battleBack');
    // только теперь транспорт увозит игрока обратно
    expect(stepUntil(g, () => g.cutscene?.stage === 'delivery', 220)).toBe(true);
    expect(stepUntil(g, () => g.cutscene === null, 260)).toBe(true);
    expect(g.currentName).toBe(originName);
  });

  it('переброска сохраняется в сохранении и восстанавливается', () => {
    const g = firstLaunchWithOffer();
    g.acceptBattleOffer();
    expect(stepUntil(g, () => g.cutscene?.stage === 'delivery', 220)).toBe(true);
    expect(stepUntil(g, () => g.cutscene === null, 260)).toBe(true);
    const save = JSON.parse(JSON.stringify(g.toSave()));
    const g2 = new Game();
    g2.loadSave(save);
    expect(g2.battleTrip?.battleKey).toBe(g.battleTrip?.battleKey);
    expect(g2.battleTrip?.originName).toBe(g.battleTrip?.originName);
  });
});
