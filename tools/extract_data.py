#!/usr/bin/env python3
"""Извлекает данные Elite 3 (кладовская версия) из клона DisasmElite в src/data.

Источник: reference/DisasmElite (github.com/DeadlyKom/DisasmElite).
Скрипт идемпотентен: запускается повторно после обновления справочника.
"""
from __future__ import annotations

import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
REF = ROOT / "reference" / "DisasmElite"
OUT = ROOT / "src" / "data"
OUT.mkdir(parents=True, exist_ok=True)


def load_json(rel: str):
    return json.loads((REF / rel).read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# Модели: заголовки FModel из TypedModelInitializers.json + геометрия
# ---------------------------------------------------------------------------
def build_models():
    typed = load_json("Tools/Disasm/Reports/TypedModelInitializers.json")
    geo = load_json("Tools/Disasm/Reports/ModelGeometry.json")
    geo_by_name = {m["name"]: m for m in geo["models"]}

    # Каталог ModelIndex (порядок моделей 0..22) из SystemBoundaryAndObjects.asm
    catalog_src = (REF / "Source/Game/Data/SystemBoundaryAndObjects.asm").read_text(encoding="utf-8")
    catalog_block = catalog_src.split("module ModelIndex", 1)[1]
    entries = re.findall(
        r"FModelIndex\s*\{\s*#([0-9A-Fa-f]{2}),\s*Blueprint\.(\w+),\s*#([0-9A-Fa-f]{2})\s*\}",
        catalog_block,
    )
    catalog = {name: {"flags": int(flags, 16), "class": int(cls, 16)} for flags, name, cls in entries}

    ru_names = {
        "Coriolis": "Станция «Кориолис»",
        "Missile": "Ракета",
        "EscapePod": "Спасательная капсула",
        "Alloys": "Сплав",
        "Cargo": "Грузовой контейнер",
        "Minerals": "Минеральный обломок",
        "Asteroid": "Астероид",
        "AsteroidArmed": "Вооружённый астероид",
        "Viper": "Полицейский Viper",
        "CobraTrader": "Торговая Cobra Mk III",
        "PythonTrader": "Торговый Python",
        "PythonPirate": "Пиратский Python",
        "CobraPirate": "Пиратская Cobra Mk III",
        "Asp": "Asp Mk II",
        "FerDeLance": "Fer-de-Lance",
        "Thargoid": "Thargoid",
        "Sidewinder": "Sidewinder",
        "Adder": "Adder",
        "Tharglet": "Tharglet",
        "Thargoid6": "Thargoid (шестигранный)",
        "Fighter1": "Истребитель 1",
        "Fighter2": "Истребитель 2",
        "Krait": "Krait",
    }
    ru_desc = {
        "Coriolis": "Орбитальная станция типа «Кориолис». Стыковка через вращающийся входной колодец.",
        "Missile": "Управляемая ракета с боеголовкой. Наводится на выбранную цель.",
        "EscapePod": "Спасательная капсула. Автоматически доставляет пилота на станцию.",
        "Alloys": "Обломки сплавов. Подбираются грузовым ковшом.",
        "Cargo": "Грузовой контейнер с товарами. Подбирается грузовым ковшом.",
        "Minerals": "Минеральный обломок. Подбирается грузовым ковшом.",
        "Asteroid": "Каменный астероид. Разрушается лазером, оставляя минералы.",
        "AsteroidArmed": "Астероид с пусковыми шахтами. Опасная цель.",
        "Viper": "Полицейский корабль Галактической Федерации.",
        "CobraTrader": "Торговая Cobra Mk III — самый распространённый корабль галактики.",
        "PythonTrader": "Тяжёлый торговый корабль Python.",
        "PythonPirate": "Пиратский Python. Опасен, вооружён ракетами.",
        "CobraPirate": "Пиратская Cobra Mk III. Быстра и агрессивна.",
        "Asp": "Asp Mk II — быстрый и хорошо вооружённый истребитель.",
        "FerDeLance": "Fer-de-Lance — тяжёлый боевой корабль с мощными щитами.",
        "Thargoid": "Корабль Thargoid. Неизвестная форма жизни, враждебная всем.",
        "Sidewinder": "Sidewinder — лёгкий истребитель, частый пират.",
        "Adder": "Adder — небольшой многоцелевой корабль.",
        "Tharglet": "Малый корабль Tharglet.",
        "Thargoid6": "Шестигранный Thargoid.",
        "Fighter1": "Дополнительный истребитель с рисунком молнии.",
        "Fighter2": "Дополнительный истребитель.",
        "Krait": "Krait — лёгкий пиратский перехватчик.",
    }

    field_names = [
        "cargo", "collision", "laserChance", "vertexCount", "edgeCount",
        "normalCount", "maxSpeed", "maxEnergy", "bounty", "launchMask",
        "dotDistance", "verticesOffset", "edgesOffset", "normalsOffset",
        "flags", "normalScale", "laserVertex", "rating",
    ]
    models = []
    for inst in typed["instances"]:
        name = inst["symbol"].split(".")[-1]
        init = inst["initializer"]
        header = {}
        for fn, val in zip(field_names, init):
            header[fn] = int(val.lstrip("#"), 16)
        g = geo_by_name[name]
        verts = []
        for v in g["vertices"]:
            x, y, z = v["coordinates"]
            sx, sy, sz = v["signs"]
            verts.append({
                "x": -x if sx else x,
                "y": -y if sy else y,
                "z": -z if sz else z,
                "flags": v["flags"],
                "faces": v["faces"],
            })
        normals = []
        for n in g["normals"]:
            x, y, z = n["coordinates"]
            sx, sy, sz = n["signs"]
            normals.append({
                "x": -x if sx else x,
                "y": -y if sy else y,
                "z": -z if sz else z,
                "flags": n["flags"],
            })
        edges = [{
            "a": e["vertex1"], "b": e["vertex2"],
            "threshold": e["threshold"], "faces": e["faces"],
        } for e in g["edges"]]
        cat = catalog.get(name, {"flags": 0, "class": 0})
        models.append({
            "id": g["index"],
            "name": name,
            "title": ru_names.get(name, name),
            "description": ru_desc.get(name, ""),
            "class": cat["class"],
            "catalogFlags": cat["flags"],
            **header,
            "vertices": verts,
            "edges": edges,
            "normals": normals,
        })
    models.sort(key=lambda m: m["id"])
    (OUT / "models.json").write_text(json.dumps(models, ensure_ascii=False, indent=1), encoding="utf-8")
    return models


# ---------------------------------------------------------------------------
# Галактика: слоги имён
# ---------------------------------------------------------------------------
def build_galaxy():
    src = (REF / "Source/Game/Input/ScanKeyboardMatrix.asm").read_text(encoding="utf-8")
    block = src.split("\nNameSyllables", 1)[1].split("CaptionFormat", 1)[0]
    block = "\n".join(line.split(";", 1)[0] for line in block.splitlines())
    raw = re.findall(r"#([0-9A-Fa-f]{2})", block)
    data = bytes(int(x, 16) for x in raw)
    pairs = [data[i:i + 2].decode("ascii") for i in range(0, len(data), 2)]
    assert len(pairs) == 32, pairs
    (OUT / "galaxy.json").write_text(json.dumps({
        "syllables": pairs,
        "galaxySeed": [0x52, 0xD2, 0x42, 0x10, 0x9A, 0xBD],
        "defaultGalaxy": 3,
        "defaultSystemSeed": [0x7A, 0x3A, 0x22, 0x3B, 0x6A, 0x47],
    }, ensure_ascii=False, indent=1), encoding="utf-8")


# ---------------------------------------------------------------------------
# Торговля: товары, рынок, оборудование
# ---------------------------------------------------------------------------
def build_trade():
    src = (REF / "Source/Game/Extensions/AttributeVectorAndEnergyBomb.asm").read_text(encoding="utf-8")
    clean = "\n".join(line.split(";", 1)[0] for line in src.splitlines())
    block = clean.split("\nMarketParams", 1)[1].split("EquipmentPrices", 1)[0]
    entries = re.findall(r"FMarketEntry\s*\{\s*(#\w+),\s*(#\w+),\s*(#\w+),\s*(#\w+)\s*\}", block)
    market_params = [[int(h.lstrip("#"), 16) for h in e] for e in entries]
    assert len(market_params) == 17, len(market_params)

    eq_block = clean.split("\nEquipmentPrices", 1)[1].split("UseEnergyBomb", 1)[0]
    eq_entries = re.findall(r"FEquipmentPrice\s*\{\s*(#\w+),\s*(#\w+)\s*\}", eq_block)
    equipment_prices = [[int(hi.lstrip("#"), 16), int(lo.lstrip("#"), 16)] for hi, lo in eq_entries]
    assert len(equipment_prices) == 14, equipment_prices

    goods = [
        {"id": "food", "en": "FOOD", "ru": "Продовольствие", "unit": "т"},
        {"id": "textiles", "en": "TEXTILES", "ru": "Текстиль", "unit": "т"},
        {"id": "radioactives", "en": "RADIOACTIVES", "ru": "Радиоактивные материалы", "unit": "т"},
        {"id": "slaves", "en": "SLAVES", "ru": "Рабы", "unit": "т"},
        {"id": "liquor", "en": "LIQUOR/WINES", "ru": "Алкоголь и вина", "unit": "т"},
        {"id": "luxuries", "en": "LUXURIES", "ru": "Предметы роскоши", "unit": "т"},
        {"id": "narcotics", "en": "NARCOTICS", "ru": "Наркотики", "unit": "т"},
        {"id": "computers", "en": "COMPUTERS", "ru": "Компьютеры", "unit": "т"},
        {"id": "machinery", "en": "MACHINERY", "ru": "Промышленное оборудование", "unit": "т"},
        {"id": "alloys", "en": "ALLOYS", "ru": "Сплавы", "unit": "т"},
        {"id": "firearms", "en": "FIREARMS", "ru": "Огнестрельное оружие", "unit": "т"},
        {"id": "furs", "en": "FURS", "ru": "Меха", "unit": "т"},
        {"id": "minerals", "en": "MINERALS", "ru": "Минералы", "unit": "т"},
        {"id": "gold", "en": "GOLD", "ru": "Золото", "unit": "кг"},
        {"id": "platinum", "en": "PLATINUM", "ru": "Платина", "unit": "кг"},
        {"id": "gemstones", "en": "GEM-STONES", "ru": "Драгоценные камни", "unit": "г"},
        {"id": "alienItems", "en": "ALIEN ITEMS", "ru": "Инопланетные предметы", "unit": "т"},
    ]
    for g, p in zip(goods, market_params):
        g["price"] = p[0]
        g["economy"] = p[1]
        g["stock"] = p[2]
        g["randomMask"] = p[3]

    equipment = [
        {"id": 1, "key": "fuel", "name": "Топливо (полный бак)"},
        {"id": 2, "key": "missile", "name": "Ракета"},
        {"id": 3, "key": "largeCargo", "name": "Большой грузовой отсек"},
        {"id": 4, "key": "ecm", "name": "Система E.C.M."},
        {"id": 5, "key": "extraPulse", "name": "Дополнительные импульсные лазеры"},
        {"id": 6, "key": "extraBeam", "name": "Дополнительные лучевые лазеры"},
        {"id": 7, "key": "fuelScoops", "name": "Топливный ковш"},
        {"id": 8, "key": "escapePod", "name": "Спасательная капсула"},
        {"id": 9, "key": "energyBomb", "name": "Энергетическая бомба"},
        {"id": 10, "key": "energyUnit", "name": "Энергетический блок"},
        {"id": 11, "key": "dockComputer", "name": "Стыковочный компьютер"},
        {"id": 12, "key": "galacticDrive", "name": "Галактический гиперпривод"},
        {"id": 13, "key": "militaryLaser", "name": "Военный лазер"},
        {"id": 14, "key": "miningLaser", "name": "Добывающий лазер"},
        {"id": 15, "key": "special", "name": "Супер лазер"},
    ]
    # цены: item 0 (fuel) вычисляется отдельно, items 1..14 -> equipment_prices[0..13]
    for item in equipment:
        if item["id"] == 1:
            item["priceTenths"] = 0  # цена топлива вычисляется от объёма заправки
        elif item["id"] <= 14:
            hi, lo = equipment_prices[item["id"] - 1]
            item["priceTenths"] = hi * 10000 + lo  # в десятых кредита
        else:
            item["priceTenths"] = 330

    (OUT / "trade.json").write_text(json.dumps({
        "goods": goods,
        "equipment": equipment,
        "maxFuel": 70,
        "maxMissiles": 4,
        "baseCargo": 20,
        "largeCargoBonus": 15,
    }, ensure_ascii=False, indent=1), encoding="utf-8")


# ---------------------------------------------------------------------------
# Тексты: декодированные сообщения основной таблицы + слоги описаний
# ---------------------------------------------------------------------------
def decode_primary():
    d = load_json("Tools/Disasm/Reports/MessageBanks.json")
    primary = [bytes.fromhex(e["bytes"]) for e in d["primary"]]
    raw = (REF / "Source/Game/Input/ScanKeyboardMatrix.asm").read_text(encoding="utf-8")
    block = raw.split("\nNameSyllables", 1)[1].split("CaptionFormat", 1)[0]
    block = "\n".join(line.split(";", 1)[0] for line in block.splitlines())
    hexes = re.findall(r"#([0-9A-Fa-f]{2})", block)
    pairs_raw = bytes(int(x, 16) for x in hexes)
    pairs = [pairs_raw[i:i + 2].decode("ascii") for i in range(0, len(pairs_raw), 2)]

    def dec(idx, depth=0):
        if depth > 12 or idx < 0 or idx >= len(primary):
            return ""
        out = []
        for b in primary[idx]:
            if b < 0x0E:
                out.append({9: "\n", 0x0C: "\n"}.get(b, ""))
            elif b < 0x20:
                out.append(dec(b + 0x72, depth + 1))
            elif b < 0x60:
                out.append(chr(b))
            elif b < 0x80:
                out.append(dec(b, depth + 1))
            elif b < 0xA0:
                out.append(pairs[b - 0x80].replace("?", ""))
            else:
                out.append(dec(b - 0xA0, depth + 1))
        return "".join(out)

    return [dec(i) for i in range(len(primary))]


# ---------------------------------------------------------------------------
# Исходный командир (встроенный в State.Commander)
# ---------------------------------------------------------------------------
def build_commander():
    """Шаблон нового командира JAMESON из NewCommander (ResetCommander)."""
    new_cmd = {
        "name": "JAMESON",
        "legalStatus": 0,
        "rating": 0,
        "rankState": 0,
        "jumpCount": 0,
        "jumpFlags": 0,
        "galaxy": 0,
        "cashHigh": 0,
        "cashLow": 0x03E8,
        "marketRandom": 0,
        "cargo": [0] * 17,
        "freeCargo": 0x14,
        "lasers": [1, 0, 0, 0],
        "fuel": 0x46,
        "missiles": 3,
        "equipment": {
            "largeCargo": 0, "ecm": 0, "fuelScoops": 0,
            "escapePod": 0, "energyBomb": 0, "energyUnit": 0,
            "dockComputer": 0, "galacticDrive": 0, "shipUpgrade": 0,
        },
        "galaxySeed": [0x4A, 0x5A, 0x48, 0x02, 0x53, 0xB7],
        "systemSeed": [0x38, 0xAD, 0x9C, 0x14, 0x1D, 0x15],
        "technology": 5,
        "government": 3,
        "marketStock": [0x11, 0x12, 0x1A, 0x0E, 0x27, 0x08, 0, 0, 0x0A, 0x19, 0, 0, 0x3D, 0x0E, 0x11, 0x0C, 0],
        "missionFlags": 0,
        "mission3": 0,
        "sunPosition": [[0x27, 0x08, 0x01], [0x2A, 0x4D, 0x8F], [0xF2, 0x88, 0x05]],
    }
    # дисковые сохранённые командиры (как бонус)
    saved = {
        "QS1": {"name": "QS1", "legalStatus": 6, "rating": 0x72A5, "cashHigh": 0x004A, "cashLow": 0x0026,
                "marketRandom": 0x62, "fuel": 0x46, "missiles": 4, "galaxy": 0,
                "galaxySeed": [0x4A, 0x5A, 0x48, 0x02, 0x53, 0xB7],
                "systemSeed": [0x80, 0x57, 0xA0, 0x45, 0x0D, 0x15],
                "technology": 3, "government": 4},
        "DEADLY": {"name": "DEADLY", "legalStatus": 3, "rating": 0x7465, "cashHigh": 0x0049, "cashLow": 0x23AD,
                   "marketRandom": 0xAA, "fuel": 0x46, "missiles": 4, "galaxy": 0,
                   "galaxySeed": [0x4A, 0x5A, 0x48, 0x02, 0x53, 0xB7],
                   "systemSeed": [0x40, 0x48, 0x70, 0x45, 0x2D, 0x61],
                   "technology": 11, "government": 6},
    }
    (OUT / "commander.json").write_text(json.dumps({
        "newCommander": new_cmd,
        "saved": saved,
    }, ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    models = build_models()
    build_galaxy()
    build_trade()
    build_commander()
    msgs = decode_primary()
    (OUT / "messages_en.json").write_text(
        json.dumps(msgs, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    print(f"models: {len(models)}, messages: {len(msgs)}")


if __name__ == "__main__":
    main()
