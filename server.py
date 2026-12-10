#!/usr/bin/env python3
"""
Альянс Алтын. Платформа управления вахтовыми лагерями.

Один файл, только стандартная библиотека Python 3.9+, SQLite.
Работает в локальной сети без интернета:  python3 server.py  → http://<адрес>:8080

Переменные окружения:
  ALTYN_PORT   порт (8080)
  ALTYN_DB     путь к базе (altyn.db рядом с файлом)
  ALTYN_TODAY  «сегодня» системы (по умолчанию 2026-12-10, дата состояния данных)
  ALTYN_RESET  1: пересоздать базу из CSV при старте
"""
import csv
import datetime as dt
import hashlib
import hmac
import io
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse
from xml.etree import ElementTree as ET

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, "data")
STATIC = os.path.join(ROOT, "static")
DB_PATH = os.environ.get("ALTYN_DB", os.path.join(ROOT, "altyn.db"))
TODAY = dt.date.fromisoformat(os.environ.get("ALTYN_TODAY", "2026-12-10"))
PORT = int(os.environ.get("ALTYN_PORT", "8080"))

CAMP_P = "Пионерский лагерь"
CAMP_L = "Лагерь 2700"
GUEST_BUILDING = "П4"
# назначение корпусов, Приложение 1 кейса
BUILDING_NAMES = {"П1": "инженеры и руководители", "П2": "фабрика, энергетика, ремонт", "П3": "транспорт и хозслужба",
                  "П4": "гости и подрядчики", "Л1": "рудник, дневная смена", "Л2": "рудник, ночная смена"}


CAMP_LABELS = {CAMP_L: "Рудничный лагерь"}


def camp_label(c):
    return CAMP_LABELS.get(c, c)


def bname(b):
    return f"{b} ({BUILDING_NAMES[b]})" if b in BUILDING_NAMES else b
COMMIT_LOCK = threading.Lock()   # одна фиксация расселения за раз (плюс BEGIN IMMEDIATE в SQLite)

ROLES = {
    "worker": "Вахтовик",
    "commandant": "Комендант",
    "master": "Мастер",
    "instructor": "Инструктор по спорту",
    "manager": "Руководитель",
}

REQUEST_CATEGORIES = ["Сантехника", "Электрика", "Отопление", "Мебель", "Двери и замки", "Окна", "Прочее"]
PRIORITIES = {  # код: (название, срок в часах)
    "critical": ("Критическая", 4),
    "high": ("Высокая", 24),
    "normal": ("Обычная", 72),
}
REQ_STATUS = {
    "new": "Новая",
    "assigned": "Назначена",
    "in_progress": "В работе",
    "done": "Выполнена",
    "closed": "Закрыта",
    "rejected": "Отклонена",
}

# ───────────────────────────── утилиты ─────────────────────────────

def now_ts():
    """Время системы: дата состояния данных + текущее время суток."""
    t = dt.datetime.now().time().replace(microsecond=0)
    return dt.datetime.combine(TODAY, t)


def iso(d):
    return d.isoformat() if d else None


def parse_ru_date(s):
    s = (s or "").strip()
    if not s:
        return None
    m = re.match(r"^(\d{1,2})\.(\d{1,2})\.(\d{4})$", s)
    if m:
        return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    return dt.date.fromisoformat(s[:10])


def connect():
    con = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA busy_timeout=15000")
    return con


def rows(con, sql, args=()):
    return [dict(r) for r in con.execute(sql, args).fetchall()]


def one(con, sql, args=()):
    r = con.execute(sql, args).fetchone()
    return dict(r) if r else None


def read_csv(name):
    with open(os.path.join(DATA, name), encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f, delimiter=";"))


class ApiError(Exception):
    def __init__(self, status, code, message, details=None):
        super().__init__(message)
        self.status, self.code, self.message, self.details = status, code, message, details


# ───────────────────────────── схема и данные ─────────────────────────────

SCHEMA = """
CREATE TABLE IF NOT EXISTS employees(
  tab TEXT PRIMARY KEY, fio TEXT NOT NULL, sex TEXT NOT NULL, dept TEXT, position TEXT, category TEXT,
  camp TEXT NOT NULL, shift TEXT NOT NULL, grp TEXT, partner TEXT, is_new INTEGER NOT NULL DEFAULT 0,
  source TEXT);
CREATE TABLE IF NOT EXISTS rooms(
  id TEXT PRIMARY KEY, building TEXT NOT NULL, camp TEXT NOT NULL, floor INTEGER NOT NULL, beds INTEGER NOT NULL,
  women INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('work','repair')), status_note TEXT);
CREATE TABLE IF NOT EXISTS beds(
  id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id), building TEXT NOT NULL, camp TEXT NOT NULL,
  a1 TEXT, a2 TEXT);
CREATE TABLE IF NOT EXISTS stays(
  id INTEGER PRIMARY KEY, bed TEXT NOT NULL REFERENCES beds(id), kind TEXT NOT NULL, pid TEXT NOT NULL,
  fio TEXT, start TEXT NOT NULL, end TEXT NOT NULL, source TEXT, CHECK(start < end));
CREATE INDEX IF NOT EXISTS stays_bed ON stays(bed, start, end);
CREATE INDEX IF NOT EXISTS stays_pid ON stays(pid);
CREATE TABLE IF NOT EXISTS guests(
  id TEXT PRIMARY KEY, fio TEXT, sex TEXT, org TEXT, purpose TEXT, start TEXT, end TEXT);
CREATE TABLE IF NOT EXISTS facilities(
  id INTEGER PRIMARY KEY, name TEXT, camp TEXT, capacity INTEGER, instructor TEXT);
CREATE TABLE IF NOT EXISTS schedule(
  id INTEGER PRIMARY KEY, dow INTEGER, start TEXT, end TEXT, facility_id INTEGER REFERENCES facilities(id), type TEXT);
CREATE TABLE IF NOT EXISTS sessions(
  id INTEGER PRIMARY KEY, facility_id INTEGER NOT NULL REFERENCES facilities(id), date TEXT NOT NULL,
  start TEXT NOT NULL, end TEXT NOT NULL, type TEXT, capacity INTEGER NOT NULL, booked INTEGER NOT NULL DEFAULT 0,
  UNIQUE(facility_id, date, start), CHECK(booked >= 0 AND booked <= capacity));
CREATE TABLE IF NOT EXISTS bookings(
  id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES sessions(id), tab TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('booked','cancelled')), attended INTEGER, created TEXT, updated TEXT,
  UNIQUE(session_id, tab));
CREATE TABLE IF NOT EXISTS requests(
  id INTEGER PRIMARY KEY, room TEXT REFERENCES rooms(id), category TEXT, priority TEXT, title TEXT, descr TEXT,
  author_tab TEXT, author_name TEXT, author_role TEXT, assignee_tab TEXT, assignee_name TEXT,
  status TEXT NOT NULL, created TEXT, updated TEXT, due TEXT);
CREATE TABLE IF NOT EXISTS request_events(
  id INTEGER PRIMARY KEY, request_id INTEGER REFERENCES requests(id), ts TEXT, actor TEXT, kind TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS imports(
  id INTEGER PRIMARY KEY, filename TEXT, sha TEXT, created TEXT, status TEXT, policy TEXT, arrival_date TEXT,
  raw BLOB, mapping TEXT, plan TEXT, summary TEXT, committed TEXT, actor TEXT);
CREATE TABLE IF NOT EXISTS journal(
  id INTEGER PRIMARY KEY, ts TEXT, actor TEXT, action TEXT, details TEXT, prev TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS auth(
  token TEXT PRIMARY KEY, role TEXT, tab TEXT, name TEXT, camp TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS issues(
  id INTEGER PRIMARY KEY, obj_kind TEXT NOT NULL CHECK(obj_kind IN ('room','facility')), obj_id TEXT NOT NULL,
  camp TEXT NOT NULL, title TEXT NOT NULL, descr TEXT,
  impact TEXT NOT NULL CHECK(impact IN ('attention','repair','closed')), critical INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK(state IN ('open','works','finished','resolved','cancelled')),
  request_id INTEGER REFERENCES requests(id), owner_tab TEXT, owner_name TEXT, started TEXT, eta TEXT,
  created TEXT, updated TEXT, author TEXT, closed TEXT);
CREATE INDEX IF NOT EXISTS issues_obj ON issues(obj_kind, obj_id, state);
CREATE TABLE IF NOT EXISTS issue_events(
  id INTEGER PRIMARY KEY, issue_id INTEGER NOT NULL REFERENCES issues(id), ts TEXT, actor TEXT, kind TEXT, text TEXT,
  camp TEXT, obj_kind TEXT, obj_id TEXT);
CREATE TABLE IF NOT EXISTS notice_seen(who TEXT PRIMARY KEY, last_id INTEGER NOT NULL DEFAULT 0);
"""

DOW = {"Пн": 0, "Вт": 1, "Ср": 2, "Чт": 3, "Пт": 4, "Сб": 5, "Вс": 6}


def init_db(reset=False):
    if reset and os.path.exists(DB_PATH):
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(DB_PATH + suffix):
                os.remove(DB_PATH + suffix)
    con = connect()
    con.executescript(SCHEMA)
    cols = {r["name"] for r in con.execute("PRAGMA table_info(journal)")}
    for c in ("prev", "hash"):
        if c not in cols:
            con.execute(f"ALTER TABLE journal ADD COLUMN {c} TEXT")
    if one(con, "SELECT count(*) n FROM employees")["n"] == 0:
        seed(con)
    migrate_repairs(con)
    ensure_sessions(con)
    con.close()


def seed(con):
    con.execute("BEGIN")
    for r in read_csv("сотрудники.csv"):
        con.execute("INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?,0,'справочник')", (
            r["Таб. №"], r["ФИО"], r["Пол"], r["Подразделение"], r["Должность"], r["Категория"],
            r["Лагерь"], r["Смена"], r["Вахтовая группа"], r["Сменщик (таб. №)"] or None))
    for r in read_csv("комнаты.csv"):
        con.execute("INSERT INTO rooms VALUES(?,?,?,?,?,?,?,NULL)", (
            r["Комната"], r["Корпус"], r["Лагерь"], int(r["Этаж"]), int(r["Мест"]),
            1 if r["Женский этаж"].strip() == "да" else 0,
            "repair" if "ремонт" in r["Статус"] else "work"))
    for r in read_csv("койко_места.csv"):
        con.execute("INSERT INTO beds VALUES(?,?,?,?,?,?)", (
            r["Койко-место"], r["Комната"], r["Корпус"], r["Лагерь"],
            r["Закреплено за (таб. №)"] or None, r["Сменщик (таб. №)"] or None))
    for r in read_csv("заселение_на_10.12.2026.csv"):
        con.execute("INSERT INTO stays(bed,kind,pid,fio,start,end,source) VALUES(?,?,?,?,?,?,?)", (
            r["Койко-место"], "guest" if r["Кто"] == "Гость" else "emp", r["Таб. № / ID"], r["ФИО"],
            iso(parse_ru_date(r["Заехал"])), iso(parse_ru_date(r["Плановый выезд"])), "заселение на 10.12.2026"))
    for r in read_csv("гости_брони.csv"):
        con.execute("INSERT INTO guests VALUES(?,?,?,?,?,?,?)", (
            r["ID"], r["ФИО"], r["Пол"], r["Организация"], r["Цель"],
            iso(parse_ru_date(r["Дата заезда"])), iso(parse_ru_date(r["Дата выезда"]))))
    fac = {}
    for r in read_csv("спорт_объекты.csv"):
        cur = con.execute("INSERT INTO facilities(name,camp,capacity,instructor) VALUES(?,?,?,?)", (
            r["Объект"], r["Лагерь"], int(r["Мест на одно занятие"]), r["Инструктор"]))
        fac[(r["Объект"], r["Лагерь"])] = cur.lastrowid
    for r in read_csv("спорт_расписание.csv"):
        con.execute("INSERT INTO schedule(dow,start,end,facility_id,type) VALUES(?,?,?,?,?)", (
            DOW[r["День"]], r["Начало"], r["Конец"], fac[(r["Объект"], r["Лагерь"])], r["Тип"]))
    journal(con, "Система", "Загрузка данных", "Справочники и заселение на 10.12.2026 загружены из CSV")
    con.execute("COMMIT")


def ensure_sessions(con, days=14):
    """Занятия создаются на конкретные даты: лимит мест относится к занятию, а не к строке расписания."""
    sched = rows(con, "SELECT s.*, f.capacity FROM schedule s JOIN facilities f ON f.id=s.facility_id")
    con.execute("BEGIN")
    for i in range(days):
        d = TODAY + dt.timedelta(days=i)
        for s in sched:
            if s["dow"] == d.weekday():
                con.execute("INSERT OR IGNORE INTO sessions(facility_id,date,start,end,type,capacity) VALUES(?,?,?,?,?,?)",
                            (s["facility_id"], iso(d), s["start"], s["end"], s["type"], s["capacity"]))
    con.execute("COMMIT")


def _jhash(prev, ts, actor, action, details):
    return hashlib.sha256(f"{prev}|{ts}|{actor}|{action}|{details}".encode("utf-8")).hexdigest()


def journal(con, actor, action, details):
    """Запись в журнал. Каждая запись хранит хэш предыдущей, поэтому правка или удаление задним числом видны (GET /api/journal/verify)."""
    own = not con.in_transaction
    if own:
        con.execute("BEGIN IMMEDIATE")
    try:
        last = one(con, "SELECT hash FROM journal WHERE hash IS NOT NULL ORDER BY id DESC LIMIT 1")
        prev = last["hash"] if last else ""
        ts = now_ts().isoformat()
        con.execute("INSERT INTO journal(ts,actor,action,details,prev,hash) VALUES(?,?,?,?,?,?)",
                    (ts, actor, action, details, prev, _jhash(prev, ts, actor, action, details)))
        if own:
            con.execute("COMMIT")
    except Exception:
        if own and con.in_transaction:
            con.execute("ROLLBACK")
        raise


def journal_verify(con):
    prev, n, legacy = "", 0, 0
    for r in con.execute("SELECT * FROM journal ORDER BY id"):
        if r["hash"] is None:
            legacy += 1
            continue
        if r["prev"] != prev or r["hash"] != _jhash(r["prev"], r["ts"], r["actor"], r["action"], r["details"]):
            return {"ok": False, "checked": n, "broken_at": r["id"], "legacy": legacy,
                    "message": f"Запись № {r['id']} изменена или удалена"}
        prev, n = r["hash"], n + 1
    return {"ok": True, "checked": n, "legacy": legacy, "message": f"Журнал цел: проверено записей: {n}"}


# ───────────────────────────── резервные копии ─────────────────────────────

BACKUP_DIR = os.environ.get("ALTYN_BACKUPS", os.path.join(ROOT, "backups"))
BACKUP_KEEP = 20


def make_backup(label="auto"):
    """Согласованная копия базы без остановки сервера (SQLite backup API)."""
    os.makedirs(BACKUP_DIR, exist_ok=True)
    name = f"altyn-{time.strftime('%Y%m%d-%H%M%S')}-{label}.db"
    dest = os.path.join(BACKUP_DIR, name)
    src, dst = sqlite3.connect(DB_PATH, timeout=15), sqlite3.connect(dest)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    files = sorted(f for f in os.listdir(BACKUP_DIR) if f.startswith("altyn-") and f.endswith(".db"))
    for old in files[:-BACKUP_KEEP]:
        os.remove(os.path.join(BACKUP_DIR, old))
    return {"name": name, "bytes": os.path.getsize(dest)}


def list_backups():
    if not os.path.isdir(BACKUP_DIR):
        return []
    out = []
    for f in sorted(os.listdir(BACKUP_DIR), reverse=True):
        if f.startswith("altyn-") and f.endswith(".db"):
            out.append({"name": f, "bytes": os.path.getsize(os.path.join(BACKUP_DIR, f))})
    return out


def restore_backup(path):
    """Только при остановленном сервере: текущая база сохраняется как pre-restore, затем подменяется копией."""
    test = sqlite3.connect(path)
    try:
        if test.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise SystemExit("Копия повреждена, восстановление отменено")
    finally:
        test.close()
    if os.path.exists(DB_PATH):
        make_backup("pre-restore")
    for suffix in ("-wal", "-shm"):
        if os.path.exists(DB_PATH + suffix):
            os.remove(DB_PATH + suffix)
    src, dst = sqlite3.connect(path), sqlite3.connect(DB_PATH)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def _backup_loop(minutes):
    while True:
        time.sleep(minutes * 60)
        try:
            make_backup("auto")
        except Exception as e:  # noqa
            print("Резервная копия не создана:", e, flush=True)


# ───────────────────────────── фонд и проживание ─────────────────────────────

def overlaps(a_start, a_end, b_start, b_end):
    """Полуоткрытые интервалы [start; end): выезд и заезд в один день не конфликтуют."""
    return a_start < b_end and b_start < a_end


class Fund:
    """Снимок фонда в памяти: используется планировщиком, валидатором и отчётами."""

    def __init__(self, con):
        self.rooms = {r["id"]: r for r in rows(con, "SELECT * FROM rooms")}
        self.beds = {b["id"]: b for b in rows(con, "SELECT * FROM beds ORDER BY id")}
        self.emp = {e["tab"]: e for e in rows(con, "SELECT * FROM employees")}
        self.stays = rows(con, "SELECT * FROM stays")
        self.by_bed = {}
        for s in self.stays:
            self.by_bed.setdefault(s["bed"], []).append(s)
        self.room_beds = {}
        for b in self.beds.values():
            self.room_beds.setdefault(b["room"], []).append(b["id"])
        self.pref = self._building_preferences()

    def _building_preferences(self):
        """Приложение 1 «Кто живёт» из фактического размещения: (лагерь, подразделение, категория) → корпуса."""
        pref = {}
        self.pref_dept = {}
        for b in self.beds.values():
            for t in (b["a1"], b["a2"]):
                e = self.emp.get(t)
                if e and not e["is_new"]:
                    pref.setdefault((e["camp"], e["dept"], e["category"]), set()).add(b["building"])
                    self.pref_dept.setdefault((e["camp"], e["dept"]), set()).add(b["building"])
        return pref

    def assigned(self, bed_id):
        b = self.beds[bed_id]
        return [t for t in (b["a1"], b["a2"]) if t]

    def bed_busy(self, bed_id, start, end, ignore_pid=None):
        for s in self.by_bed.get(bed_id, []):
            if s["pid"] != ignore_pid and overlaps(s["start"], s["end"], start, end):
                return s
        return None

    def room_shift(self, room_id, start=None, end=None, ignore=()):
        """Смена комнаты = смена любого, кто в ней закреплён или проживает в эти даты. У пустой комнаты смены нет."""
        shifts = set()
        for bid in self.room_beds.get(room_id, []):
            for t in self.assigned(bid):
                if t in ignore:
                    continue
                e = self.emp.get(t)
                if e:
                    shifts.add(e["shift"])
            for s in self.by_bed.get(bid, []):
                if s["kind"] != "emp" or s["pid"] in ignore:
                    continue
                if start and not overlaps(s["start"], s["end"], start, end):
                    continue
                e = self.emp.get(s["pid"])
                if e:
                    shifts.add(e["shift"])
        return shifts

    def occupant(self, bed_id, day):
        for s in self.by_bed.get(bed_id, []):
            if s["start"] <= day < s["end"]:
                return s
        return None

    def add_stay(self, stay):
        self.stays.append(stay)
        self.by_bed.setdefault(stay["bed"], []).append(stay)


RULE_LABELS = {
    "camp": "другой лагерь",
    "repair": "комната на ремонте",
    "guest": "гостевой корпус",
    "women_floor_f": "не женский этаж",
    "women_floor_m": "женский этаж",
    "reserved": "закреплена за сменщиками",
    "busy": "занята в даты вахты",
    "shift": "в комнате другая смена",
    "building": "корпус другой службы",
}


def check_bed(fund, bed_id, person, start, end, policy="soft", ignore_pid=None, allow_pairing=True):
    """Проверка кровати по правилам Приложения 2. Возвращает (код_нарушения | None, детали)."""
    b = fund.beds[bed_id]
    room = fund.rooms[b["room"]]
    if b["camp"] != person["camp"]:
        return "camp", None
    if room["status"] == "repair":
        return "repair", None
    if b["building"] == GUEST_BUILDING:
        return "guest", None
    if person["sex"] == "Ж" and not room["women"]:
        return "women_floor_f", None
    if person["sex"] == "М" and room["women"]:
        return "women_floor_m", None
    assigned = [t for t in fund.assigned(bed_id) if t != person["tab"]]
    pairing = None
    if assigned:
        mate = fund.emp.get(assigned[0])
        can_pair = (allow_pairing and len(assigned) == 1 and mate and mate["shift"] == person["shift"]
                    and mate["sex"] == person["sex"] and mate["camp"] == person["camp"])
        if not can_pair:
            return "reserved", None
        pairing = mate
    busy = fund.bed_busy(bed_id, start, end, ignore_pid=ignore_pid or person["tab"])
    if busy:
        return "busy", busy
    shifts = fund.room_shift(b["room"], start, end, ignore=(person["tab"],))
    if shifts and shifts != {person["shift"]}:
        return "shift", shifts
    preferred = (fund.pref.get((person["camp"], person.get("dept"), person.get("category")))
                 or fund.pref_dept.get((person["camp"], person.get("dept"))))
    in_pref = (not preferred) or b["building"] in preferred
    if policy == "strict" and not in_pref and person["camp"] == CAMP_P:
        return "building", preferred
    return None, {"pairing": pairing, "shifts": shifts, "in_pref": in_pref, "preferred": preferred}


def find_bed(fund, person, start, end, policy="soft"):
    """Best-fit: пара во времени, затем комната своей смены, затем пустая комната. Корпус службы учитывается как предпочтение."""
    stats = {}
    best = None
    total = 0
    for bid in fund.beds:
        if fund.beds[bid]["camp"] != person["camp"]:
            continue
        total += 1
        code, info = check_bed(fund, bid, person, start, end, policy)
        if code:
            stats[code] = stats.get(code, 0) + 1
            continue
        tier = 0 if info["pairing"] else (1 if info["shifts"] else 2)
        score = (tier, 0 if info["in_pref"] else 1, bid)
        if best is None or score < best[0]:
            best = (score, bid, info)
    return best, stats, total


def explain_stats(stats, total):
    order = ["repair", "guest", "women_floor_f", "women_floor_m", "reserved", "busy", "shift", "building"]
    parts = [f"{RULE_LABELS[k]}: {stats[k]}" for k in order if stats.get(k)]
    return f"Проверено кроватей: {total}. Отсеяно: " + ("; ".join(parts) if parts else "ни одной")


def unplaced_reason(person, stats, total, fund):
    camp_rooms = [r for r in fund.rooms.values() if r["camp"] == person["camp"]]
    if total == 0:
        return "NO_CAMP", f"В «{camp_label(person['camp'])}» нет кроватей"
    if person["sex"] == "Ж" and not any(r["women"] for r in camp_rooms):
        return "NO_WOMEN_FLOOR_IN_CAMP", (f"В «{camp_label(person['camp'])}» нет женского этажа. Правила 1 и 4 несовместимы, "
                                         "решение принимает комендант")
    if person["sex"] == "Ж":
        return "NO_WOMEN_FLOOR_BED", "Нет свободной кровати на женском этаже (корпус П3) в даты вахты"
    if stats.get("shift"):
        return "NO_BED_FOR_SHIFT", (f"Свободные кровати есть ({stats['shift']}), но в этих комнатах живёт другая смена "
                                    "(правило 2)")
    if stats.get("building"):
        return "NO_BED_IN_BUILDING", (f"В корпусе службы мест нет; в других корпусах подходящих кроватей: "
                                      f"{stats['building']} (строгая политика Приложения 1)")
    return "NO_FREE_BED", "Нет свободной кровати в лагере на даты вахты"


# ───────────────────────────── импорт Excel ─────────────────────────────

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
RELNS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

FIELDS = {  # поле: (подпись, обязательное, синонимы)
    "tab": ("Таб. №", True, ["таб", "табельный", "таб.№", "табномер", "id"]),
    "fio": ("ФИО", True, ["фио", "ф.и.о", "сотрудник", "работник", "фамилия"]),
    "sex": ("Пол", True, ["пол"]),
    "dept": ("Подразделение", False, ["подразделение", "служба", "отдел", "цех"]),
    "position": ("Должность", False, ["должность", "профессия"]),
    "shift": ("Смена", True, ["смена"]),
    "camp": ("Лагерь", True, ["лагерь", "площадка", "участок проживания"]),
    "start": ("Дата заезда", True, ["заезд", "датазаезда", "прибытие", "начало"]),
    "end": ("Дата выезда", True, ["выезд", "датавыезда", "убытие", "окончание"]),
    "note": ("Примечание", False, ["примечание", "комментарий"]),
}


def _norm(s):
    return re.sub(r"[\s_\-]+", "", str(s or "").strip().lower().replace("ё", "е"))


def read_xlsx(raw):
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        if raw[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
            raise ApiError(400, "XLS_OLD", "Файл в старом формате .xls. Сохраните его в Excel как .xlsx и загрузите снова")
        raise ApiError(400, "BAD_FILE", "Файл повреждён или это не таблица Excel (.xlsx)")
    names = z.namelist()
    shared = []
    if "xl/sharedStrings.xml" in names:
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall(NS + "si"):
            shared.append("".join(t.text or "" for t in si.iter(NS + "t")))
    rels = {}
    if "xl/_rels/workbook.xml.rels" in names:
        for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels")):
            rels[r.get("Id")] = r.get("Target")
    date_styles = set()
    if "xl/styles.xml" in names:
        st = ET.fromstring(z.read("xl/styles.xml"))
        custom = {n.get("numFmtId"): n.get("formatCode", "") for n in st.iter(NS + "numFmt")}
        xfs = st.find(NS + "cellXfs")
        if xfs is not None:
            for i, xf in enumerate(xfs.findall(NS + "xf")):
                fid = xf.get("numFmtId", "0")
                code = custom.get(fid, "")
                if fid in {"14", "15", "16", "17", "22"} or re.search(r"[dmy]{2}", code.lower()):
                    date_styles.add(i)
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    sheets = []
    for s in wb.iter(NS + "sheet"):
        target = rels.get(s.get(RELNS + "id"), "")
        path = "xl/" + target.lstrip("/").replace("xl/", "") if target else None
        if not path or path not in names:
            continue
        grid = []
        for row in ET.fromstring(z.read(path)).iter(NS + "row"):
            rn = int(row.get("r") or (len(grid) + 1))
            while len(grid) < rn - 1:      # сохраняем настоящие номера строк Excel
                grid.append([])
            vals = {}
            for c in row.findall(NS + "c"):
                ref = c.get("r", "")
                col = 0
                for ch in re.match(r"[A-Z]+", ref).group(0) if ref else "A":
                    col = col * 26 + ord(ch) - 64
                t = c.get("t")
                v = c.find(NS + "v")
                if t == "s" and v is not None:
                    val = shared[int(v.text)]
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(NS + "t"))
                elif v is not None and v.text is not None:
                    val = v.text
                    if t != "str" and int(c.get("s", "0")) in date_styles:
                        val = {"__excel_date__": float(val)}
                else:
                    val = ""
                vals[col - 1] = val
            grid.append([vals.get(i, "") for i in range(max(vals) + 1)] if vals else [])
        sheets.append({"name": s.get("name"), "rows": grid})
    return sheets


def read_csv_upload(raw):
    text = raw.decode("utf-8-sig", errors="replace")
    delim = ";" if text.count(";") >= text.count(",") else ","
    return [{"name": "CSV", "rows": [r for r in csv.reader(io.StringIO(text), delimiter=delim)]}]


def detect_header(grid):
    for i, row in enumerate(grid[:30]):
        cells = [_norm(c) for c in row if isinstance(c, str)]
        if any(c.startswith("таб") or c == "id" for c in cells) and any("фио" in c or "сотрудник" in c for c in cells):
            return i
    return None


def auto_mapping(header):
    mapping = {}
    used = set()
    for field, (_, _, syns) in FIELDS.items():
        for idx, h in enumerate(header):
            hn = _norm(h)
            if idx in used or not hn:
                continue
            if any(hn == s or hn.startswith(s) for s in syns) or (field in ("start", "end") and syns[0] in hn):
                mapping[field] = idx
                used.add(idx)
                break
    return mapping


def norm_value(field, v):
    """Нормализация одного значения. Возвращает (значение, ошибка)."""
    if isinstance(v, dict) and "__excel_date__" in v:
        if field in ("start", "end"):
            return iso(dt.date(1899, 12, 30) + dt.timedelta(days=int(v["__excel_date__"]))), None
        v = str(v["__excel_date__"])
    s = str(v if v is not None else "").strip()
    if field == "tab":
        s = re.sub(r"\.0+$", "", s.replace(" ", ""))
        return (s, None) if s else (None, "нет табельного номера")
    if field == "fio":
        s = re.sub(r"\s+", " ", s)
        return (s, None) if s else (None, "нет ФИО")
    if field == "sex":
        n = _norm(s)
        if n in ("м", "муж", "мужской", "m"):
            return "М", None
        if n in ("ж", "жен", "женский", "f"):
            return "Ж", None
        return None, f"пол «{s}» не распознан (ожидается М или Ж)"
    if field == "shift":
        n = _norm(s).replace("смена", "").replace(":", "")
        if n.startswith("дн") or n.startswith("ден") or n == "д":
            return "Дневная", None
        if n.startswith("ноч") or n == "н":
            return "Ночная", None
        return None, f"смена «{s}» не распознана (дневная или ночная)"
    if field == "camp":
        n = _norm(s)
        if "пионер" in n or "1800" in n:
            return CAMP_P, None
        if "2700" in n:
            return CAMP_L, None
        return None, f"лагерь «{s}» не распознан"
    if field in ("start", "end"):
        if not s:
            return None, "нет даты"
        if re.match(r"^\d{5}(\.0+)?$", s):
            return iso(dt.date(1899, 12, 30) + dt.timedelta(days=int(float(s)))), None
        for fmt in ("%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y", "%d.%m.%y", "%Y-%m-%d %H:%M:%S"):
            try:
                return iso(dt.datetime.strptime(s, fmt).date()), None
            except ValueError:
                pass
        return None, f"дата «{s}» не распознана"
    return s, None


def parse_sheet(sheet, mapping=None):
    grid = sheet["rows"]
    h = detect_header(grid)
    if h is None:
        return {"name": sheet["name"], "header_row": None, "header": [], "mapping": {}, "records": [],
                "errors": [{"row": None, "message": "Не найдена строка заголовков (ищем колонки «Таб. №» и «ФИО»)"}]}
    header = [str(c) if not isinstance(c, dict) else "" for c in grid[h]]
    mapping = mapping or auto_mapping(header)
    missing = [FIELDS[f][0] for f, (_, req, _) in FIELDS.items() if req and f not in mapping]
    records, errors, seen = [], [], {}
    for i, row in enumerate(grid[h + 1:], start=h + 2):
        if not any(str(c).strip() for c in row if not isinstance(c, dict)) and not any(isinstance(c, dict) for c in row):
            continue
        rec, errs = {"row": i}, []
        for f, idx in mapping.items():
            val, err = norm_value(f, row[idx] if idx < len(row) else "")
            rec[f] = val
            if err and FIELDS[f][1]:
                errs.append(f"{FIELDS[f][0]}: {err}")
        if missing:
            errs.append("нет колонок: " + ", ".join(missing))
        if rec.get("start") and rec.get("end") and rec["start"] >= rec["end"]:
            errs.append("дата выезда раньше или равна дате заезда")
        if rec.get("tab") and rec["tab"] in seen:
            prev = seen[rec["tab"]]
            same = all(prev.get(k) == rec.get(k) for k in ("fio", "start", "end", "shift", "camp"))
            if same:
                errors.append({"row": i, "tab": rec["tab"], "level": "warning",
                               "message": f"Повтор строки {prev['row']}, пропущена"})
                continue
            errs.append(f"табельный № повторяется со строкой {prev['row']} с другими данными")
        if errs:
            errors.append({"row": i, "tab": rec.get("tab"), "fio": rec.get("fio"), "level": "error",
                           "message": "; ".join(errs)})
            rec["_error"] = "; ".join(errs)
        elif rec.get("tab"):
            seen[rec["tab"]] = rec
        records.append(rec)
    return {"name": sheet["name"], "header_row": h + 1, "header": header, "mapping": mapping,
            "missing": missing, "records": records, "errors": errors}


def parse_workbook(raw, filename, mappings=None):
    mappings = mappings or {}
    sheets = read_csv_upload(raw) if filename.lower().endswith(".csv") else read_xlsx(raw)
    arr = dep = None
    for s in sheets:
        n = _norm(s["name"])
        if "заезд" in n or "прибыт" in n:
            arr = s
        elif "выезд" in n or "убыт" in n:
            dep = s
    warnings = []
    if arr is None and dep is None:
        if not sheets:
            raise ApiError(400, "EMPTY", "В файле нет листов")
        arr = sheets[0]
        warnings.append(f"Листы «Заезд» и «Выезд» не найдены. Лист «{arr['name']}» принят как заезд")
    if dep is None:
        warnings.append("Листа «Выезд» нет, выезды не обработаны")
    return {
        "arrivals": parse_sheet(arr, mappings.get("arrivals")) if arr else None,
        "departures": parse_sheet(dep, mappings.get("departures")) if dep else None,
        "warnings": warnings,
        "sheets": [s["name"] for s in sheets],
    }


def build_plan(con, parsed, policy="soft", fund=None):
    """План расселения. Ничего не пишет в базу: только расчёт и объяснения."""
    fund = fund or Fund(con)
    instructors = {f["instructor"] for f in rows(con, "SELECT instructor FROM facilities")}
    plan_arr, plan_dep, notes = [], [], list(parsed["warnings"])

    # 1. Выезды раньше заездов: освобождаем кровати в тот же день.
    dep = parsed["departures"]
    for r in (dep["records"] if dep else []):
        if r.get("_error"):
            plan_dep.append({**_pub(r), "status": "error", "reason": r["_error"]})
            continue
        stay = None
        for s in fund.stays:
            if s["pid"] == r["tab"] and s["start"] < r["end"] <= s["end"]:
                stay = s
                break
        if not stay:
            cur = [s for s in fund.stays if s["pid"] == r["tab"] and s["end"] >= r["end"]]
            plan_dep.append({**_pub(r), "status": "warning",
                             "reason": "Проживание не найдено. Проверьте, заезжал ли сотрудник" if not cur else
                             "Проживание уже завершено"})
            continue
        entry = {**_pub(r), "status": "departure", "bed": stay["bed"], "stay_id": stay["id"],
                 "old_end": stay["end"]}
        if stay["end"] != r["end"]:
            entry["reason"] = f"Плановый выезд изменён: {stay['end']} → {r['end']}"
        stay["end"] = r["end"]
        plan_dep.append(entry)

    # 2. Заезды: сначала закреплённые кровати, затем новые, самые ограниченные первыми.
    arr = parsed["arrivals"]
    recs = arr["records"] if arr else []
    known, new = [], []
    for r in recs:
        if r.get("_error"):
            plan_arr.append({**_pub(r), "status": "error", "reason_code": "ROW_ERROR", "reason": r["_error"]})
            continue
        (known if r["tab"] in fund.emp and not fund.emp[r["tab"]]["is_new"] else new).append(r)

    def constrained(r):
        return (0 if r.get("sex") == "Ж" else 1, 0 if r.get("camp") == CAMP_P else 1, r.get("tab"))

    for r in known + sorted(new, key=constrained):
        e = fund.emp.get(r["tab"])
        person = {"tab": r["tab"], "fio": r["fio"], "sex": r["sex"], "camp": r["camp"], "shift": r["shift"],
                  "dept": r.get("dept") or (e or {}).get("dept"), "category": (e or {}).get("category"),
                  "position": r.get("position") or (e or {}).get("position")}
        item = {**_pub(r), "is_new": e is None or bool(e and e["is_new"]), "warnings": []}
        if e:
            for k, label in (("fio", "ФИО"), ("sex", "Пол"), ("camp", "Лагерь"), ("shift", "Смена")):
                if e[k] != r.get(k):
                    item["warnings"].append(f"{label} в файле «{r.get(k)}», в справочнике «{e[k]}». Принято из файла")
            if not e["is_new"] and e["category"]:
                person["category"] = e["category"]
        else:
            # ключ: только табельный номер. Совпадение ФИО при другом номере даёт предупреждение, записи не сливаются
            namesakes = [x["tab"] for x in fund.emp.values() if x["fio"] == r["fio"]]
            if namesakes:
                item["warnings"].append(f"Полный тёзка в справочнике: № {', '.join(namesakes)}. Записи не объединены")
            if r["fio"] in instructors:
                item["warnings"].append("Полный тёзка инструктора по спорту. Записи не объединены, ключ: табельный номер")
        dup = [s for s in fund.stays if s["pid"] == r["tab"] and overlaps(s["start"], s["end"], r["start"], r["end"])]
        if dup:
            item.update(status="skip", reason_code="ALREADY_HERE",
                        reason=f"Уже проживает на {dup[0]['bed']} в эти даты, повторно не заселяется")
            plan_arr.append(item)
            continue
        own = [bid for bid, b in fund.beds.items() if r["tab"] in (b["a1"], b["a2"])]
        placed = False
        if own:
            bid = own[0]
            code, info = check_bed(fund, bid, person, r["start"], r["end"], policy="soft")
            mate = [t for t in fund.assigned(bid) if t != r["tab"]]
            if not code:
                why = [f"Закреплённая кровать {bid}"]
                if mate:
                    m = fund.emp.get(mate[0])
                    why.append(f"сменщик № {mate[0]}" + (f" ({m['fio']})" if m else "") + " в эти даты не проживает")
                item.update(status="placed", kind="assigned", bed=bid, room=fund.beds[bid]["room"],
                            building=fund.beds[bid]["building"], explain="; ".join(why))
                placed = True
            else:
                item["warnings"].append(f"Закреплённая кровать {bid} недоступна: {RULE_LABELS.get(code, code)}"
                                        + (f" ({info['pid']} до {info['end']})" if code == "busy" and info else ""))
        if not placed:
            best, stats, total = find_bed(fund, person, r["start"], r["end"], policy)
            if best:
                _, bid, info = best
                b = fund.beds[bid]
                why = []
                if info["pairing"]:
                    why.append(f"В пару во времени к № {info['pairing']['tab']} ({info['pairing']['fio']}): "
                               "та же смена, даты не пересекаются")
                elif info["shifts"]:
                    why.append(f"Докомплектовали комнату {b['room']}: там живёт {person['shift'].lower()} смена")
                else:
                    why.append(f"Пустая комната {b['room']}: других подходящих мест в комнатах своей смены нет")
                if info["preferred"]:
                    why.append((f"Корпус службы «{person['dept']}»: {bname(b['building'])}" if info["in_pref"]
                                else f"В корпусах службы ({', '.join(sorted(info['preferred']))}) мест нет, выбран {bname(b['building'])}"))
                why.append(explain_stats(stats, total))
                item.update(status="placed", kind="reassigned" if own else "auto", bed=bid, room=b["room"],
                            building=b["building"], explain=". ".join(why), stats=stats,
                            funnel=funnel(stats, total, bid, info))
                placed = True
            else:
                code, text = unplaced_reason(person, stats, total, fund)
                item.update(status="unplaced", reason_code=code, reason=text,
                            explain=explain_stats(stats, total), stats=stats, funnel=funnel(stats, total, None, None))
        if placed:
            stay = {"id": None, "bed": item["bed"], "kind": "emp", "pid": r["tab"], "fio": r["fio"],
                    "start": r["start"], "end": r["end"]}
            fund.add_stay(stay)
            if r["tab"] not in fund.emp:
                fund.emp[r["tab"]] = {"tab": r["tab"], "fio": r["fio"], "sex": r["sex"], "camp": r["camp"],
                                      "shift": r["shift"], "dept": person["dept"], "position": person["position"],
                                      "category": None, "is_new": 1, "partner": None, "grp": None}
            if item["kind"] in ("auto", "reassigned"):
                b = fund.beds[item["bed"]]
                if not b["a1"]:
                    b["a1"] = r["tab"]
                elif not b["a2"]:
                    b["a2"] = r["tab"]
        plan_arr.append(item)

    arrival_dates = sorted({r["start"] for r in recs if r.get("start")})
    summary = {
        "arrivals": len(recs),
        "placed_assigned": sum(1 for x in plan_arr if x.get("kind") == "assigned"),
        "placed_auto": sum(1 for x in plan_arr if x.get("status") == "placed" and x.get("kind") != "assigned"),
        "unplaced": sum(1 for x in plan_arr if x["status"] == "unplaced"),
        "errors": sum(1 for x in plan_arr if x["status"] == "error") + sum(1 for x in plan_dep if x["status"] == "error"),
        "skipped": sum(1 for x in plan_arr if x["status"] == "skip"),
        "departures": sum(1 for x in plan_dep if x["status"] == "departure"),
        "dep_warnings": sum(1 for x in plan_dep if x["status"] == "warning"),
        "warnings": sum(len(x.get("warnings", [])) for x in plan_arr),
        "new_people": sum(1 for x in plan_arr if x.get("is_new")),
        "arrival_date": arrival_dates[0] if arrival_dates else None,
    }
    return {"arrivals": plan_arr, "departures": plan_dep, "notes": notes, "summary": summary, "policy": policy}


def _pub(r):
    return {k: v for k, v in r.items() if not k.startswith("_")}


FUNNEL_STEPS = [("repair", "без ремонта"), ("guest", "не гостевой корпус"), ("women_floor", "подходит этаж (правило 4)"),
                ("reserved", "не закреплена за другими"), ("busy", "свободна в даты вахты"),
                ("shift", "в комнате та же смена (правило 2)"), ("building", "корпус службы (строго)")]


def funnel(stats, total, bed, info):
    """«Трасса»: сколько кроватей лагеря осталось после каждого фильтра, в порядке проверки."""
    left, steps = total, [{"label": "кроватей в лагере", "left": total, "cut": 0}]
    for key, label in FUNNEL_STEPS:
        cut = stats.get(key, 0) if key != "women_floor" else stats.get("women_floor_f", 0) + stats.get("women_floor_m", 0)
        if not cut and key == "building":
            continue
        left -= cut
        steps.append({"label": label, "left": left, "cut": cut})
    out = {"steps": steps, "candidates": left, "bed": bed}
    if bed and info:
        out["tier"] = ("пара во времени к сменщику" if info["pairing"] else
                       "докомплект комнаты своей смены" if info["shifts"] else "пустая комната")
    return out


def validate_plan(con, plan):
    """Независимая проверка готового плана по жёстким правилам, без кода планировщика."""
    fund = Fund(con)
    by_id = {x["id"]: x for x in fund.stays}
    for d in plan["departures"]:
        if d.get("stay_id") in by_id:
            by_id[d["stay_id"]]["end"] = d["end"]
    placed = [x for x in plan["arrivals"] if x["status"] == "placed"]
    people = {t: {"shift": e["shift"]} for t, e in fund.emp.items()}
    for x in placed:
        people[x["tab"]] = {"shift": x["shift"]}
    stays = list(fund.stays) + [{"bed": x["bed"], "pid": x["tab"], "kind": "emp", "start": x["start"], "end": x["end"],
                                 "_new": True} for x in placed]
    by_bed = {}
    for st in stays:
        by_bed.setdefault(st["bed"], []).append(st)
    res = {k: [] for k in ("camp", "repair", "guest", "women", "overlap", "shift")}
    touched_rooms = set()
    for x in placed:
        b = fund.beds.get(x["bed"])
        if not b:
            res["overlap"].append(f"{x['tab']}: кровати {x['bed']} нет в фонде")
            continue
        room = fund.rooms[b["room"]]
        touched_rooms.add(b["room"])
        if b["camp"] != x["camp"]:
            res["camp"].append(f"№ {x['tab']} → {x['bed']}")
        if room["status"] == "repair":
            res["repair"].append(f"№ {x['tab']} → {x['bed']}")
        if b["building"] == GUEST_BUILDING:
            res["guest"].append(f"№ {x['tab']} → {x['bed']}")
        if (x["sex"] == "Ж") != bool(room["women"]):
            res["women"].append(f"№ {x['tab']} ({x['sex']}) → {x['bed']}")
        for o in by_bed.get(x["bed"], []):
            if o["pid"] != x["tab"] and overlaps(o["start"], o["end"], x["start"], x["end"]):
                res["overlap"].append(f"{x['bed']}: № {x['tab']} и {o['pid']}")
    for rid in touched_rooms:
        rs = [st for bid in fund.room_beds[rid] for st in by_bed.get(bid, []) if st["kind"] == "emp"]
        for i, a in enumerate(rs):
            for b2 in rs[i + 1:]:
                sa, sb = people.get(a["pid"], {}).get("shift"), people.get(b2["pid"], {}).get("shift")
                if (a.get("_new") or b2.get("_new")) and sa and sb and sa != sb and overlaps(a["start"], a["end"], b2["start"], b2["end"]):
                    res["shift"].append(f"{rid}: № {a['pid']} ({sa.lower()}) и № {b2['pid']} ({sb.lower()})")
    labels = {"camp": "Свой лагерь (1)", "shift": "Одна смена в комнате (2)", "overlap": "Кровать не занята дважды (3)",
              "women": "Женщины только на женском этаже (4)", "repair": "Ремонт не заселяется (5)",
              "guest": "Гостевой корпус только для гостей"}
    return [{"key": k, "label": labels[k], "checked": len(placed), "violations": sorted(set(v))[:20], "count": len(set(v))}
            for k, v in res.items()]


def build_gate(filename, raw, parsed, plan, t_parse, t_plan, t_check, checks, dup=None):
    """«Шлюз»: девять постов импорта с реальными результатами и временем каждого этапа."""
    ext = filename.lower().rsplit(".", 1)[-1]
    A, D = parsed["arrivals"], parsed["departures"]
    sh = [x for x in (A, D) if x]
    posts = []

    def post(key, title, status, value, details=(), ms=None):
        posts.append({"key": key, "title": title, "status": status, "value": value, "details": list(details), "ms": ms})

    post("file", "Файл", "ok", f"{ext.upper()} · {round(len(raw) / 1024)} КБ",
         [filename, "контрольная сумма " + hashlib.sha256(raw).hexdigest()[:12]] + (["этот файл уже применён"] if dup else []),
         round(t_parse * 1000 * .15, 1))
    if dup:
        posts[-1]["status"] = "error"
    names = parsed["sheets"]
    post("sheets", "Листы", "warn" if parsed["warnings"] else "ok",
         f"{len(names)}: " + ", ".join(f"«{n}»" for n in names[:4]),
         [f"заезд: «{A['name']}»" if A else "заезд: не найден", f"выезд: «{D['name']}»" if D else "выезд: не найден"] + parsed["warnings"])
    hdr_bad = [x for x in sh if x["header_row"] is None]
    post("header", "Заголовок", "error" if hdr_bad else "ok",
         ", ".join(f"строка {x['header_row']}" if x["header_row"] else "не найден" for x in sh),
         [f"«{x['name']}»: {'строка ' + str(x['header_row']) if x['header_row'] else 'нет строки с «Таб. №» и «ФИО»'}" for x in sh])
    missing = sorted({m for x in sh for m in x.get("missing", [])})
    renamed = []
    for x in sh[:1]:
        for f, idx in x["mapping"].items():
            col = x["header"][idx] if idx < len(x["header"]) else ""
            if _norm(col) != _norm(FIELDS[f][0]):
                renamed.append(f"«{col}» → {FIELDS[f][0]}")
    post("columns", "Колонки", "error" if missing else ("warn" if renamed else "ok"),
         f"{len(sh[0]['mapping']) if sh else 0} из {len(FIELDS)} распознано",
         (["нет обязательных: " + ", ".join(missing)] if missing else []) + renamed[:8])
    errs = [e for x in sh for e in x["errors"] if e.get("level") == "error"]
    dups = [e for x in sh for e in x["errors"] if e.get("level") == "warning"]
    total_rows = sum(len(x["records"]) for x in sh) + len(dups)
    post("rows", "Строки", "error" if errs else ("warn" if dups else "ok"),
         f"{total_rows} прочитано · ошибок {len(errs)}",
         [f"стр. {e['row']}: {e['message']}" for e in (errs + dups)[:8]], round(t_parse * 1000 * .85, 1))
    arr = plan["arrivals"]
    new = sum(1 for x in arr if x.get("is_new"))
    mism = [w for x in arr for w in x.get("warnings", []) if "справочник" in w or "тёзка" in w]
    post("directory", "Справочник", "warn" if mism else "ok",
         f"{len(arr) - new} известны · {new} новых",
         mism[:8] or ["все табельные номера сверены со справочником сотрудников"])
    sm = plan["summary"]
    post("plan", "План", "warn" if sm["unplaced"] else "ok",
         f"{sm['placed_assigned'] + sm['placed_auto']} размещены · {sm['unplaced']} без места",
         [f"на закреплённые кровати: {sm['placed_assigned']}", f"подобрано место: {sm['placed_auto']}",
          f"выезд: {sm['departures']}"], round(t_plan * 1000, 1))
    bad = sum(c["count"] for c in checks)
    post("rules", "Правила", "error" if bad else "ok", f"{len(checks)} правил · нарушений {bad}",
         [f"{c['label']}: {'нарушений нет' if not c['count'] else str(c['count']) + ' нарушений'}" for c in checks],
         round(t_check * 1000, 1))
    blocked = dup or hdr_bad or missing or bad
    post("result", "Итог", "error" if blocked else ("warn" if sm["unplaced"] or errs else "ok"),
         "применить нельзя" if blocked else ("нужно решение коменданта" if sm["unplaced"] else "можно применять"),
         (["файл уже применён"] if dup else []) + ([f"без места: {sm['unplaced']}, решает комендант"] if sm["unplaced"] else [])
         + ([f"строк с ошибками: {len(errs)}, они не применяются"] if errs else []))
    # полоса строк файла: каждая строка с итоговым статусом
    strip = []
    for x in arr:
        strip.append({"row": x["row"], "dir": "in", "tab": x.get("tab"),
                      "st": x.get("kind") if x["status"] == "placed" else x["status"]})
    for e in (A or {}).get("errors", []):
        if e.get("level") == "warning":
            strip.append({"row": e["row"], "dir": "in", "tab": e.get("tab"), "st": "dup"})
    for x in plan["departures"]:
        strip.append({"row": x["row"], "dir": "out", "tab": x.get("tab"), "st": x["status"]})
    strip.sort(key=lambda r: (r["dir"] != "in", r["row"] or 0))
    return {"posts": posts, "strip": strip, "ms": round((t_parse + t_plan + t_check) * 1000, 1)}


def plan_with_gate(con, filename, raw, mappings, policy, dup=None):
    t0 = time.perf_counter()
    parsed = parse_workbook(raw, filename, mappings)
    t1 = time.perf_counter()
    plan = build_plan(con, parsed, policy)
    t2 = time.perf_counter()
    checks = validate_plan(con, plan)
    t3 = time.perf_counter()
    plan["checks"] = checks
    plan["gate"] = build_gate(filename, raw, parsed, plan, t1 - t0, t2 - t1, t3 - t2, checks, dup)
    return parsed, plan


SANDBOX_TAB = "ВВОДНАЯ-1"


def sandbox(con, body):
    """«Вводная»: пробный расчёт на копии фонда в памяти. В базу ничего не пишется."""
    preset = body.get("preset")
    imp = one(con, "SELECT * FROM imports WHERE id=?", (int(body["import_id"]),)) if body.get("import_id") else None
    if imp:
        parsed = parse_workbook(imp["raw"], imp["filename"], json.loads(imp["mapping"] or "{}"))
        policy = imp["policy"]
        base = json.loads(imp["plan"])
    else:
        parsed = {"arrivals": {"name": "", "records": [], "errors": []}, "departures": None, "warnings": [], "sheets": []}
        policy, base = "soft", None
    out = {"preset": preset, "saved": False}
    if preset == "repair":
        rid = body.get("room")
        fund = Fund(con)
        if rid not in fund.rooms:
            raise ApiError(400, "BAD_ROOM", "Выберите комнату")
        if fund.rooms[rid]["status"] == "repair":
            raise ApiError(409, "ALREADY_REPAIR", "Комната уже на ремонте")
        fund.rooms[rid] = {**fund.rooms[rid], "status": "repair"}
        day = iso(TODAY)
        until = iso(TODAY + dt.timedelta(days=30))
        out["residents"] = [{"fio": st["fio"], "tab": st["pid"], "bed": st["bed"], "start": st["start"], "end": st["end"]}
                            for bid in fund.room_beds[rid] for st in fund.by_bed.get(bid, []) if overlaps(st["start"], st["end"], day, until)]
        num = rid.split("-", 1)[1]
        out["title"] = f"Комната {num} ({BUILDING_NAMES.get(fund.rooms[rid]['building'], fund.rooms[rid]['building'])}) закрыта на ремонт"
        if imp:
            new = build_plan(con, parsed, policy, fund)
            out["diff"] = plan_diff(base, new)
            out["before"], out["after"] = base["summary"], new["summary"]
        return out
    if preset == "woman":
        start = (base or {}).get("summary", {}).get("arrival_date") or iso(TODAY + dt.timedelta(days=2))
        end = iso(dt.date.fromisoformat(start) + dt.timedelta(days=15))
        rec = {"row": "вводная", "tab": SANDBOX_TAB, "fio": "Новая сотрудница (вводная)", "sex": "Ж", "camp": CAMP_L,
               "shift": "Дневная", "dept": "Рудник", "position": "Горнорабочий", "start": start, "end": end}
        parsed["arrivals"] = {**(parsed["arrivals"] or {"name": "", "errors": []}),
                              "records": list((parsed["arrivals"] or {}).get("records", [])) + [rec]}
        new = build_plan(con, parsed, policy)
        out["person"] = next(x for x in new["arrivals"] if x["tab"] == SANDBOX_TAB)
        out["title"] = "Сотрудница в Рудничном лагере"
        return out
    if preset == "guest":
        d = body.get("date") or iso(TODAY + dt.timedelta(days=4))
        fund = Fund(con)
        p4 = [b for b in fund.beds.values() if b["building"] == GUEST_BUILDING and fund.rooms[b["room"]]["status"] == "work"]
        guests = rows(con, "SELECT * FROM guests")
        men = [g for g in guests if g["sex"] == "М" and g["start"] <= d < g["end"]]
        out.update(title=f"Ещё один гость на {d[8:10]}.{d[5:7]}", date=d, beds=len(p4), booked=len(men), after=len(men) + 1,
                   fits=len(men) + 1 <= len(p4))
        return out
    raise ApiError(400, "BAD_PRESET", "Неизвестная вводная")


def plan_diff(a, b):
    def key(x):
        return x.get("bed") if x["status"] == "placed" else x["status"]
    old = {x["tab"]: x for x in a["arrivals"] if x.get("tab")}
    out = []
    for x in b["arrivals"]:
        o = old.get(x.get("tab"))
        if o and key(o) != key(x):
            out.append({"tab": x["tab"], "fio": x.get("fio"), "before": key(o), "after": key(x),
                        "reason": x.get("reason") if x["status"] != "placed" else (x.get("explain") or "").split(". Проверено")[0]})
    return out


def plan_signature(plan):
    return sorted((x["tab"], x["status"], x.get("bed")) for x in plan["arrivals"]) + \
        sorted((x["tab"], x["status"], x.get("bed")) for x in plan["departures"])


def import_view(imp, parsed=None):
    out = {k: imp[k] for k in ("id", "filename", "created", "status", "policy", "arrival_date", "committed", "actor")}
    out["plan"] = json.loads(imp["plan"]) if imp.get("plan") else None
    out["summary"] = json.loads(imp["summary"]) if imp.get("summary") else None
    if parsed:
        out["parse"] = {
            "sheets": parsed["sheets"],
            "warnings": parsed["warnings"],
            "fields": {f: {"label": l, "required": req} for f, (l, req, _) in FIELDS.items()},
        }
        for key in ("arrivals", "departures"):
            p = parsed[key]
            out["parse"][key] = None if not p else {
                "name": p["name"], "header_row": p["header_row"], "header": p["header"],
                "mapping": p["mapping"], "missing": p.get("missing", []), "count": len(p["records"]),
                "errors": p["errors"][:200], "error_count": len(p["errors"]),
                "sample": [_pub(r) for r in p["records"][:5]],
            }
    return out


def create_import(con, user, filename, raw, policy="soft"):
    sha = hashlib.sha256(raw).hexdigest()
    prev = one(con, "SELECT id, committed FROM imports WHERE sha=? AND status='committed'", (sha,))
    parsed, plan = plan_with_gate(con, filename, raw, None, policy, dup=prev)
    con.execute("BEGIN")
    cur = con.execute(
        "INSERT INTO imports(filename,sha,created,status,policy,arrival_date,raw,mapping,plan,summary,actor) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        (filename, sha, now_ts().isoformat(), "draft", policy, plan["summary"]["arrival_date"], raw,
         json.dumps({"arrivals": (parsed["arrivals"] or {}).get("mapping"),
                     "departures": (parsed["departures"] or {}).get("mapping")}),
         json.dumps(plan, ensure_ascii=False), json.dumps(plan["summary"], ensure_ascii=False), user["name"]))
    journal(con, user["name"], "Загрузка списка", f"{filename}: {plan['summary']['arrivals']} заезд, "
            f"{plan['summary']['departures']} выезд, не размещено {plan['summary']['unplaced']}")
    con.execute("COMMIT")
    imp = one(con, "SELECT * FROM imports WHERE id=?", (cur.lastrowid,))
    view = import_view(imp, parsed)
    if prev:
        view["duplicate_of"] = {"id": prev["id"], "committed": prev["committed"]}
    last = one(con, "SELECT max(arrival_date) d FROM imports WHERE status='committed'")
    if last and last["d"] and plan["summary"]["arrival_date"] and plan["summary"]["arrival_date"] < last["d"]:
        view.setdefault("parse", {}).setdefault("warnings", []).append(
            f"Уже применён список с заездом {last['d']}. Этот список раньше. Проверьте порядок загрузки")
    return view


def replan_import(con, user, imp_id, mapping=None, policy=None):
    imp = one(con, "SELECT * FROM imports WHERE id=?", (imp_id,))
    if not imp:
        raise ApiError(404, "NOT_FOUND", "Загрузка не найдена")
    if imp["status"] != "draft":
        raise ApiError(409, "NOT_DRAFT", "Список уже применён или отменён")
    maps = json.loads(imp["mapping"] or "{}")
    if mapping:
        for k, v in mapping.items():
            maps[k] = {f: int(i) for f, i in v.items() if i is not None and str(i) != ""}
    policy = policy or imp["policy"]
    prev = one(con, "SELECT id, committed FROM imports WHERE sha=? AND status='committed'", (imp["sha"],))
    parsed, plan = plan_with_gate(con, imp["filename"], imp["raw"], maps, policy, dup=prev)
    con.execute("UPDATE imports SET plan=?, summary=?, mapping=?, policy=?, arrival_date=? WHERE id=?",
                (json.dumps(plan, ensure_ascii=False), json.dumps(plan["summary"], ensure_ascii=False),
                 json.dumps(maps), policy, plan["summary"]["arrival_date"], imp_id))
    return import_view(one(con, "SELECT * FROM imports WHERE id=?", (imp_id,)), parsed)


def commit_import(con, user, imp_id):
    with COMMIT_LOCK:
        imp = one(con, "SELECT * FROM imports WHERE id=?", (imp_id,))
        if not imp:
            raise ApiError(404, "NOT_FOUND", "Загрузка не найдена")
        if imp["status"] == "committed":
            raise ApiError(409, "ALREADY_COMMITTED", f"Список уже применён {imp['committed']}")
        if imp["status"] != "draft":
            raise ApiError(409, "NOT_DRAFT", "Список отменён")
        dup = one(con, "SELECT id, committed FROM imports WHERE sha=? AND status='committed'", (imp["sha"],))
        if dup:
            raise ApiError(409, "DUPLICATE_FILE", f"Этот файл уже применён {dup['committed'][:16].replace('T', ' ')}. "
                           "Повторное применение удвоило бы проживания")
        parsed = parse_workbook(imp["raw"], imp["filename"], json.loads(imp["mapping"] or "{}"))
        stored = json.loads(imp["plan"])
        con.execute("BEGIN IMMEDIATE")
        try:
            _, fresh = plan_with_gate(con, imp["filename"], imp["raw"], json.loads(imp["mapping"] or "{}"), imp["policy"])
            if plan_signature(fresh) != plan_signature(stored):
                con.execute("UPDATE imports SET plan=?, summary=? WHERE id=?",
                            (json.dumps(fresh, ensure_ascii=False), json.dumps(fresh["summary"], ensure_ascii=False), imp_id))
                con.execute("COMMIT")
                raise ApiError(409, "PLAN_STALE", "Фонд изменился после расчёта. План пересчитан, проверьте его ещё раз",
                               {"import": import_view(one(con, "SELECT * FROM imports WHERE id=?", (imp_id,)), parsed)})
            broken = [c for c in fresh["checks"] if c["count"]]
            if broken:
                con.execute("ROLLBACK")
                raise ApiError(409, "RULES_VIOLATED", "План нарушает правила расселения и не применён: "
                               + "; ".join(f"{c['label']}: {c['count']}" for c in broken))
            ts = now_ts().isoformat()
            src = f"список {imp['filename']}"
            for d in fresh["departures"]:
                if d["status"] == "departure":
                    con.execute("UPDATE stays SET end=? WHERE id=?", (d["end"], d["stay_id"]))
            for a in fresh["arrivals"]:
                if a["status"] != "placed":
                    continue
                if not one(con, "SELECT tab FROM employees WHERE tab=?", (a["tab"],)):
                    con.execute("INSERT INTO employees(tab,fio,sex,dept,position,category,camp,shift,grp,partner,is_new,source) "
                                "VALUES(?,?,?,?,?,NULL,?,?,NULL,NULL,1,?)",
                                (a["tab"], a["fio"], a["sex"], a.get("dept"), a.get("position"), a["camp"], a["shift"], src))
                if a["kind"] in ("auto", "reassigned"):
                    if a["kind"] == "reassigned":
                        con.execute("UPDATE beds SET a1=NULL WHERE a1=?", (a["tab"],))
                        con.execute("UPDATE beds SET a2=NULL WHERE a2=?", (a["tab"],))
                    b = one(con, "SELECT * FROM beds WHERE id=?", (a["bed"],))
                    col = "a1" if not b["a1"] else "a2"
                    con.execute(f"UPDATE beds SET {col}=? WHERE id=?", (a["tab"], a["bed"]))
                # последний рубеж: пересечение интервалов на кровати
                clash = one(con, "SELECT id FROM stays WHERE bed=? AND start<? AND ?<end", (a["bed"], a["end"], a["start"]))
                if clash:
                    raise ApiError(409, "BED_CONFLICT", f"Кровать {a['bed']} занята в даты вахты № {a['tab']}. План отклонён")
                con.execute("INSERT INTO stays(bed,kind,pid,fio,start,end,source) VALUES(?,?,?,?,?,?,?)",
                            (a["bed"], "emp", a["tab"], a["fio"], a["start"], a["end"], src))
            s = fresh["summary"]
            con.execute("UPDATE imports SET status='committed', committed=?, plan=?, summary=? WHERE id=?",
                        (ts, json.dumps(fresh, ensure_ascii=False), json.dumps(s, ensure_ascii=False), imp_id))
            journal(con, user["name"], "Применён список", f"{imp['filename']}: размещено "
                    f"{s['placed_assigned'] + s['placed_auto']}, не размещено {s['unplaced']}, выездов {s['departures']}")
            con.execute("COMMIT")
        except ApiError as e:
            if con.in_transaction:
                con.execute("ROLLBACK")
            raise e
        except Exception:
            if con.in_transaction:
                con.execute("ROLLBACK")
            raise
    return import_view(one(con, "SELECT * FROM imports WHERE id=?", (imp_id,)))


# ───────────────────────────── комнаты ─────────────────────────────

def rooms_view(con, day):
    fund = Fund(con)
    day = iso(day)
    guests = {g["id"]: g for g in rows(con, "SELECT * FROM guests")}
    room_issues = issues_by_obj(con, "room")
    open_req = {}
    for r in rows(con, "SELECT room, priority FROM requests WHERE status NOT IN ('closed','rejected')"):
        x = open_req.setdefault(r["room"], {"open": 0, "critical": 0})
        x["open"] += 1
        x["critical"] += r["priority"] == "critical"
    out = []
    for rid, room in fund.rooms.items():
        beds = []
        occupied = 0
        for bid in fund.room_beds.get(rid, []):
            b = fund.beds[bid]
            occ = fund.occupant(bid, day)
            occ_view = None
            if occ:
                occupied += 1
                if occ["kind"] == "emp":
                    e = fund.emp.get(occ["pid"], {})
                    occ_view = {"kind": "emp", "tab": occ["pid"], "fio": occ["fio"], "shift": e.get("shift"),
                                "dept": e.get("dept"), "position": e.get("position"), "start": occ["start"],
                                "end": occ["end"], "stay_id": occ["id"], "is_new": bool(e.get("is_new"))}
                else:
                    g = guests.get(occ["pid"], {})
                    occ_view = {"kind": "guest", "tab": occ["pid"], "fio": occ["fio"], "org": g.get("org"),
                                "start": occ["start"], "end": occ["end"], "stay_id": occ["id"]}
            assigned = []
            for t in fund.assigned(bid):
                e = fund.emp.get(t, {})
                assigned.append({"tab": t, "fio": e.get("fio"), "shift": e.get("shift"), "grp": e.get("grp")})
            nxt = None
            future = sorted([s for s in fund.by_bed.get(bid, []) if s["start"] > day], key=lambda s: s["start"])
            if future:
                nxt = {"pid": future[0]["pid"], "fio": future[0]["fio"], "start": future[0]["start"]}
            beds.append({"id": bid, "assigned": assigned, "occupant": occ_view, "next": nxt})
        shifts = sorted(fund.room_shift(rid))
        out.append({**{k: room[k] for k in ("id", "building", "camp", "floor", "beds", "women", "status", "status_note")},
                    "shift": shifts[0] if len(shifts) == 1 else ("Смешанная" if shifts else None),
                    "occupied": occupied, "free": room["beds"] - occupied, "bed_list": beds,
                    "violation": room["status"] == "repair" and occupied > 0,
                    "issue": obj_summary(room_issues.get(rid, [])),
                    "requests": open_req.get(rid, {"open": 0, "critical": 0})})
    out.sort(key=lambda r: (r["camp"] != CAMP_P, r["building"], r["floor"], r["id"]))
    return out


def set_room_status(con, user, room_id, status, note, confirm=False):
    """Совместимость: «Закрыть на ремонт» создаёт запись о ремонте, «Вернуть в работу» подтверждает доступность."""
    if status not in ("work", "repair"):
        raise ApiError(400, "BAD_STATUS", "Статус: work или repair")
    room = one(con, "SELECT * FROM rooms WHERE id=?", (room_id,))
    if not room:
        raise ApiError(404, "NOT_FOUND", "Комната не найдена")
    if status == "repair":
        residents = room_residents(con, room_id)
        create_issue(con, user, {"obj_kind": "room", "obj_id": room_id, "title": (note or "").strip() or "Ремонт комнаты",
                                 "impact": "repair", "confirm": confirm})
        return {"ok": True, "to_relocate": residents}
    act = rows(con, "SELECT * FROM issues WHERE obj_kind='room' AND obj_id=? AND state IN ('open','works','finished')",
               (room_id,))
    busy = [i for i in act if i["state"] != "finished" and i["impact"] != "attention"]
    if busy:
        raise ApiError(409, "REPAIR_IN_PROGRESS", "В комнате ещё идут работы: " + "; ".join(i["title"] for i in busy)
                       + ". Дождитесь завершения от мастера или отмените ремонт", {"issues": [i["id"] for i in busy]})
    for i in act:
        if i["state"] == "finished":
            issue_action(con, user, i["id"], {"action": "confirm", "comment": note or ""})
    return {"ok": True, "to_relocate": []}


def move_candidates(con, stay_id):
    fund = Fund(con)
    stay = next((s for s in fund.stays if s["id"] == stay_id), None)
    if not stay or stay["kind"] != "emp":
        raise ApiError(404, "NOT_FOUND", "Проживание сотрудника не найдено")
    e = fund.emp.get(stay["pid"])
    start = max(stay["start"], iso(TODAY))
    person = {**e}
    mate = [t for t in fund.assigned(stay["bed"]) if t != e["tab"]]
    ignore = (e["tab"],) + tuple(mate)
    out = []
    for bid, b in fund.beds.items():
        if b["camp"] != e["camp"] or bid == stay["bed"]:
            continue
        code, info = check_bed(fund, bid, person, start, stay["end"], "soft", allow_pairing=False)
        if code == "reserved" and set(fund.assigned(bid)) <= set(ignore):
            code = None
        soft = []
        if not code and info and not info.get("in_pref", True):
            soft.append("корпус другой службы (Приложение 1)")
        out.append({"bed": bid, "room": b["room"], "building": b["building"], "ok": code is None,
                    "reason": RULE_LABELS.get(code) if code else None, "soft": soft})
    out.sort(key=lambda x: (not x["ok"], bool(x["soft"]), x["bed"]))
    return {"stay": stay, "person": e, "mate": mate, "candidates": out}


def move_person(con, user, stay_id, bed_id, reason, with_mate=True, accept_soft=False):
    if not (reason or "").strip():
        raise ApiError(400, "REASON_REQUIRED", "Укажите причину переселения для журнала")
    with COMMIT_LOCK:
        con.execute("BEGIN IMMEDIATE")
        try:
            data = move_candidates(con, stay_id)
            cand = next((c for c in data["candidates"] if c["bed"] == bed_id), None)
            if not cand:
                raise ApiError(400, "BAD_BED", "Кровать не найдена в лагере сотрудника")
            if not cand["ok"]:
                raise ApiError(409, "RULE_VIOLATION", f"Нельзя: {cand['reason']}. Жёсткие правила не обходятся вручную")
            if cand["soft"] and not accept_soft:
                raise ApiError(409, "SOFT_RULE", "Нарушено мягкое правило: " + "; ".join(cand["soft"]) +
                               ". Подтвердите, если решение осознанное")
            stay, e = data["stay"], data["person"]
            old_bed = stay["bed"]
            con.execute("UPDATE stays SET bed=? WHERE id=?", (bed_id, stay_id))
            con.execute("UPDATE beds SET a1=NULL WHERE a1=?", (e["tab"],))
            con.execute("UPDATE beds SET a2=NULL WHERE a2=?", (e["tab"],))
            b = one(con, "SELECT * FROM beds WHERE id=?", (bed_id,))
            con.execute(f"UPDATE beds SET {'a1' if not b['a1'] else 'a2'}=? WHERE id=?", (e["tab"], bed_id))
            moved_mate = None
            if with_mate and data["mate"]:
                m = data["mate"][0]
                con.execute("UPDATE beds SET a1=NULL WHERE a1=?", (m,))
                con.execute("UPDATE beds SET a2=NULL WHERE a2=?", (m,))
                b = one(con, "SELECT * FROM beds WHERE id=?", (bed_id,))
                con.execute(f"UPDATE beds SET {'a1' if not b['a1'] else 'a2'}=? WHERE id=?", (m, bed_id))
                con.execute("UPDATE stays SET bed=? WHERE pid=? AND bed=? AND start>=?", (bed_id, m, old_bed, iso(TODAY)))
                moved_mate = m
            journal(con, user["name"], "Переселение", f"№ {e['tab']} {e['fio']}: {old_bed} → {bed_id}"
                    + (f", вместе со сменщиком № {moved_mate}" if moved_mate else "") + f". Причина: {reason}")
            con.execute("COMMIT")
        except Exception:
            if con.in_transaction:
                con.execute("ROLLBACK")
            raise
    return {"ok": True, "from": old_bed, "to": bed_id, "mate": moved_mate}


# ───────────────────────────── спорт ─────────────────────────────

def shift_conflict(shift, start, end):
    def m(t):
        h, mi = t.split(":")
        return int(h) * 60 + int(mi)
    s, e = m(start), m(end)
    if shift == "Дневная":
        return s < 20 * 60 and 8 * 60 < e
    if shift == "Ночная":
        return s < 8 * 60 or e > 20 * 60
    return False


def on_site(con, tab, day):
    return one(con, "SELECT s.*, b.camp FROM stays s JOIN beds b ON b.id=s.bed WHERE s.pid=? AND s.start<=? AND ?<s.end",
               (tab, day, day))


def sessions_view(con, user, camp=None, date_from=None, date_to=None, facility_id=None):
    q = ("SELECT s.*, f.name facility, f.camp, f.instructor FROM sessions s JOIN facilities f ON f.id=s.facility_id "
         "WHERE s.date BETWEEN ? AND ?")
    args = [date_from or iso(TODAY), date_to or iso(TODAY + dt.timedelta(days=6))]
    if camp:
        q += " AND f.camp=?"
        args.append(camp)
    if facility_id:
        q += " AND f.id=?"
        args.append(facility_id)
    q += " ORDER BY s.date, s.start, f.name"
    out = rows(con, q, args)
    mine = {}
    emp = None
    if user["role"] == "worker":
        mine = {b["session_id"]: b for b in rows(con, "SELECT * FROM bookings WHERE tab=? AND status='booked'", (user["tab"],))}
        emp = one(con, "SELECT * FROM employees WHERE tab=?", (user["tab"],))
    now = now_ts()
    fac_issues = issues_by_obj(con, "facility")
    for s in out:
        s["facility_state"] = obj_summary(fac_issues.get(str(s["facility_id"]), []))
        s["free"] = s["capacity"] - s["booked"]
        s["past"] = dt.datetime.fromisoformat(f"{s['date']}T{s['start']}") <= now
        if emp:
            s["mine"] = s["id"] in mine
            s["shift_conflict"] = shift_conflict(emp["shift"], s["start"], s["end"])
            s["on_site"] = bool(on_site(con, user["tab"], s["date"]))
    return out


def book(con, user, session_id):
    tab = user["tab"]
    s = one(con, "SELECT s.*, f.camp, f.name facility FROM sessions s JOIN facilities f ON f.id=s.facility_id WHERE s.id=?",
            (session_id,))
    if not s:
        raise ApiError(404, "NOT_FOUND", "Занятие не найдено")
    if dt.datetime.fromisoformat(f"{s['date']}T{s['start']}") <= now_ts():
        raise ApiError(409, "SESSION_STARTED", "Занятие уже началось или прошло")
    fs = obj_summary(issues_by_obj(con, "facility").get(str(s["facility_id"]), []))
    if fs and fs["blocking"]:
        raise ApiError(409, "FACILITY_CLOSED", f"«{s['facility']}»: {fs['label'].lower()}. {fs['title']}. "
                       + (f"Ожидаемое завершение {_fmt(fs['eta'])}" if fs["eta"] else "Срок завершения не определён"))
    stay = on_site(con, tab, s["date"])
    if not stay:
        raise ApiError(409, "NOT_ON_SITE", "В эту дату вы не на вахте. Запись доступна только на дни проживания в лагере")
    if stay["camp"] != s["camp"]:
        raise ApiError(403, "OTHER_CAMP", f"Занятие в «{camp_label(s['camp'])}», а вы живёте в «{camp_label(stay['camp'])}»")
    con.execute("BEGIN IMMEDIATE")
    try:
        existing = one(con, "SELECT * FROM bookings WHERE session_id=? AND tab=?", (session_id, tab))
        if existing and existing["status"] == "booked":
            con.execute("COMMIT")
            return {"ok": True, "already": True, "session": _session(con, session_id)}
        clash = one(con, "SELECT s2.date, s2.start, f.name FROM bookings b JOIN sessions s2 ON s2.id=b.session_id "
                         "JOIN facilities f ON f.id=s2.facility_id WHERE b.tab=? AND b.status='booked' AND s2.date=? "
                         "AND s2.start<? AND ?<s2.end", (tab, s["date"], s["end"], s["start"]))
        if clash:
            raise ApiError(409, "TIME_CONFLICT", f"В это время у вас уже есть запись: {clash['name']}, {clash['start']}")
        # атомарно: место списывается, только если оно есть. Перебор невозможен, в таблице ещё и CHECK
        cur = con.execute("UPDATE sessions SET booked=booked+1 WHERE id=? AND booked<capacity", (session_id,))
        if cur.rowcount == 0:
            raise ApiError(409, "FULL", "Мест нет: последнее место только что заняли. Выберите другое время")
        ts = now_ts().isoformat()
        if existing:
            con.execute("UPDATE bookings SET status='booked', attended=NULL, updated=? WHERE id=?", (ts, existing["id"]))
        else:
            con.execute("INSERT INTO bookings(session_id,tab,status,created,updated) VALUES(?,?,'booked',?,?)",
                        (session_id, tab, ts, ts))
        con.execute("COMMIT")
    except Exception:
        if con.in_transaction:
            con.execute("ROLLBACK")
        raise
    return {"ok": True, "session": _session(con, session_id)}


def cancel_booking(con, user, session_id, tab=None):
    tab = tab or user["tab"]
    con.execute("BEGIN IMMEDIATE")
    try:
        b = one(con, "SELECT * FROM bookings WHERE session_id=? AND tab=? AND status='booked'", (session_id, tab))
        if not b:
            con.execute("COMMIT")
            return {"ok": True, "already": True, "session": _session(con, session_id)}
        s = one(con, "SELECT * FROM sessions WHERE id=?", (session_id,))
        if dt.datetime.fromisoformat(f"{s['date']}T{s['start']}") <= now_ts() and user["role"] == "worker":
            raise ApiError(409, "SESSION_STARTED", "Занятие уже началось, отменить запись нельзя")
        con.execute("UPDATE bookings SET status='cancelled', updated=? WHERE id=?", (now_ts().isoformat(), b["id"]))
        con.execute("UPDATE sessions SET booked=booked-1 WHERE id=? AND booked>0", (session_id,))
        con.execute("COMMIT")
    except Exception:
        if con.in_transaction:
            con.execute("ROLLBACK")
        raise
    return {"ok": True, "session": _session(con, session_id)}


def _session(con, sid):
    s = one(con, "SELECT s.*, f.name facility, f.camp FROM sessions s JOIN facilities f ON f.id=s.facility_id WHERE s.id=?", (sid,))
    s["free"] = s["capacity"] - s["booked"]
    return s


def roster(con, session_id):
    s = _session(con, session_id)
    people = rows(con, "SELECT b.id booking_id, b.tab, b.attended, b.created, e.fio, e.shift, e.dept, e.position "
                       "FROM bookings b LEFT JOIN employees e ON e.tab=b.tab WHERE b.session_id=? AND b.status='booked' "
                       "ORDER BY e.fio", (session_id,))
    return {"session": s, "people": people}


def instructor_facilities(con, user):
    if user["role"] != "instructor":
        return None
    return [f["id"] for f in rows(con, "SELECT id FROM facilities WHERE instructor=?", (user["name"],))]


def set_attendance(con, user, booking_id, attended):
    b = one(con, "SELECT b.*, s.facility_id, s.date, s.start FROM bookings b JOIN sessions s ON s.id=b.session_id WHERE b.id=?",
            (booking_id,))
    if not b:
        raise ApiError(404, "NOT_FOUND", "Запись не найдена")
    allowed = instructor_facilities(con, user)
    if allowed is not None and b["facility_id"] not in allowed:
        raise ApiError(403, "FORBIDDEN", "Это занятие ведёт другой инструктор")
    if b["date"] > iso(TODAY):
        raise ApiError(409, "FUTURE", "Явку можно отметить в день занятия")
    con.execute("UPDATE bookings SET attended=?, updated=? WHERE id=?",
                (None if attended is None else int(bool(attended)), now_ts().isoformat(), booking_id))
    return {"ok": True}


DEVICE_KEY = os.environ.get("ALTYN_DEVICE_KEY", "altyn-demo-device")


def device_pass(con, key, body):
    """Проход человека через терминал «Взгляд»: ставит отметку посещения по записи на сегодня. Ключ устройства передаётся в заголовке X-Device-Key."""
    if not hmac.compare_digest(str(key or ""), DEVICE_KEY):
        raise ApiError(401, "DEVICE_KEY", "Неверный ключ устройства")
    tab = str(body.get("tab", "")).strip()
    e = one(con, "SELECT * FROM employees WHERE tab=?", (tab,))
    if not e:
        raise ApiError(404, "NO_EMPLOYEE", f"Табельный № «{tab}» не найден")
    name = str(body.get("facility") or "")
    f = one(con, "SELECT * FROM facilities WHERE name=? AND camp=?", (name, body.get("camp") or e["camp"]))
    if not f:
        raise ApiError(404, "NO_FACILITY", f"Объект «{name}» не найден")
    now = now_ts()
    cand = rows(con, "SELECT b.id, b.attended, s.id sid, s.start, s.end FROM bookings b JOIN sessions s ON s.id=b.session_id "
                     "WHERE b.tab=? AND b.status='booked' AND s.facility_id=? AND s.date=?", (tab, f["id"], iso(TODAY)))
    cand.sort(key=lambda c: abs((dt.datetime.fromisoformat(f"{iso(TODAY)}T{c['start']}") - now).total_seconds()))
    if cand:
        c = cand[0]
        con.execute("UPDATE bookings SET attended=1, updated=? WHERE id=?", (now.isoformat(), c["id"]))
        journal(con, "Терминал «Взгляд»", "Проход по взгляду", f"{e['fio']}, {name} {c['start']}–{c['end']}: явка отмечена")
        return {"result": "attended", "fio": e["fio"], "tab": tab, "facility": name, "start": c["start"], "end": c["end"],
                "already": c["attended"] == 1}
    journal(con, "Терминал «Взгляд»", "Проход без записи", f"{e['fio']}, {name}: записи на сегодня нет")
    return {"result": "no_booking", "fio": e["fio"], "tab": tab, "facility": name}


def walk_in(con, user, session_id, tab):
    s = _session(con, session_id)
    allowed = instructor_facilities(con, user)
    if allowed is not None and s["facility_id"] not in allowed:
        raise ApiError(403, "FORBIDDEN", "Это занятие ведёт другой инструктор")
    e = one(con, "SELECT * FROM employees WHERE tab=?", (tab,))
    if not e:
        raise ApiError(404, "NO_EMPLOYEE", f"Сотрудник № {tab} не найден")
    stay = on_site(con, tab, s["date"])
    if not stay or stay["camp"] != s["camp"]:
        raise ApiError(409, "NOT_ON_SITE", f"№ {tab} в эту дату не проживает в «{camp_label(s['camp'])}»")
    con.execute("BEGIN IMMEDIATE")
    try:
        existing = one(con, "SELECT * FROM bookings WHERE session_id=? AND tab=?", (session_id, tab))
        if existing and existing["status"] == "booked":
            con.execute("COMMIT")
            return {"ok": True, "already": True}
        cur = con.execute("UPDATE sessions SET booked=booked+1 WHERE id=? AND booked<capacity", (session_id,))
        if cur.rowcount == 0:
            raise ApiError(409, "FULL", "Мест нет, зал заполнен")
        ts = now_ts().isoformat()
        if existing:
            con.execute("UPDATE bookings SET status='booked', updated=? WHERE id=?", (ts, existing["id"]))
        else:
            con.execute("INSERT INTO bookings(session_id,tab,status,created,updated) VALUES(?,?,'booked',?,?)",
                        (session_id, tab, ts, ts))
        con.execute("COMMIT")
    except Exception:
        if con.in_transaction:
            con.execute("ROLLBACK")
        raise
    return {"ok": True}


def sport_stats(con, user, camp=None):
    allowed = instructor_facilities(con, user)
    q = ("SELECT f.id, f.name, f.camp, f.capacity, f.instructor, count(s.id) sessions, coalesce(sum(s.capacity),0) cap, "
         "coalesce(sum(s.booked),0) booked FROM facilities f LEFT JOIN sessions s ON s.facility_id=f.id "
         "AND s.date BETWEEN ? AND ? GROUP BY f.id ORDER BY f.camp, f.name")
    week = rows(con, q, (iso(TODAY), iso(TODAY + dt.timedelta(days=6))))
    att = {r["facility_id"]: r for r in rows(con,
           "SELECT s.facility_id, count(b.id) marked, sum(b.attended=1) came, sum(b.attended=0) missed "
           "FROM bookings b JOIN sessions s ON s.id=b.session_id WHERE b.status='booked' AND b.attended IS NOT NULL "
           "GROUP BY s.facility_id")}
    for f in week:
        a = att.get(f["id"], {})
        f["marked"], f["came"], f["missed"] = a.get("marked", 0), a.get("came", 0) or 0, a.get("missed", 0) or 0
    if allowed is not None:
        week = [f for f in week if f["id"] in allowed]
    if camp:
        week = [f for f in week if f["camp"] == camp]
    by_day = rows(con, "SELECT s.date, sum(s.capacity) cap, sum(s.booked) booked FROM sessions s "
                       "JOIN facilities f ON f.id=s.facility_id WHERE s.date BETWEEN ? AND ?"
                  + (" AND f.camp=?" if camp else "") + " GROUP BY s.date ORDER BY s.date",
                  (iso(TODAY), iso(TODAY + dt.timedelta(days=6))) + ((camp,) if camp else ()))
    return {"facilities": week, "by_day": by_day}


# ───────────────────────────── заявки ─────────────────────────────

def req_event(con, rid, actor, kind, text):
    con.execute("INSERT INTO request_events(request_id,ts,actor,kind,text) VALUES(?,?,?,?,?)",
                (rid, now_ts().isoformat(), actor, kind, text))


def list_requests(con, user, args):
    q = "SELECT r.*, rm.building, rm.camp FROM requests r LEFT JOIN rooms rm ON rm.id=r.room WHERE 1=1"
    a = []
    if user["role"] == "worker":
        q += " AND r.author_tab=?"
        a.append(user["tab"])
    elif user["role"] == "master" and args.get("scope") != "all":
        q += " AND (r.assignee_tab=? OR r.status='new')"
        a.append(user["tab"])
    if args.get("status"):
        q += " AND r.status IN (%s)" % ",".join("?" * len(args["status"].split(",")))
        a += args["status"].split(",")
    if args.get("camp"):
        q += " AND rm.camp=?"
        a.append(args["camp"])
    if args.get("room"):
        q += " AND r.room=?"
        a.append(args["room"])
    q += (" ORDER BY CASE r.status WHEN 'new' THEN 0 WHEN 'assigned' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'done' THEN 3 "
          "ELSE 4 END, CASE r.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, r.due")
    out = rows(con, q, a)
    now = now_ts().isoformat()
    for r in out:
        r["overdue"] = r["status"] not in ("done", "closed", "rejected") and r["due"] and r["due"] < now
    return out


def get_request(con, user, rid):
    r = one(con, "SELECT r.*, rm.building, rm.camp FROM requests r LEFT JOIN rooms rm ON rm.id=r.room WHERE r.id=?", (rid,))
    if not r:
        raise ApiError(404, "NOT_FOUND", "Заявка не найдена")
    if user["role"] == "worker" and r["author_tab"] != user["tab"]:
        raise ApiError(403, "FORBIDDEN", "Это заявка другого сотрудника")
    r["events"] = rows(con, "SELECT * FROM request_events WHERE request_id=? ORDER BY id", (rid,))
    r["issues"] = [issue_view(con, i) for i in rows(con, "SELECT * FROM issues WHERE request_id=? ORDER BY id", (rid,))]
    if r["room"]:
        r["room_state"] = obj_summary(issues_by_obj(con, "room").get(r["room"], []))
    r["overdue"] = r["status"] not in ("done", "closed", "rejected") and r["due"] and r["due"] < now_ts().isoformat()
    return r


def create_request(con, user, body):
    room = (body.get("room") or "").strip()
    if user["role"] == "worker":
        st = on_site(con, user["tab"], iso(TODAY))
        if not st:
            raise ApiError(409, "NOT_ON_SITE", "Заявку подаёт проживающий сотрудник. Сейчас вы не на вахте")
        room = one(con, "SELECT room FROM beds WHERE id=?", (st["bed"],))["room"]
    if not one(con, "SELECT id FROM rooms WHERE id=?", (room,)):
        raise ApiError(400, "BAD_ROOM", f"Комната «{room}» не найдена")
    cat = body.get("category")
    pr = body.get("priority") or "normal"
    title = (body.get("title") or "").strip()
    if cat not in REQUEST_CATEGORIES:
        raise ApiError(400, "BAD_CATEGORY", "Выберите категорию")
    if pr not in PRIORITIES:
        raise ApiError(400, "BAD_PRIORITY", "Неизвестный приоритет")
    if len(title) < 3:
        raise ApiError(400, "TITLE_REQUIRED", "Опишите проблему в нескольких словах")
    ts = now_ts()
    due = (ts + dt.timedelta(hours=PRIORITIES[pr][1])).isoformat()
    con.execute("BEGIN")
    cur = con.execute("INSERT INTO requests(room,category,priority,title,descr,author_tab,author_name,author_role,status,"
                      "created,updated,due) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                      (room, cat, pr, title, (body.get("descr") or "").strip(), user.get("tab"), user["name"],
                       user["role"], "new", ts.isoformat(), ts.isoformat(), due))
    rid = cur.lastrowid
    req_event(con, rid, user["name"], "created", f"Заявка создана. Приоритет: {PRIORITIES[pr][0].lower()}, "
              f"срок до {due[:16].replace('T', ' ')}")
    con.execute("COMMIT")
    return get_request(con, user, rid)


TRANSITIONS = {  # действие: (из статусов, в статус, роли)
    "assign": (("new", "assigned", "in_progress"), "assigned", ("commandant",)),
    "take": (("new", "assigned"), "in_progress", ("master",)),
    "start": (("assigned",), "in_progress", ("master",)),
    "done": (("in_progress",), "done", ("master",)),
    "confirm": (("done",), "closed", ("commandant", "worker")),
    "reopen": (("done",), "in_progress", ("commandant", "worker")),
    "reject": (("new", "assigned"), "rejected", ("commandant",)),
}


def request_action(con, user, rid, body):
    r = get_request(con, user, rid)
    act = body.get("action")
    text = (body.get("comment") or "").strip()
    if act == "comment":
        if not text:
            raise ApiError(400, "EMPTY", "Пустой комментарий")
        con.execute("BEGIN")
        req_event(con, rid, user["name"], "comment", text)
        con.execute("UPDATE requests SET updated=? WHERE id=?", (now_ts().isoformat(), rid))
        con.execute("COMMIT")
        return get_request(con, user, rid)
    if act not in TRANSITIONS:
        raise ApiError(400, "BAD_ACTION", "Неизвестное действие")
    frm, to, roles = TRANSITIONS[act]
    if user["role"] not in roles:
        raise ApiError(403, "FORBIDDEN", "Это действие недоступно для вашей роли")
    if r["status"] not in frm:
        raise ApiError(409, "BAD_STATE", f"Заявка уже в статусе «{REQ_STATUS[r['status']]}». Действие уже неактуально. "
                       "Обновите карточку")
    if act in ("done", "reopen", "reject") and not text:
        raise ApiError(400, "COMMENT_REQUIRED", "Добавьте комментарий: что сделано или почему")
    if user["role"] == "master" and act in ("start", "done") and r["assignee_tab"] != user["tab"]:
        raise ApiError(403, "NOT_ASSIGNEE", "Заявка назначена другому мастеру")
    if user["role"] == "worker" and r["author_tab"] != user["tab"]:
        raise ApiError(403, "FORBIDDEN", "Подтвердить может автор заявки или комендант")
    con.execute("BEGIN IMMEDIATE")
    sets, args = ["status=?", "updated=?"], [to, now_ts().isoformat()]
    msg = {"assign": "Назначена", "take": "Мастер взял в работу", "start": "Работа начата", "done": "Выполнена",
           "confirm": "Выполнение подтверждено, заявка закрыта", "reopen": "Возвращена в работу",
           "reject": "Отклонена"}[act]
    if act == "assign":
        m = one(con, "SELECT * FROM employees WHERE tab=? AND dept='Ремонтная служба'", (body.get("assignee"),))
        if not m:
            con.execute("ROLLBACK")
            raise ApiError(400, "BAD_ASSIGNEE", "Выберите мастера ремонтной службы")
        sets += ["assignee_tab=?", "assignee_name=?"]
        args += [m["tab"], m["fio"]]
        msg += f": {m['fio']} (№ {m['tab']})"
    if act == "take":
        sets += ["assignee_tab=?", "assignee_name=?"]
        args += [user["tab"], user["name"]]
    con.execute(f"UPDATE requests SET {', '.join(sets)} WHERE id=?", args + [rid])
    req_event(con, rid, user["name"], act, msg + (f". {text}" if text else ""))
    sync_issues_from_request(con, one(con, "SELECT * FROM requests WHERE id=?", (rid,)), act, user)
    con.execute("COMMIT")
    return get_request(con, user, rid)


def masters(con):
    return rows(con, "SELECT e.tab, e.fio, e.position, e.shift, b.camp FROM employees e "
                     "JOIN stays s ON s.pid=e.tab AND s.start<=? AND ?<s.end JOIN beds b ON b.id=s.bed "
                     "WHERE e.dept='Ремонтная служба' AND e.position!='Токарь' ORDER BY e.position, e.fio",
                (iso(TODAY), iso(TODAY)))


# ───────────────────────────── ремонты и неполадки ─────────────────────────────
# Техническое состояние объекта (комнаты или спортобъекта) отделено от заявки:
#   заявка говорит, что делает мастер; неисправность говорит, можно ли пользоваться объектом.
# Итоговая доступность объекта считается по всем его активным неисправностям.

ISSUE_IMPACT = {"attention": "Пользоваться можно", "repair": "Идёт ремонт", "closed": "Пользоваться запрещено"}
ISSUE_STATE = {"open": "Обнаружена", "works": "Идут работы", "finished": "Работы завершены",
               "resolved": "Устранена", "cancelled": "Отменена"}
AVAIL = {  # код: (подпись, закрыт ли объект)
    "ok": ("Доступно", False),
    "attention": ("Требует внимания", False),
    "repair": ("Ремонт", True),
    "closed": ("Недоступно", True),
    "finished": ("Ремонт завершён", True),
}
ACTIVE_STATES = ("open", "works", "finished")
ISSUE_WRITE = ("master", "commandant")


def issue_avail(i):
    """Вклад одной активной неисправности в доступность объекта."""
    if i["state"] == "finished":
        return "finished"
    return {"attention": "attention", "repair": "repair", "closed": "closed"}[i["impact"]]


def object_avail(issues):
    codes = {issue_avail(i) for i in issues if i["state"] in ACTIVE_STATES}
    for c in ("closed", "repair", "finished", "attention"):
        if c in codes:
            return c
    return "ok"


def active_issues(con, kind=None):
    q = "SELECT * FROM issues WHERE state IN ('open','works','finished')"
    a = []
    if kind:
        q += " AND obj_kind=?"
        a.append(kind)
    return rows(con, q + " ORDER BY critical DESC, id", a)


def issues_by_obj(con, kind):
    out = {}
    for i in active_issues(con, kind):
        out.setdefault(i["obj_id"], []).append(i)
    return out


def obj_summary(issues):
    """Короткая сводка для плитки, строки списка и сеанса спорта."""
    if not issues:
        return None
    code = object_avail(issues)
    top = sorted(issues, key=lambda i: ({"closed": 0, "repair": 1, "finished": 2, "attention": 3}[issue_avail(i)],
                                        -i["critical"], i["id"]))[0]
    etas = [i["eta"] for i in issues if i["eta"] and i["state"] in ("open", "works") and i["impact"] != "attention"]
    return {"avail": code, "label": AVAIL[code][0], "blocking": AVAIL[code][1], "title": top["title"],
            "eta": max(etas) if etas else None, "count": len(issues), "critical": any(i["critical"] for i in issues),
            "top_id": top["id"]}


def obj_name(con, kind, obj_id):
    if kind == "room":
        r = one(con, "SELECT * FROM rooms WHERE id=?", (obj_id,))
        if not r:
            return None, None
        num = obj_id.split("-", 1)[1] if "-" in obj_id else obj_id
        bn = BUILDING_NAMES.get(r["building"], r["building"])
        return f"Комната {num}, {bn[:1].upper() + bn[1:]} ({r['building']})", r["camp"]
    f = one(con, "SELECT * FROM facilities WHERE id=?", (int(obj_id),)) if str(obj_id).isdigit() else None
    if not f:
        return None, None
    return f["name"], f["camp"]


def issue_event(con, issue, actor, kind, text):
    con.execute("INSERT INTO issue_events(issue_id,ts,actor,kind,text,camp,obj_kind,obj_id) VALUES(?,?,?,?,?,?,?,?)",
                (issue["id"], now_ts().isoformat(), actor, kind, text, issue["camp"], issue["obj_kind"], issue["obj_id"]))


def sync_object(con, kind, obj_id):
    """Переносит итоговую доступность в rooms.status: от него зависят расселение, переселение и проверка плана."""
    if kind != "room":
        return
    iss = rows(con, "SELECT * FROM issues WHERE obj_kind='room' AND obj_id=? AND state IN ('open','works','finished')",
               (obj_id,))
    s = obj_summary(iss)
    status = "repair" if s and s["blocking"] else "work"
    con.execute("UPDATE rooms SET status=?, status_note=? WHERE id=?", (status, s["title"] if s else None, obj_id))


def room_residents(con, room_id):
    return rows(con, "SELECT s.* FROM stays s JOIN beds b ON b.id=s.bed WHERE b.room=? AND s.end>?",
                (room_id, iso(TODAY)))


def _eta(v):
    v = (v or "").strip() if isinstance(v, str) else v
    if not v:
        return None
    try:
        d = dt.date.fromisoformat(str(v)[:10])
    except ValueError:
        raise ApiError(400, "BAD_ETA", "Дата завершения в формате ГГГГ-ММ-ДД")
    if d < TODAY:
        raise ApiError(400, "ETA_PAST", "Планируемая дата завершения не может быть в прошлом")
    return iso(d)


def _fmt(d):
    return f"{d[8:10]}.{d[5:7]}.{d[:4]}" if d else ""


def issue_view(con, i, events=False):
    name, _ = obj_name(con, i["obj_kind"], i["obj_id"])
    i = dict(i)
    i["obj_name"] = name
    i["avail"] = issue_avail(i) if i["state"] in ACTIVE_STATES else ("ok" if i["state"] == "resolved" else None)
    i["overdue"] = bool(i["eta"] and i["state"] in ("open", "works") and i["eta"] < iso(TODAY))
    if i["request_id"]:
        r = one(con, "SELECT id, title, status, assignee_name, created, due FROM requests WHERE id=?", (i["request_id"],))
        i["request"] = r
    if events:
        i["events"] = rows(con, "SELECT * FROM issue_events WHERE issue_id=? ORDER BY id", (i["id"],))
    return i


def list_issues(con, user, args):
    q = "SELECT * FROM issues WHERE 1=1"
    a = []
    scope = args.get("scope", "active")
    if scope == "active":
        q += " AND state IN ('open','works','finished')"
    elif scope == "closed":
        q += " AND state IN ('resolved','cancelled')"
    camp = args.get("camp")
    if user["role"] in ("worker", "instructor"):
        camp = worker_camp(con, user)
    if camp:
        q += " AND camp=?"
        a.append(camp)
    if args.get("room"):
        q += " AND obj_kind='room' AND obj_id=?"
        a.append(args["room"])
    if args.get("facility"):
        q += " AND obj_kind='facility' AND obj_id=?"
        a.append(str(args["facility"]))
    if args.get("request"):
        q += " AND request_id=?"
        a.append(int(args["request"]))
    q += (" ORDER BY CASE state WHEN 'open' THEN 0 WHEN 'works' THEN 0 WHEN 'finished' THEN 1 ELSE 2 END, "
          "CASE impact WHEN 'closed' THEN 0 WHEN 'repair' THEN 1 ELSE 2 END, critical DESC, updated DESC LIMIT 300")
    return [issue_view(con, i) for i in rows(con, q, a)]


def worker_camp(con, user):
    if user["role"] == "worker":
        st = on_site(con, user["tab"], iso(TODAY))
        if st:
            return st["camp"]
    return user.get("camp")


def get_issue(con, user, iid, events=True):
    i = one(con, "SELECT * FROM issues WHERE id=?", (iid,))
    if not i:
        raise ApiError(404, "NOT_FOUND", "Запись о ремонте не найдена")
    return issue_view(con, i, events)


def create_issue(con, user, body):
    if user["role"] not in ISSUE_WRITE:
        raise ApiError(403, "FORBIDDEN", "Отметить ремонт может мастер или комендант")
    kind = body.get("obj_kind") or "room"
    if kind not in ("room", "facility"):
        raise ApiError(400, "BAD_OBJECT", "Объект: комната или спортобъект")
    obj_id = str(body.get("obj_id") or "").strip()
    name, camp = obj_name(con, kind, obj_id)
    if not name:
        raise ApiError(400, "BAD_OBJECT", f"Объект «{obj_id}» не найден")
    title = (body.get("title") or "").strip()
    if len(title) < 3:
        raise ApiError(400, "TITLE_REQUIRED", "Опишите, что неисправно")
    impact = body.get("impact") or "repair"
    if impact not in ISSUE_IMPACT:
        raise ApiError(400, "BAD_IMPACT", "Укажите, можно ли пользоваться объектом")
    eta = _eta(body.get("eta"))
    req_id = body.get("request_id")
    if req_id:
        r = one(con, "SELECT * FROM requests WHERE id=?", (int(req_id),))
        if not r:
            raise ApiError(400, "BAD_REQUEST", "Заявка не найдена")
        if kind != "room" or r["room"] != obj_id:
            raise ApiError(400, "REQUEST_OTHER_ROOM", "Заявка относится к другой комнате")
        req_id = r["id"]
    start = bool(body.get("start")) and user["role"] == "master"
    if kind == "room" and impact != "attention" and not body.get("confirm"):
        res = room_residents(con, obj_id)
        if res:
            raise ApiError(409, "ROOM_OCCUPIED", f"В комнате есть проживающие или будущие заезды. "
                           "После закрытия комнаты их нужно переселить", {"residents": res})
    ts = now_ts().isoformat()
    con.execute("BEGIN IMMEDIATE")
    try:
        cur = con.execute(
            "INSERT INTO issues(obj_kind,obj_id,camp,title,descr,impact,critical,state,request_id,owner_tab,owner_name,"
            "started,eta,created,updated,author) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (kind, obj_id, camp, title, (body.get("descr") or "").strip() or None, impact, 1 if body.get("critical") else 0,
             "works" if start else "open", req_id, user.get("tab") if user["role"] == "master" else None,
             user["name"] if user["role"] == "master" else None, iso(TODAY) if start else None, eta, ts, ts, user["name"]))
        i = one(con, "SELECT * FROM issues WHERE id=?", (cur.lastrowid,))
        parts = [f"{name}: {title}", ISSUE_IMPACT[impact].lower()]
        if i["critical"]:
            parts.append("критично")
        parts.append(f"завершение до {_fmt(eta)}" if eta else "срок завершения не определён")
        issue_event(con, i, user["name"], "created", ". ".join(p[0].upper() + p[1:] for p in parts))
        if start:
            issue_event(con, i, user["name"], "start", "Начат ремонт")
        if req_id:
            req_event(con, req_id, user["name"], "comment", f"Отмечено техническое состояние: {ISSUE_IMPACT[impact].lower()}")
        sync_object(con, kind, obj_id)
        journal(con, user["name"], "Ремонт: отмечен", f"№ {i['id']}, {name}, {ISSUE_IMPACT[impact].lower()}")
        con.execute("COMMIT")
    except Exception:
        if con.in_transaction:
            con.execute("ROLLBACK")
        raise
    return get_issue(con, user, i["id"])


ISSUE_ACTIONS = {  # действие: (из состояний, роли)
    "start": (("open",), ("master",)),
    "update": (("open", "works", "finished"), ("master", "commandant")),
    "finish": (("open", "works"), ("master",)),
    "confirm": (("finished",), ("commandant",)),
    "resume": (("finished",), ("master", "commandant")),
    "cancel": (("open", "works", "finished"), ("master", "commandant")),
    "comment": (("open", "works", "finished", "resolved", "cancelled"), ("master", "commandant")),
}


def issue_action(con, user, iid, body):
    i = one(con, "SELECT * FROM issues WHERE id=?", (iid,))
    if not i:
        raise ApiError(404, "NOT_FOUND", "Запись о ремонте не найдена")
    act = body.get("action")
    if act not in ISSUE_ACTIONS:
        raise ApiError(400, "BAD_ACTION", "Неизвестное действие")
    states, roles = ISSUE_ACTIONS[act]
    if user["role"] not in roles:
        raise ApiError(403, "FORBIDDEN", "Это действие недоступно для вашей роли")
    if i["state"] not in states:
        raise ApiError(409, "BAD_STATE", f"Ремонт уже в состоянии «{ISSUE_STATE[i['state']]}». Обновите карточку")
    if user["role"] == "master" and i["owner_tab"] and i["owner_tab"] != user["tab"] \
            and act in ("update", "finish", "resume", "cancel"):
        raise ApiError(403, "NOT_OWNER", f"Ремонтом занимается {i['owner_name']}")
    text = (body.get("comment") or "").strip()
    if act in ("finish", "cancel", "comment") and not text:
        raise ApiError(400, "COMMENT_REQUIRED", "Добавьте комментарий")
    name, _ = obj_name(con, i["obj_kind"], i["obj_id"])
    con.execute("BEGIN IMMEDIATE")
    try:
        sets, events = {}, []
        if act == "start":
            sets = {"state": "works", "started": iso(TODAY), "owner_tab": user["tab"], "owner_name": user["name"]}
            events.append(("start", "Начат ремонт"))
        elif act == "update":
            if "eta" in body:
                eta = _eta(body.get("eta"))
                if eta != i["eta"]:
                    sets["eta"] = eta
                    if not eta:
                        events.append(("eta", "Срок завершения снят: пока не определён"))
                    elif i["eta"]:
                        events.append(("eta", f"Срок завершения перенесён: {_fmt(i['eta'])} → {_fmt(eta)}"))
                    else:
                        events.append(("eta", f"Установлен срок завершения: {_fmt(eta)}"))
            if body.get("impact") and body["impact"] != i["impact"]:
                if body["impact"] not in ISSUE_IMPACT:
                    raise ApiError(400, "BAD_IMPACT", "Неизвестное состояние")
                if i["obj_kind"] == "room" and body["impact"] != "attention" and i["impact"] == "attention" \
                        and room_residents(con, i["obj_id"]) and not body.get("confirm"):
                    con.execute("ROLLBACK")
                    raise ApiError(409, "ROOM_OCCUPIED", "В комнате есть проживающие. После закрытия их нужно переселить",
                                   {"residents": room_residents(con, i["obj_id"])})
                sets["impact"] = body["impact"]
                events.append(("impact", {"closed": "Объект стал недоступен: пользоваться запрещено",
                                          "repair": "Идёт ремонт, объект закрыт для заселения и записи",
                                          "attention": "Пользоваться снова можно, неисправность пока не устранена"}[body["impact"]]))
            if "critical" in body and bool(body["critical"]) != bool(i["critical"]):
                sets["critical"] = 1 if body["critical"] else 0
                events.append(("critical", "Отмечено как критичное" if body["critical"] else "Снята отметка «критично»"))
            if user["role"] == "master" and not i["owner_tab"]:
                sets.update(owner_tab=user["tab"], owner_name=user["name"])
            if not events:
                con.execute("ROLLBACK")
                return get_issue(con, user, iid)
        elif act == "finish":
            if i["impact"] == "attention":
                sets = {"state": "resolved", "closed": now_ts().isoformat()}
                events.append(("resolved", f"Неисправность устранена. {text}"))
            else:
                sets = {"state": "finished"}
                events.append(("finish", f"Ремонт завершён, ждёт подтверждения коменданта. {text}"))
            if not i["owner_tab"]:
                sets.update(owner_tab=user["tab"], owner_name=user["name"])
        elif act == "confirm":
            sets = {"state": "resolved", "closed": now_ts().isoformat()}
            events.append(("resolved", "Доступность подтверждена. Объект снова доступен" + (f". {text}" if text else "")))
        elif act == "resume":
            sets = {"state": "works"}
            events.append(("resume", "Работы возобновлены" + (f". {text}" if text else "")))
        elif act == "cancel":
            sets = {"state": "cancelled", "closed": now_ts().isoformat()}
            events.append(("cancel", f"Ремонт отменён. {text}"))
        elif act == "comment":
            events.append(("comment", text))
        sets["updated"] = now_ts().isoformat()
        con.execute(f"UPDATE issues SET {', '.join(k + '=?' for k in sets)} WHERE id=?", list(sets.values()) + [iid])
        for k, t in events:
            issue_event(con, i, user["name"], k, t)
        sync_object(con, i["obj_kind"], i["obj_id"])
        if act != "comment":
            journal(con, user["name"], "Ремонт: изменение", f"№ {iid}, {name}: {events[0][1][:120]}")
        con.execute("COMMIT")
    except Exception:
        if con.in_transaction:
            con.execute("ROLLBACK")
        raise
    return get_issue(con, user, iid)


def sync_issues_from_request(con, req, act, user):
    """Заявка двигает связанный ремонт, но её закрытие не открывает объект: доступность подтверждает комендант."""
    linked = rows(con, "SELECT * FROM issues WHERE request_id=? AND state IN ('open','works','finished')", (req["id"],))
    for i in linked:
        sets, ev = {}, None
        if act in ("take", "start") and i["state"] == "open":
            sets = {"state": "works", "started": iso(TODAY), "owner_tab": user["tab"], "owner_name": user["name"]}
            ev = ("start", f"Начат ремонт по заявке № {req['id']}")
        elif act == "done" and i["state"] in ("open", "works"):
            if i["impact"] == "attention":
                sets = {"state": "resolved", "closed": now_ts().isoformat()}
                ev = ("resolved", f"Заявка № {req['id']} выполнена, неисправность устранена")
            else:
                sets = {"state": "finished"}
                ev = ("finish", f"Заявка № {req['id']} выполнена. Ремонт завершён, ждёт подтверждения коменданта")
        elif act == "reopen" and i["state"] == "finished":
            sets = {"state": "works"}
            ev = ("resume", f"Заявка № {req['id']} возвращена в работу, работы возобновлены")
        elif act == "reject" and i["state"] == "open":
            sets = {"state": "cancelled", "closed": now_ts().isoformat()}
            ev = ("cancel", f"Заявка № {req['id']} отклонена, ремонт отменён")
        elif act == "assign" and not i["owner_tab"] and req.get("assignee_tab"):
            sets = {"owner_tab": req["assignee_tab"], "owner_name": req["assignee_name"]}
            ev = ("owner", f"Ответственный: {req['assignee_name']}")
        if not sets:
            continue
        sets["updated"] = now_ts().isoformat()
        con.execute(f"UPDATE issues SET {', '.join(k + '=?' for k in sets)} WHERE id=?", list(sets.values()) + [i["id"]])
        issue_event(con, i, user["name"], *ev)
        sync_object(con, i["obj_kind"], i["obj_id"])


def repairs_summary(con):
    act = active_issues(con)
    today = iso(TODAY)
    out = {}
    for camp in (CAMP_P, CAMP_L):
        mine = [i for i in act if i["camp"] == camp]
        objs = {}
        for i in mine:
            objs.setdefault((i["obj_kind"], i["obj_id"]), []).append(i)
        av = [object_avail(v) for v in objs.values()]
        out[camp] = {
            "repair": av.count("repair"), "closed": av.count("closed"), "finished": av.count("finished"),
            "attention": av.count("attention"),
            "critical": sum(1 for i in mine if i["critical"]),
            "overdue": sum(1 for i in mine if i["eta"] and i["state"] in ("open", "works") and i["eta"] < today),
            "unavailable": [{"kind": k[0], "id": k[1], "name": obj_name(con, k[0], k[1])[0], "avail": object_avail(v),
                             "eta": obj_summary(v)["eta"], "title": obj_summary(v)["title"]}
                            for k, v in objs.items() if AVAIL[object_avail(v)][1]],
        }
    recent = rows(con, "SELECT e.*, i.title FROM issue_events e JOIN issues i ON i.id=e.issue_id "
                       "WHERE e.kind!='comment' ORDER BY e.id DESC LIMIT 6")
    for e in recent:
        e["obj_name"] = obj_name(con, e["obj_kind"], e["obj_id"])[0]
    return {"camps": out, "recent": recent}


NOTICE_KINDS_PUBLIC = ("created", "start", "impact", "eta", "finish", "resolved", "cancel", "resume")


def notice_key(user):
    return f"{user['role']}:{user.get('tab') or user['name']}"


def notices(con, user, limit=30):
    q = "SELECT * FROM issue_events WHERE kind IN (%s)" % ",".join("?" * len(NOTICE_KINDS_PUBLIC))
    a = list(NOTICE_KINDS_PUBLIC)
    if user["role"] in ("worker", "instructor"):
        q += " AND camp=?"
        a.append(worker_camp(con, user))
    if user["role"] == "instructor":
        q += " AND obj_kind='facility'"
    seen = one(con, "SELECT last_id FROM notice_seen WHERE who=?", (notice_key(user),))
    last = seen["last_id"] if seen else 0
    items = rows(con, q + " ORDER BY id DESC LIMIT ?", a + [limit])
    unread = one(con, "SELECT count(*) n FROM (" + q + " AND id>?)", a + [last])["n"]
    for e in items:
        e["obj_name"] = obj_name(con, e["obj_kind"], e["obj_id"])[0]
        e["new"] = e["id"] > last
    return {"unread": unread, "last_seen": last, "items": items,
            "max_id": items[0]["id"] if items else 0}


def notices_seen(con, user, last_id):
    con.execute("INSERT INTO notice_seen(who,last_id) VALUES(?,?) ON CONFLICT(who) DO UPDATE SET "
                "last_id=max(last_id, excluded.last_id)", (notice_key(user), int(last_id or 0)))
    return {"ok": True}


def migrate_repairs(con):
    """Комнаты, которые числятся на ремонте по выгрузке, получают запись о ремонте без выдуманных дат."""
    legacy = rows(con, "SELECT r.* FROM rooms r WHERE r.status='repair' AND NOT EXISTS "
                       "(SELECT 1 FROM issues i WHERE i.obj_kind='room' AND i.obj_id=r.id AND i.state IN ('open','works','finished'))")
    if not legacy:
        return
    con.execute("BEGIN")
    ts = now_ts().isoformat()
    for r in legacy:
        cur = con.execute("INSERT INTO issues(obj_kind,obj_id,camp,title,impact,critical,state,created,updated,author) "
                          "VALUES('room',?,?,?,'repair',0,'works',?,?,?)",
                          (r["id"], r["camp"], r["status_note"] or "Ремонт комнаты", ts, ts, "Жилой фонд"))
        i = one(con, "SELECT * FROM issues WHERE id=?", (cur.lastrowid,))
        issue_event(con, i, "Жилой фонд", "created", "Комната числится на ремонте по данным жилого фонда. "
                    "Дата начала и срок завершения не указаны")
    con.execute("COMMIT")


# ───────────────────────────── обзор ─────────────────────────────

def overview(con):
    day = iso(TODAY)
    fund = Fund(con)
    camps = {}
    for camp in (CAMP_P, CAMP_L):
        rooms = [r for r in fund.rooms.values() if r["camp"] == camp]
        beds = [b for b in fund.beds.values() if b["camp"] == camp]
        work = [b for b in beds if fund.rooms[b["room"]]["status"] == "work"]
        occ = [b for b in beds if fund.occupant(b["id"], day)]
        staff_beds = [b for b in work if b["building"] != GUEST_BUILDING]
        unassigned = [b for b in staff_beds if not fund.assigned(b["id"])]
        buildings = []
        for bname in sorted({r["building"] for r in rooms}):
            bb = [b for b in beds if b["building"] == bname]
            buildings.append({
                "building": bname,
                "beds": len(bb),
                "occupied": sum(1 for b in bb if fund.occupant(b["id"], day)),
                "repair": sum(1 for b in bb if fund.rooms[b["room"]]["status"] == "repair"),
                "guest": bname == GUEST_BUILDING,
                "women_beds": sum(1 for b in bb if fund.rooms[b["room"]]["women"]),
            })
        shift_counts = {"Дневная": 0, "Ночная": 0}
        guests_now = 0
        for b in occ:
            o = fund.occupant(b["id"], day)
            if o["kind"] == "emp":
                e = fund.emp.get(o["pid"])
                if e:
                    shift_counts[e["shift"]] = shift_counts.get(e["shift"], 0) + 1
            else:
                guests_now += 1
        camps[camp] = {
            "camp": camp, "altitude": 1800 if camp == CAMP_P else 2700,
            "rooms": len(rooms), "beds": len(beds), "beds_work": len(work), "occupied": len(occ),
            "free": len(work) - sum(1 for b in work if fund.occupant(b["id"], day)),
            "unassigned": len(unassigned),
            "repair_rooms": [r["id"] for r in rooms if r["status"] == "repair"],
            "buildings": buildings, "shifts": shift_counts, "guests": guests_now,
            "staff": sum(1 for e in fund.emp.values() if e["camp"] == camp),
        }
    violations = []
    for r in fund.rooms.values():
        if r["status"] == "repair":
            for bid in fund.room_beds.get(r["id"], []):
                o = fund.occupant(bid, day)
                if o:
                    violations.append({"type": "repair_occupied", "room": r["id"], "bed": bid, "who": o["fio"],
                                       "text": f"{o['fio']} живёт в комнате {r['id']} на ремонте, нужно переселить"})
    # прогноз гостевого корпуса: брони против кроватей П4 и женского этажа
    p4_beds = sum(1 for b in fund.beds.values() if b["building"] == GUEST_BUILDING
                  and fund.rooms[b["room"]]["status"] == "work")
    guests = rows(con, "SELECT * FROM guests")
    forecast = []
    for i in range(14):
        d = iso(TODAY + dt.timedelta(days=i))
        m = sum(1 for g in guests if g["sex"] == "М" and g["start"] <= d < g["end"])
        w = sum(1 for g in guests if g["sex"] == "Ж" and g["start"] <= d < g["end"])
        forecast.append({"date": d, "men": m, "women": w, "p4_beds": p4_beds})
    req = one(con, "SELECT sum(status NOT IN ('closed','rejected')) open, "
                   "sum(status NOT IN ('closed','rejected','done') AND priority='critical') critical, "
                   "sum(status NOT IN ('closed','rejected','done') AND due<?) overdue, sum(status='new') new, "
                   "sum(status='done') waiting FROM requests", (now_ts().isoformat(),))
    sport_today = rows(con, "SELECT f.name, f.camp, s.start, s.end, s.capacity, s.booked FROM sessions s "
                            "JOIN facilities f ON f.id=s.facility_id WHERE s.date=? ORDER BY s.start", (day,))
    sport_week = one(con, "SELECT sum(capacity) cap, sum(booked) booked FROM sessions WHERE date BETWEEN ? AND ?",
                     (day, iso(TODAY + dt.timedelta(days=6))))
    last_imp = one(con, "SELECT id, filename, committed, summary, plan FROM imports WHERE status='committed' "
                        "ORDER BY committed DESC LIMIT 1")
    unplaced = []
    if last_imp:
        p = json.loads(last_imp["plan"])
        unplaced = [{"tab": x["tab"], "fio": x["fio"], "reason": x.get("reason"), "camp": x.get("camp"),
                     "shift": x.get("shift")} for x in p["arrivals"] if x["status"] == "unplaced"]
        last_imp = {"id": last_imp["id"], "filename": last_imp["filename"], "committed": last_imp["committed"],
                    "summary": json.loads(last_imp["summary"])}
    files = sorted(os.listdir(os.path.join(DATA, "xlsx"))) if os.path.isdir(os.path.join(DATA, "xlsx")) else []
    applied = {r["filename"] for r in rows(con, "SELECT filename FROM imports WHERE status='committed'")}
    upcoming = [f for f in files if f not in applied]
    next_change = None
    if upcoming:
        m = re.search(r"(\d{4}-\d{2}-\d{2})", upcoming[0])
        next_change = {"file": upcoming[0], "date": m.group(1) if m else None}
    departing = rows(con, "SELECT s.end date, count(*) n FROM stays s WHERE s.kind='emp' AND s.end>? AND s.end<=? "
                          "GROUP BY s.end ORDER BY s.end", (day, iso(TODAY + dt.timedelta(days=7))))
    return {
        "today": day, "now": now_ts().isoformat(), "camps": list(camps.values()), "violations": violations,
        "repairs": repairs_summary(con),
        "guest_forecast": forecast, "women_floor": {
            "beds": sum(1 for b in fund.beds.values() if fund.rooms[b["room"]]["women"]),
            "occupied": sum(1 for b in fund.beds.values() if fund.rooms[b["room"]]["women"] and fund.occupant(b["id"], day)),
            "unassigned": sum(1 for b in fund.beds.values() if fund.rooms[b["room"]]["women"] and not fund.assigned(b["id"])),
        },
        "requests": {k: (req or {}).get(k) or 0 for k in ("open", "critical", "overdue", "new", "waiting")},
        "sport": {"today": sport_today, "week": sport_week},
        "last_import": last_imp, "unplaced": unplaced, "next_change": next_change, "departing": departing,
        "journal": rows(con, "SELECT * FROM journal ORDER BY id DESC LIMIT 12"),
    }


def me(con, user):
    out = {"user": user}
    if user.get("tab"):
        e = one(con, "SELECT * FROM employees WHERE tab=?", (user["tab"],))
        out["employee"] = e
        st = on_site(con, user["tab"], iso(TODAY))
        if not st:
            st2 = one(con, "SELECT s.*, b.camp FROM stays s JOIN beds b ON b.id=s.bed WHERE s.pid=? AND s.start>? "
                           "ORDER BY s.start LIMIT 1", (user["tab"], iso(TODAY)))
            out["next_stay"] = st2
        if st:
            b = one(con, "SELECT * FROM beds WHERE id=?", (st["bed"],))
            room = one(con, "SELECT * FROM rooms WHERE id=?", (b["room"],))
            mates = rows(con, "SELECT s.pid tab, s.fio, s.bed FROM stays s JOIN beds b ON b.id=s.bed "
                              "WHERE b.room=? AND s.start<=? AND ?<s.end AND s.pid!=?",
                         (b["room"], iso(TODAY), iso(TODAY), user["tab"]))
            partner = one(con, "SELECT tab, fio FROM employees WHERE tab=?", (e["partner"],)) if e and e["partner"] else None
            out["stay"] = {**st, "room": room, "roommates": mates, "partner": partner,
                           "room_issues": [issue_view(con, i) for i in issues_by_obj(con, "room").get(b["room"], [])]}
        if user["role"] == "worker":
            out["bookings"] = rows(con, "SELECT b.*, s.date, s.start, s.end, f.name facility FROM bookings b "
                                        "JOIN sessions s ON s.id=b.session_id JOIN facilities f ON f.id=s.facility_id "
                                        "WHERE b.tab=? AND b.status='booked' AND s.date>=? ORDER BY s.date, s.start",
                                   (user["tab"], iso(TODAY)))
    return out


def search_people(con, q, limit=20):
    q = (q or "").strip()
    if len(q) < 2:
        return []
    like = f"%{q}%"
    people = rows(con, "SELECT * FROM employees WHERE tab LIKE ? OR fio LIKE ? ORDER BY fio LIMIT ?", (q + "%", like, limit))
    for p in people:
        p["stay"] = one(con, "SELECT s.id, s.bed, s.start, s.end, b.room FROM stays s JOIN beds b ON b.id=s.bed "
                             "WHERE s.pid=? AND s.end>? ORDER BY s.start LIMIT 1", (p["tab"], iso(TODAY)))
    return people


# ───────────────────────────── авторизация ─────────────────────────────

def login(con, body):
    role = body.get("role")
    if role not in ROLES:
        raise ApiError(400, "BAD_ROLE", "Выберите роль")
    tab, name, camp = None, ROLES[role], body.get("camp")
    if role in ("worker", "master"):
        tab = str(body.get("tab") or "").strip()
        e = one(con, "SELECT * FROM employees WHERE tab=?", (tab,))
        if not e:
            raise ApiError(404, "NO_EMPLOYEE", f"Табельный № «{tab}» не найден в справочнике")
        if role == "master" and e["dept"] != "Ремонтная служба":
            raise ApiError(403, "NOT_MASTER", "Роль «Мастер» доступна сотрудникам ремонтной службы")
        name, camp = e["fio"], e["camp"]
    if role == "instructor":
        f = one(con, "SELECT * FROM facilities WHERE instructor=?", (body.get("instructor"),))
        if not f:
            raise ApiError(404, "NO_INSTRUCTOR", "Инструктор не найден")
        name, camp = f["instructor"], f["camp"]
    token = secrets.token_urlsafe(24)
    con.execute("INSERT INTO auth VALUES(?,?,?,?,?,?)", (token, role, tab, name, camp, now_ts().isoformat()))
    return {"token": token, "user": {"role": role, "role_name": ROLES[role], "tab": tab, "name": name, "camp": camp}}


def login_options(con):
    return {
        "instructors": rows(con, "SELECT instructor name, group_concat(name || ' · ' || camp, '; ') facilities "
                                 "FROM facilities GROUP BY instructor"),
        "masters": masters(con),
        "sample_workers": rows(con, "SELECT e.tab, e.fio, e.camp, e.shift, e.sex, e.dept FROM employees e JOIN stays s ON s.pid=e.tab "
                                    "AND s.start<=? AND ?<s.end GROUP BY e.camp, e.shift, e.sex ORDER BY e.camp DESC, e.shift, e.sex",
                               (iso(TODAY), iso(TODAY))),
    }


PERM = {
    "rooms_read": ("commandant", "manager", "master"),
    "rooms_write": ("commandant",),
    "imports": ("commandant",),
    "overview": ("commandant", "manager"),
    "sport_admin": ("instructor", "commandant", "manager"),
    "attendance": ("instructor",),
    "people": ("commandant", "manager", "instructor", "master"),
    "journal": ("commandant", "manager"),
}


def need(user, perm):
    if not user:
        raise ApiError(401, "AUTH", "Войдите в систему")
    if perm and user["role"] not in PERM[perm]:
        raise ApiError(403, "FORBIDDEN", f"Раздел недоступен для роли «{ROLES[user['role']]}»")


# ───────────────────────────── HTTP ─────────────────────────────

class Handler(BaseHTTPRequestHandler):
    server_version = "AltynCamp/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            sys.stderr.write("%s  %s\n" % (self.log_date_time_string(), fmt % args))

    def _send(self, status, body, ctype="application/json; charset=utf-8", extra=None):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False, default=str).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _user(self, con):
        h = self.headers.get("Authorization", "")
        if not h.startswith("Bearer "):
            return None
        u = one(con, "SELECT * FROM auth WHERE token=?", (h[7:],))
        if not u:
            return None
        return {"role": u["role"], "role_name": ROLES[u["role"]], "tab": u["tab"], "name": u["name"], "camp": u["camp"]}

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 20 * 1024 * 1024:
            raise ApiError(413, "TOO_BIG", "Файл больше 20 МБ")
        return self.rfile.read(n) if n else b""

    def _json(self):
        raw = self._body()
        if not raw:
            return {}
        try:
            self._json_cache = json.loads(raw)
            return self._json_cache
        except ValueError:
            raise ApiError(400, "BAD_JSON", "Некорректный запрос")

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def _dispatch(self, method):
        url = urlparse(self.path)
        if not url.path.startswith("/api/"):
            return self._static(url.path)
        con = connect()
        self._json_cache = None
        try:
            q = {k: v[0] for k, v in parse_qs(url.query).items()}
            result = self._route(con, method, url.path, q)
            self._send(200, result)
        except ApiError as e:
            if con.in_transaction:
                con.execute("ROLLBACK")
            self._send(e.status, {"error": {"code": e.code, "message": e.message, "details": e.details}})
        except sqlite3.IntegrityError as e:
            if con.in_transaction:
                con.execute("ROLLBACK")
            self._send(409, {"error": {"code": "CONSTRAINT", "message": "Операция нарушает ограничения данных",
                                       "details": str(e)}})
        except sqlite3.OperationalError as e:
            if con.in_transaction:
                con.execute("ROLLBACK")
            self._send(503, {"error": {"code": "DB_BUSY", "message": "База данных занята. Повторите через несколько секунд",
                                       "details": str(e)}})
        except Exception as e:  # noqa
            import traceback
            traceback.print_exc()
            if con.in_transaction:
                con.execute("ROLLBACK")
            self._send(500, {"error": {"code": "INTERNAL", "message": "Ошибка сервера. Данные не изменены",
                                       "details": str(e)}})
        finally:
            con.close()

    def _route(self, con, method, path, q):
        try:
            result = self._route_inner(con, method, path, q)
        except ApiError as e:
            if e.status == 403 and not con.in_transaction:
                u = self._user(con)
                if u:
                    journal(con, u["name"], "Отказ в доступе", f"{method} {path}: {e.message}")
            raise
        if method == "POST":
            self._audit(con, path, result)
        return result

    def _audit(self, con, path, result):
        p = path[len("/api/"):].strip("/").split("/")
        u = self._user(con)
        try:
            if p[0] == "login" and isinstance(result, dict) and result.get("user"):
                us = result["user"]
                journal(con, us["name"], "Вход", f"роль «{us['role_name']}»")
            elif not u:
                return
            elif p[0] == "requests" and len(p) == 1:
                journal(con, u["name"], "Заявка создана", f"№ {result.get('id', '')}")
            elif p[0] == "requests" and len(p) == 3 and p[2] == "action":
                b = self._json_cache or {}
                journal(con, u["name"], "Заявка: действие", f"№ {p[1]}, {b.get('action', '')}")
            elif p[0] == "sport" and len(p) == 2 and p[1] in ("book", "cancel", "attendance", "walkin"):
                b = self._json_cache or {}
                names = {"book": "Запись на занятие", "cancel": "Отмена записи", "attendance": "Отметка посещения", "walkin": "Допуск без записи"}
                journal(con, u["name"], names[p[1]], json.dumps(b, ensure_ascii=False)[:200])
        except Exception as e:  # noqa
            print("Журнал: не записано:", e, flush=True)

    def _route_inner(self, con, method, path, q):
        p = path[len("/api/"):].strip("/").split("/")
        user = self._user(con)
        key = (method, p[0])

        if key == ("GET", "health"):
            return {"ok": True, "today": iso(TODAY), "now": now_ts().isoformat()}
        if key == ("GET", "login-options"):
            return login_options(con)
        if key == ("POST", "login"):
            return login(con, self._json())
        if key == ("POST", "logout"):
            if user:
                con.execute("DELETE FROM auth WHERE token=?", (self.headers["Authorization"][7:],))
            return {"ok": True}
        if key == ("POST", "device") and len(p) == 2 and p[1] == "pass":
            return device_pass(con, self.headers.get("X-Device-Key"), self._json())
        need(user, None)
        if key == ("GET", "me"):
            return me(con, user)
        if key == ("GET", "meta"):
            return {"categories": REQUEST_CATEGORIES, "priorities": {k: {"label": v[0], "hours": v[1]} for k, v in PRIORITIES.items()},
                    "statuses": REQ_STATUS, "today": iso(TODAY), "camps": [CAMP_P, CAMP_L], "roles": ROLES,
                    "avail": {k: v[0] for k, v in AVAIL.items()}, "issue_impact": ISSUE_IMPACT, "issue_state": ISSUE_STATE}
        if key == ("GET", "overview"):
            need(user, "overview")
            return overview(con)
        if key == ("GET", "rooms"):
            need(user, "rooms_read")
            day = dt.date.fromisoformat(q["date"]) if q.get("date") else TODAY
            return {"date": iso(day), "rooms": rooms_view(con, day)}
        if key == ("POST", "rooms") and len(p) == 3 and p[2] == "status":
            need(user, "rooms_write")
            b = self._json()
            return set_room_status(con, user, unquote(p[1]), b.get("status"), b.get("note"), bool(b.get("confirm")))
        if key == ("GET", "move-candidates"):
            need(user, "rooms_write")
            return move_candidates(con, int(q["stay_id"]))
        if key == ("POST", "move"):
            need(user, "rooms_write")
            b = self._json()
            return move_person(con, user, int(b["stay_id"]), b.get("bed"), b.get("reason"),
                               b.get("with_mate", True), bool(b.get("accept_soft")))
        if key == ("GET", "people"):
            need(user, "people")
            return search_people(con, q.get("q"))
        if key == ("GET", "journal") and len(p) == 2 and p[1] == "verify":
            need(user, "journal")
            return journal_verify(con)
        if key == ("GET", "journal"):
            need(user, "journal")
            return rows(con, "SELECT id,ts,actor,action,details,substr(hash,1,12) hash FROM journal ORDER BY id DESC LIMIT ?",
                        (min(int(q.get("limit", 100)), 500),))
        if key == ("GET", "backups"):
            need(user, "journal")
            return list_backups()
        if key == ("POST", "backups"):
            need(user, "journal")
            res = make_backup("manual")
            journal(con, user["name"], "Резервная копия", f"{res['name']}, {res['bytes']} байт")
            return res
        if key == ("POST", "sandbox"):
            need(user, "imports")
            return sandbox(con, self._json())
        # ремонты и неполадки
        if p[0] == "issues":
            if method == "GET" and len(p) == 1:
                return list_issues(con, user, q)
            if method == "POST" and len(p) == 1:
                return create_issue(con, user, self._json())
            if method == "GET" and len(p) == 2:
                return get_issue(con, user, int(p[1]))
            if method == "POST" and len(p) == 3 and p[2] == "action":
                return issue_action(con, user, int(p[1]), self._json())
        if key == ("GET", "repairs"):
            return repairs_summary(con)
        if key == ("GET", "notices"):
            return notices(con, user)
        if key == ("POST", "notices"):
            return notices_seen(con, user, self._json().get("last_id"))
        # импорт
        if p[0] == "imports":
            need(user, "imports")
            if method == "GET" and len(p) == 1:
                return rows(con, "SELECT id, filename, created, status, policy, arrival_date, summary, committed, actor "
                                 "FROM imports ORDER BY id DESC LIMIT 50")
            if method == "GET" and len(p) == 2 and p[1] == "samples":
                applied = {r["filename"]: r["committed"] for r in rows(con, "SELECT filename, committed FROM imports WHERE status='committed'")}
                return [{"name": f, "committed": applied.get(f)} for f in sorted(os.listdir(os.path.join(DATA, "xlsx")))]
            if method == "POST" and len(p) == 1:
                filename = unquote(self.headers.get("X-Filename", "список.xlsx"))
                raw = self._body()
                if not raw:
                    raise ApiError(400, "EMPTY", "Файл пустой")
                return create_import(con, user, filename, raw, q.get("policy", "soft"))
            if method == "POST" and len(p) == 2 and p[1] == "sample":
                name = os.path.basename(self._json().get("name", ""))
                path = os.path.join(DATA, "xlsx", name)
                if not os.path.isfile(path):
                    raise ApiError(404, "NOT_FOUND", "Файл не найден")
                with open(path, "rb") as f:
                    return create_import(con, user, name, f.read(), q.get("policy", "soft"))
            if method == "GET" and len(p) == 2:
                imp = one(con, "SELECT * FROM imports WHERE id=?", (int(p[1]),))
                if not imp:
                    raise ApiError(404, "NOT_FOUND", "Загрузка не найдена")
                parsed = parse_workbook(imp["raw"], imp["filename"], json.loads(imp["mapping"] or "{}"))
                return import_view(imp, parsed)
            if method == "POST" and len(p) == 3 and p[2] == "replan":
                b = self._json()
                return replan_import(con, user, int(p[1]), b.get("mapping"), b.get("policy"))
            if method == "POST" and len(p) == 3 and p[2] == "commit":
                return commit_import(con, user, int(p[1]))
            if method == "POST" and len(p) == 3 and p[2] == "cancel":
                con.execute("UPDATE imports SET status='cancelled' WHERE id=? AND status='draft'", (int(p[1]),))
                return {"ok": True}
        # спорт
        if p[0] == "sport":
            sub = p[1] if len(p) > 1 else ""
            if method == "GET" and sub == "sessions" and len(p) == 2:
                camp = q.get("camp")
                if user["role"] == "worker":
                    camp = user["camp"]
                    st = on_site(con, user["tab"], iso(TODAY))
                    if st:
                        camp = st["camp"]
                fid = q.get("facility")
                return sessions_view(con, user, camp, q.get("from"), q.get("to"), int(fid) if fid else None)
            if method == "GET" and sub == "facilities":
                return rows(con, "SELECT * FROM facilities ORDER BY camp, name")
            if method == "POST" and sub == "book":
                if user["role"] != "worker":
                    raise ApiError(403, "FORBIDDEN", "Записаться может вахтовик")
                return book(con, user, int(self._json()["session_id"]))
            if method == "POST" and sub == "cancel":
                b = self._json()
                if user["role"] == "worker":
                    return cancel_booking(con, user, int(b["session_id"]))
                need(user, "attendance")
                return cancel_booking(con, user, int(b["session_id"]), b.get("tab"))
            if method == "GET" and sub == "sessions" and len(p) == 4 and p[3] == "roster":
                need(user, "sport_admin")
                return roster(con, int(p[2]))
            if method == "POST" and sub == "attendance":
                need(user, "attendance")
                b = self._json()
                return set_attendance(con, user, int(b["booking_id"]), b.get("attended"))
            if method == "POST" and sub == "walkin":
                need(user, "attendance")
                b = self._json()
                return walk_in(con, user, int(b["session_id"]), str(b.get("tab", "")).strip())
            if method == "GET" and sub == "stats":
                need(user, "sport_admin")
                return sport_stats(con, user, q.get("camp"))
        # заявки
        if p[0] == "requests":
            if method == "GET" and len(p) == 1:
                return list_requests(con, user, q)
            if method == "GET" and len(p) == 2 and p[1] == "masters":
                return masters(con)
            if method == "POST" and len(p) == 1:
                if user["role"] not in ("worker", "commandant", "master"):
                    raise ApiError(403, "FORBIDDEN", "Создать заявку может вахтовик, комендант или мастер")
                return create_request(con, user, self._json())
            if method == "GET" and len(p) == 2:
                return get_request(con, user, int(p[1]))
            if method == "POST" and len(p) == 3 and p[2] == "action":
                return request_action(con, user, int(p[1]), self._json())
        raise ApiError(404, "NOT_FOUND", "Метод не найден")

    def _static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        full = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if not full.startswith(STATIC) or not os.path.isfile(full):
            full = os.path.join(STATIC, "index.html")
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "image/svg+xml"):
            ctype += "; charset=utf-8"
        with open(full, "rb") as f:
            data = f.read()
        cache = "public, max-age=86400" if "/fonts/" in full or "/brand/" in full else "no-cache"
        self._send(200, data, ctype, {"Cache-Control": cache})


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "backup":
        print(make_backup("manual"))
        return
    if len(sys.argv) > 2 and sys.argv[1] == "restore":
        restore_backup(sys.argv[2])
        print("База восстановлена из", sys.argv[2])
        return
    mimetypes.add_type("font/ttf", ".ttf")
    mimetypes.add_type("application/javascript", ".js")
    init_db(reset=os.environ.get("ALTYN_RESET") == "1")
    try:
        make_backup("start")
        threading.Thread(target=_backup_loop, args=(int(os.environ.get("ALTYN_BACKUP_MIN", "10")),), daemon=True).start()
    except Exception as e:  # noqa
        print("Резервное копирование не запущено:", e, flush=True)
    ThreadingHTTPServer.request_queue_size = 256   # всплеск одновременных запросов (запись на последнее место)
    ThreadingHTTPServer.daemon_threads = True
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Альянс Алтын · лагеря: http://localhost:{PORT}  (данные на {TODAY.strftime('%d.%m.%Y')})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
