#!/usr/bin/env python3
"""
Сквозные проверки по HTTP. Поднимает отдельный сервер на временной базе, ничего не трогает в рабочей.
Запуск:  python3 tests/qa.py
"""
import concurrent.futures as cf
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8091
BASE = f"http://127.0.0.1:{PORT}/api/"
RESULTS = []


def req(path, body=None, token=None, raw=None, headers=None, method=None):
    h = dict(headers or {})
    data = None
    if raw is not None:
        data = raw
    elif body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    if token:
        h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(BASE + urllib.parse.quote(path, safe="/?=&,"), data=data, headers=h, method=method or ("POST" if data is not None else "GET"))
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def check(name, cond, info=""):
    RESULTS.append((name, bool(cond), info))
    print(("  ✓ " if cond else "  ✗ ") + name + (f"  · {info}" if info and not cond else ""))


def login(role, **kw):
    s, d = req("login", {"role": role, **kw})
    assert s == 200, d
    return d["token"]


# ── генератор xlsx (stdlib) ──
def col(i):
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def make_xlsx(sheets, date_cols=()):
    """sheets: [(name, [[cell,...],...])]; числа пишутся числами, строки · inline. date_cols: индексы колонок с форматом даты."""
    z = io.BytesIO()
    with zipfile.ZipFile(z, "w") as f:
        f.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                   + "".join(f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(len(sheets)))
                   + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>')
        f.writestr("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        f.writestr("xl/workbook.xml", '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
                   + "".join(f'<sheet name="{n}" sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i, (n, _) in enumerate(sheets)) + "</sheets></workbook>")
        f.writestr("xl/_rels/workbook.xml.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   + "".join(f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>' for i in range(len(sheets)))
                   + f'<Relationship Id="rId{len(sheets) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
        f.writestr("xl/styles.xml", '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                   '<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>')
        for i, (_, rows) in enumerate(sheets):
            out = []
            for r, row in enumerate(rows, start=1):
                cells = []
                for c, v in enumerate(row):
                    ref = f"{col(c)}{r}"
                    if v is None or v == "":
                        continue
                    if isinstance(v, (int, float)):
                        st = ' s="1"' if c in date_cols and r > 1 else ""
                        cells.append(f'<c r="{ref}"{st}><v>{v}</v></c>')
                    else:
                        t = str(v).replace("&", "&amp;").replace("<", "&lt;")
                        cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{t}</t></is></c>')
                out.append(f'<row r="{r}">{"".join(cells)}</row>')
            f.writestr(f"xl/worksheets/sheet{i + 1}.xml", '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                       f'<sheetData>{"".join(out)}</sheetData></worksheet>')
    return z.getvalue()


def upload(token, name, raw, policy="soft"):
    return req(f"imports?policy={policy}", raw=raw, token=token,
               headers={"X-Filename": urllib.parse.quote(name), "Content-Type": "application/octet-stream"})


def main():
    import urllib.parse  # noqa
    tmp = tempfile.mkdtemp()
    env = {**os.environ, "ALTYN_DB": os.path.join(tmp, "qa.db"), "ALTYN_PORT": str(PORT), "ALTYN_RESET": "1", "ALTYN_BACKUPS": os.path.join(tmp, "bk")}
    srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "server.py")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                if req("health")[0] == 200:
                    break
            except Exception:
                time.sleep(0.2)
        com = login("commandant")

        print("Роли и доступ")
        w = login("worker", tab="1002")
        check("Вахтовик не видит обзор (403)", req("overview", token=w)[0] == 403)
        check("Вахтовик не может загружать списки (403)", upload(w, "x.xlsx", b"x")[0] == 403)
        check("Без входа · 401", req("rooms")[0] == 401)
        check("Неизвестный табельный № · 404", req("login", {"role": "worker", "tab": "99999"})[0] == 404)
        check("Мастер только из ремонтной службы", req("login", {"role": "master", "tab": "1003"})[0] == 403)

        print("Импорт: официальный файл")
        raw = open(os.path.join(ROOT, "data/xlsx/Вахта_2026-12-12.xlsx"), "rb").read()
        s, d = upload(com, "Вахта_2026-12-12.xlsx", raw)
        sm = d["summary"]
        check("Заезд 137, на закреплённые 135, подобрано 2", (sm["arrivals"], sm["placed_assigned"], sm["placed_auto"]) == (137, 135, 2), sm)
        check("Пересменка в один день не даёт конфликтов кровати", sm["unplaced"] == 0 and sm["errors"] == 0, sm)
        check("Заголовок найден в строке 4", d["parse"]["arrivals"]["header_row"] == 4, d["parse"]["arrivals"]["header_row"])
        check("Ни одной кровати в ремонтных П2-308 / Л1-221", not any((x.get("room") or "") in ("П2-308", "Л1-221") for x in d["plan"]["arrivals"]))
        g = d["plan"].get("gate") or {}
        check("Шлюз: 9 постов, все без ошибок", len(g.get("posts", [])) == 9 and not any(p["status"] == "error" for p in g["posts"]), [p["status"] for p in g.get("posts", [])])
        check("Шлюз: полоса строк покрывает весь файл (137 + 135)", len(g.get("strip", [])) == 272, len(g.get("strip", [])))
        check("Независимая проверка: 6 правил, нарушений 0", len(d["plan"]["checks"]) == 6 and sum(c["count"] for c in d["plan"]["checks"]) == 0, d["plan"]["checks"])
        auto = [x for x in d["plan"]["arrivals"] if x.get("kind") == "auto"]
        check("Трасса: воронка заканчивается выбранной кроватью", all(x["funnel"]["bed"] == x["bed"] and x["funnel"]["candidates"] > 0 for x in auto), [x.get("funnel") for x in auto])
        s, before = req("rooms", token=com)
        s, sb = req("sandbox", {"preset": "woman", "import_id": d["id"]}, token=com)
        check("Вводная: сотрудница в «Лагерь 2700» не размещается, воронка в ноль", s == 200 and sb["person"]["status"] == "unplaced" and sb["person"]["funnel"]["candidates"] == 0, sb)
        s, sg = req("sandbox", {"preset": "guest", "date": "2026-12-14"}, token=com)
        check("Вводная: 51-й гость на 14.12 не помещается", s == 200 and sg["fits"] is False and sg["after"] == sg["beds"] + 1, sg)
        s, sr = req("sandbox", {"preset": "repair", "room": "П2-201", "import_id": d["id"]}, token=com)
        s2, after = req("rooms", token=com)
        check("Вводная: ремонт показан, но в базу ничего не записано", s == 200 and sr["saved"] is False and before == after, sr.get("title"))
        s, sx = req("sandbox", {"preset": "guest"}, token=login("worker", tab="1002"))
        check("Вводная недоступна вахтовику (403)", s == 403, sx)
        s, c = req(f"imports/{d['id']}/commit", {}, token=com)
        check("План применяется", s == 200, c)
        s, d2 = upload(com, "копия.xlsx", raw)
        check("Повторная загрузка того же файла распознана", "duplicate_of" in d2)
        s, c2 = req(f"imports/{d2['id']}/commit", {}, token=com)
        check("Повторное применение запрещено (409)", s == 409 and c2["error"]["code"] in ("DUPLICATE_FILE",), c2)

        print("Импорт: «грязный» файл жюри")
        hdr = ["ФИО", "Таб №", "Смена", "Пол", "Лагерь", "Подразделение", "Дата заезда", "Дата выезда", "Должность"]
        rows = [hdr,
                ["Новая Сотрудница", 3001.0, "ночь", "жен", "2700", "Рудник", 46372, 46387, "Горнорабочий"],   # женщина в Лагере 2700
                ["Новый Сотрудник", "3002", "день", "М", "Пионер", "ЗИФ", "16.12.2026", "31.12.2026", "Слесарь"],
                ["Без Пола", "3003", "Дневная", "", "Пионерский лагерь", "ЗИФ", "16.12.2026", "31.12.2026", ""],
                ["Новый Сотрудник", "3002", "день", "М", "Пионер", "ЗИФ", "16.12.2026", "31.12.2026", "Слесарь"],    # дубль
                ["Касымов Улан", "3004", "Ночная", "М", "Пионерский лагерь", "Энергетика и ГЭС", "16.12.2026", "31.12.2026", ""],
                ["Плохая Дата", "3005", "Ночная", "М", "Лагерь 2700", "Рудник", "32.13.2026", "31.12.2026", ""],
                ["", "", "", "", "", "", "", "", ""]]
        raw = make_xlsx([("Заезд", rows)], date_cols=(6, 7))
        s, d = upload(com, "жюри.xlsx", raw)
        check("Файл с переставленными колонками и заголовком в 1-й строке принят", s == 200, d)
        a = {x["tab"]: x for x in d["plan"]["arrivals"]}
        check("Табельный 3001.0 → «3001», даты Excel-числа распознаны", "3001" in a and a["3001"]["start"] == "2026-12-16", a.get("3001"))
        check("Женщина в «Лагере 2700» не размещена: NO_WOMEN_FLOOR_IN_CAMP", a["3001"]["status"] == "unplaced" and a["3001"]["reason_code"] == "NO_WOMEN_FLOOR_IN_CAMP", a["3001"])
        check("«Пионер»/«день» нормализованы, сотрудник размещён", a["3002"]["status"] == "placed" and a["3002"]["camp"] == "Пионерский лагерь", a["3002"])
        check("Пустой пол · ошибка строки, а не угадывание", a["3003"]["status"] == "error", a["3003"])
        check("Дубль строки · предупреждение, одна запись", sum(1 for x in d["plan"]["arrivals"] if x["tab"] == "3002") == 1)
        check("Полный тёзка инструктора · предупреждение, записи не объединены", any("тёзка" in w for w in a["3004"].get("warnings", [])), a["3004"])
        check("Неверная дата · ошибка строки", a["3005"]["status"] == "error", a["3005"])
        check("Лист «Выезд» отсутствует · предупреждение", any("Выезд" in w for w in d["parse"]["warnings"]))

        print("Импорт: неверные файлы")
        s, d = upload(com, "old.xls", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"0" * 100)
        check("Старый .xls · понятная ошибка 400 XLS_OLD", s == 400 and d["error"]["code"] == "XLS_OLD", d)
        s, d = upload(com, "broken.xlsx", b"not a zip")
        check("Повреждённый файл · 400 BAD_FILE, без 500", s == 400 and d["error"]["code"] == "BAD_FILE", d)
        raw = make_xlsx([("Лист1", [["Что-то", "Другое"], ["1", "2"]])])
        s, d = upload(com, "nohdr.xlsx", raw)
        check("Нет строки заголовков · сообщение, ни одной записи", s == 200 and d["parse"]["arrivals"]["header_row"] is None and d["summary"]["arrivals"] == 0, d.get("parse"))

        print("Ремонт и переселение")
        s, d = req("rooms/П1-201/status", {"status": "repair", "note": "тест"}, token=com)
        check("Закрыть занятую комнату без подтверждения нельзя (409 ROOM_OCCUPIED)", s == 409 and d["error"]["code"] == "ROOM_OCCUPIED", d)
        s, rooms = req("rooms", token=com)
        occ = next(r for r in rooms["rooms"] if r["id"] == "П1-201")
        stay = next(b["occupant"] for b in occ["bed_list"] if b["occupant"])
        s, d = req("move", {"stay_id": stay["stay_id"], "bed": "П2-308-1", "reason": "тест"}, token=com)
        check("Переселение в комнату на ремонте блокируется", s == 409 and d["error"]["code"] in ("RULE_VIOLATION", "BAD_BED"), d)
        s, d = req("move", {"stay_id": stay["stay_id"], "bed": "П3-219-1", "reason": "тест"}, token=com)
        check("Мужчина на женский этаж · блокируется", s == 409, d)
        s, d = req("move", {"stay_id": stay["stay_id"], "bed": "П2-309-1", "reason": ""}, token=com)
        check("Переселение без причины · 400", s == 400, d)

        print("Спорт: лимит мест")
        s, ses = req(f"sport/sessions?from=2026-12-11&to=2026-12-11", token=com)
        target = next(x for x in ses if x["camp"] == "Лагерь 2700" and x["start"] == "17:00")
        cap = target["capacity"]
        s, people = req("login-options")
        # набираем вахтовиков «Лагеря 2700», которые 11.12 на вахте
        s, rooms = req("rooms?date=2026-12-11", token=com)
        tabs = [b["occupant"]["tab"] for r in rooms["rooms"] if r["camp"] == "Лагерь 2700" for b in r["bed_list"]
                if b["occupant"] and b["occupant"]["kind"] == "emp"][:cap + 30]
        tokens = [login("worker", tab=t) for t in tabs]

        def book(tk):
            return req("sport/book", {"session_id": target["id"]}, token=tk)

        with cf.ThreadPoolExecutor(max_workers=40) as ex:
            res = list(ex.map(book, tokens))
        ok = sum(1 for s, d in res if s == 200)
        full = sum(1 for s, d in res if s == 409 and d["error"]["code"] == "FULL")
        s, after = req(f"sport/sessions?from=2026-12-11&to=2026-12-11", token=com)
        booked = next(x for x in after if x["id"] == target["id"])["booked"]
        check(f"{len(tokens)} одновременных записей на {cap} мест: успешных ровно {cap}", ok == cap, f"ok={ok}")
        check("Остальные получили «Мест нет» (FULL)", full == len(tokens) - cap, f"full={full}")
        check("Счётчик в базе не превысил вместимость", booked == cap, booked)
        winner = next(tk for tk, (st_, _) in zip(tokens, res) if st_ == 200)
        loser = next(tk for tk, (st_, d_) in zip(tokens, res) if st_ == 409)
        s, d = book(winner)
        check("Повторная запись того же человека: «уже записаны», без второй записи", s == 200 and d.get("already"), d)
        s, d = req("sport/cancel", {"session_id": target["id"]}, token=winner)
        s, d2 = book(loser)
        check("После отмены освободившееся место можно занять", s == 200 and d2.get("ok") is True and not d2.get("already"), d2)
        p_session = next(x for x in ses if x["camp"] == "Пионерский лагерь")
        s, d = req("sport/book", {"session_id": p_session["id"]}, token=tokens[1])
        check("Запись в чужой лагерь · 403", s == 403, d)

        print("Заявки")
        s, r = req("requests", {"category": "Сантехника", "priority": "critical", "title": "Нет воды"}, token=w)
        check("Вахтовик создаёт заявку, комната определяется автоматически", s == 200 and r["room"], r)
        rid = r["id"]
        s, d = req(f"requests/{rid}/action", {"action": "done", "comment": "x"}, token=w)
        check("Вахтовик не может отметить выполнение (403)", s == 403, d)
        s, ms = req("requests/masters", token=com)
        m = next(x for x in ms if x["camp"] == "Пионерский лагерь")
        s, d = req(f"requests/{rid}/action", {"action": "assign", "assignee": m["tab"]}, token=com)
        check("Комендант назначает мастера", s == 200 and d["status"] == "assigned", d)
        mt = login("master", tab=m["tab"])
        s, d = req(f"requests/{rid}/action", {"action": "start"}, token=mt)
        s, d = req(f"requests/{rid}/action", {"action": "done"}, token=mt)
        check("Выполнение без комментария · 400", s == 400, d)
        s, d = req(f"requests/{rid}/action", {"action": "done", "comment": "Заменён кран"}, token=mt)
        check("Мастер отмечает выполнение", s == 200 and d["status"] == "done", d)
        s, d = req(f"requests/{rid}/action", {"action": "done", "comment": "ещё раз"}, token=mt)
        check("Повторное действие в неверном статусе · 409 BAD_STATE", s == 409 and d["error"]["code"] == "BAD_STATE", d)
        s, d = req(f"requests/{rid}/action", {"action": "confirm"}, token=w)
        check("Автор подтверждает, заявка закрыта, история из 5 событий", s == 200 and d["status"] == "closed" and len(d["events"]) == 5, d.get("events"))

        print("Ремонты и доступность объектов")
        s, legacy = req("issues?room=П2-308", token=com)
        check("Комната «на ремонте» из выгрузки получила запись о ремонте без выдуманных дат",
              s == 200 and len(legacy) == 1 and legacy[0]["eta"] is None and legacy[0]["started"] is None, legacy)
        s, d = req("issues", {"obj_kind": "room", "obj_id": "П2-309", "title": "x", "impact": "repair"}, token=w)
        check("Вахтовик не может отметить ремонт (403)", s == 403, d)
        s, me_w = req("me", token=w)
        wcamp = me_w["stay"]["camp"]
        s, rooms = req("rooms", token=com)
        empty = next(r for r in rooms["rooms"] if r["camp"] == wcamp and r["status"] == "work" and r["occupied"] == 0
                     and not r["issue"] and r["building"] not in ("П4",) and all(not b["next"] for b in r["bed_list"]))
        busy = next(r for r in rooms["rooms"] if r["camp"] == wcamp and r["status"] == "work" and r["occupied"] > 0 and not r["issue"])
        s, d = req("issues", {"obj_kind": "room", "obj_id": busy["id"], "title": "Течь", "impact": "repair"}, token=mt)
        check("Закрыть занятую комнату без подтверждения нельзя (409 ROOM_OCCUPIED)", s == 409 and d["error"]["code"] == "ROOM_OCCUPIED", d)
        s, rq = req("requests", {"category": "Сантехника", "priority": "high", "title": "Течь в санузле", "room": empty["id"]}, token=com)
        s, notes0 = req("notices", token=com)
        s, iss = req("issues", {"obj_kind": "room", "obj_id": empty["id"], "title": "Течь в санузле", "impact": "repair",
                                "request_id": rq["id"]}, token=mt)
        check("Мастер отмечает ремонт по заявке, комната получает статус «Идёт ремонт»", s == 200 and iss["avail"] == "repair" and iss["request_id"] == rq["id"], iss)
        iid = iss["id"]
        s, rooms = req("rooms", token=com)
        r = next(x for x in rooms["rooms"] if x["id"] == empty["id"])
        check("Комната закрыта для расселения (status=repair) и несёт сводку ремонта", r["status"] == "repair" and r["issue"]["avail"] == "repair", r["issue"])
        check("Неизвестный срок отдаётся честно: eta = null", r["issue"]["eta"] is None, r["issue"])
        s, notes1 = req("notices", token=com)
        check("Комендант получает уведомление о новом ремонте", notes1["unread"] > notes0["unread"] and any(x["issue_id"] == iid for x in notes1["items"]), notes1["unread"])
        s, wl = req("issues", token=w)
        check("Вахтовик видит ремонт в своём лагере", s == 200 and any(x["id"] == iid for x in wl))
        s, wn = req("notices", token=w)
        check("Вахтовик получает уведомление своего лагеря", any(x["issue_id"] == iid for x in wn["items"]))
        stay = next(b["occupant"] for b in busy["bed_list"] if b["occupant"] and b["occupant"]["kind"] == "emp")
        s, mc = req(f"move-candidates?stay_id={stay['stay_id']}", token=com)
        check("Кровати комнаты на ремонте не предлагаются для переселения",
              not any(c["bed"].startswith(empty["id"] + "-") for c in mc["candidates"] if c["ok"]))
        s, d = req(f"requests/{rq['id']}/action", {"action": "take"}, token=mt)
        s, i2 = req(f"issues/{iid}", token=com)
        check("Мастер взял заявку · ремонт начат, дата начала сегодня", i2["state"] == "works" and i2["started"] == "2026-12-10", i2["state"])
        s, d = req(f"issues/{iid}/action", {"action": "update", "eta": "2026-12-01"}, token=mt)
        check("Срок в прошлом не принимается (400)", s == 400, d)
        s, d = req(f"issues/{iid}/action", {"action": "update", "eta": "2026-12-14"}, token=mt)
        s, d = req(f"issues/{iid}/action", {"action": "update", "eta": "2026-12-16"}, token=mt)
        check("Перенос срока записан в историю", s == 200 and d["eta"] == "2026-12-16" and "перенесён" in d["events"][-1]["text"], d.get("events", [])[-1:])
        s, d = req(f"issues/{iid}/action", {"action": "finish", "comment": "x"}, token=login("manager"))
        check("Руководитель не меняет статус ремонта (403)", s == 403, d)
        s, d = req(f"rooms/{empty['id']}/status", {"status": "work"}, token=com)
        check("Вернуть в работу, пока идут работы, нельзя (409 REPAIR_IN_PROGRESS)", s == 409 and d["error"]["code"] == "REPAIR_IN_PROGRESS", d)
        s, d = req(f"requests/{rq['id']}/action", {"action": "done", "comment": "Заменена труба"}, token=mt)
        s, i3 = req(f"issues/{iid}", token=com)
        s, rooms = req("rooms", token=com)
        r = next(x for x in rooms["rooms"] if x["id"] == empty["id"])
        check("Заявка выполнена · ремонт завершён, но комната ещё закрыта до подтверждения",
              i3["state"] == "finished" and r["status"] == "repair" and r["issue"]["avail"] == "finished", (i3["state"], r["status"]))
        s, d = req(f"issues/{iid}/action", {"action": "confirm"}, token=mt)
        check("Мастер не может подтвердить доступность (403)", s == 403, d)
        s, d = req(f"issues/{iid}/action", {"action": "confirm"}, token=com)
        s, rooms = req("rooms", token=com)
        r = next(x for x in rooms["rooms"] if x["id"] == empty["id"])
        check("Комендант подтверждает · комната снова доступна", d["state"] == "resolved" and r["status"] == "work" and r["issue"] is None, (d["state"], r["status"]))
        check("История ремонта полная", [e["kind"] for e in d["events"]] == ["created", "start", "eta", "eta", "finish", "resolved"], [e["kind"] for e in d["events"]])
        s, a = req("issues", {"obj_kind": "room", "obj_id": empty["id"], "title": "Не греет батарея", "impact": "attention"}, token=mt)
        s, b = req("issues", {"obj_kind": "room", "obj_id": empty["id"], "title": "Замена окна", "impact": "closed", "critical": True}, token=com)
        s, rooms = req("rooms", token=com)
        r = next(x for x in rooms["rooms"] if x["id"] == empty["id"])
        check("Две неисправности: итог по худшей («Недоступно»)", r["issue"]["avail"] == "closed" and r["issue"]["count"] == 2 and r["status"] == "repair", r["issue"])
        s, d = req(f"issues/{b['id']}/action", {"action": "cancel", "comment": "Окно в порядке"}, token=com)
        s, rooms = req("rooms", token=com)
        r = next(x for x in rooms["rooms"] if x["id"] == empty["id"])
        check("Отмена ремонта: остаётся «Требует внимания», комната снова доступна", d["state"] == "cancelled" and r["issue"]["avail"] == "attention" and r["status"] == "work", r["issue"])
        s, d = req(f"issues/{a['id']}/action", {"action": "finish", "comment": "Стравил воздух"}, token=mt)
        check("Мелкая неисправность закрывается сразу, без подтверждения", d["state"] == "resolved", d["state"])
        s, fac = req("sport/facilities", token=com)
        f = next(x for x in fac if x["camp"] == wcamp)
        s, fi = req("issues", {"obj_kind": "facility", "obj_id": str(f["id"]), "title": "Ремонт пола", "impact": "repair", "eta": "2026-12-15"}, token=com)
        s, ses = req("sport/sessions", token=w)
        fut = next(x for x in ses if x["facility_id"] == f["id"] and not x["past"])
        check("Занятие в зале на ремонте помечено", fut["facility_state"]["avail"] == "repair" and fut["facility_state"]["eta"] == "2026-12-15", fut["facility_state"])
        s, d = req("sport/book", {"session_id": fut["id"]}, token=w)
        check("Запись в зал на ремонте блокируется (409 FACILITY_CLOSED)", s == 409 and d["error"]["code"] == "FACILITY_CLOSED", d)
        s, ov = req("overview", token=login("manager"))
        check("Обзор руководителя содержит сводку ремонтов по обоим лагерям", set(ov["repairs"]["camps"]) == {"Пионерский лагерь", "Лагерь 2700"} and ov["repairs"]["recent"], list(ov["repairs"]))
        s, j = req("journal?limit=200", token=com)
        check("Изменения ремонтов попали в журнал", {"Ремонт: отмечен", "Ремонт: изменение"} <= {x["action"] for x in j})
        s, d = req("notices", {"last_id": notes1["max_id"]}, token=com)
        s, n2 = req("notices", token=com)
        check("Прочитанные уведомления не считаются новыми", n2["last_seen"] >= notes1["max_id"], n2["last_seen"])
        req(f"issues/{fi['id']}/action", {"action": "cancel", "comment": "проверка завершена"}, token=com)

        print("Терминал «Взгляд»")
        import sqlite3 as _sq
        _c = _sq.connect(os.path.join(tmp, "qa.db"))
        _tab, = _c.execute("SELECT tab FROM employees WHERE camp='Пионерский лагерь' LIMIT 1").fetchone()
        _sid, = _c.execute("SELECT s.id FROM sessions s JOIN facilities f ON f.id=s.facility_id WHERE f.name='Фитнес-зал' AND f.camp='Пионерский лагерь' AND s.date='2026-12-10' LIMIT 1").fetchone()
        _c.execute("INSERT INTO bookings(session_id,tab,status,created,updated) VALUES(?,?,'booked','x','x')", (_sid, _tab))
        _c.commit(); _c.close()
        DK = {"X-Device-Key": "altyn-demo-device"}
        s, d = req("device/pass", {"tab": _tab, "facility": "Фитнес-зал"}, headers=DK)
        check("Проход по взгляду отмечает явку по записи", s == 200 and d["result"] == "attended", d)
        s, d = req("device/pass", {"tab": _tab, "facility": "Фитнес-зал"}, headers=DK)
        check("Повторный проход не дублирует отметку", s == 200 and d["result"] == "attended" and d["already"], d)
        s, d = req("device/pass", {"tab": _tab, "facility": "Футбол"}, headers=DK)
        check("Проход на объект без записи помечен «нет записи»", s == 200 and d["result"] == "no_booking", d)
        s, j = req("journal?limit=50", token=com)
        check("Проходы попали в журнал", {"Проход по взгляду", "Проход без записи"} <= {x["action"] for x in j})
        s, d = req("device/pass", {"tab": "1", "facility": "Фитнес-зал"})
        check("Проход без ключа устройства · 401", s == 401, d)
        s, d = req("device/pass", {"tab": "999999", "facility": "Фитнес-зал"}, headers={"X-Device-Key": "altyn-demo-device"})
        check("Неизвестный табельный · 404", s == 404, d)

        print("Журнал и резервные копии")
        s, j = req("journal?limit=500", token=com)
        acts = {x["action"] for x in j}
        check("Журнал фиксирует вход, заявку и действие по заявке", {"Вход", "Заявка создана", "Заявка: действие"} <= acts, acts)
        s, d = req("journal", token=w)
        check("Вахтовик журнал не видит (403), отказ записан", s == 403)
        s, j2 = req("journal?limit=500", token=com)
        check("Отказ в доступе попал в журнал", any(x["action"] == "Отказ в доступе" for x in j2))
        s, v = req("journal/verify", token=com)
        check("Цепочка журнала цела", s == 200 and v["ok"] and v["checked"] > 5, v)
        s, b = req("backups", {}, token=com)
        check("Резервная копия создаётся из интерфейса", s == 200 and b["bytes"] > 10000, b)
        s, lst = req("backups", token=com)
        check("Список копий содержит новую", any(x["name"] == b["name"] for x in lst))
        dbp = os.path.join(tmp, "qa.db")
        import sqlite3
        c = sqlite3.connect(dbp)
        c.execute("UPDATE journal SET details='подделка' WHERE id=(SELECT min(id) FROM journal WHERE hash IS NOT NULL)")
        c.commit(); c.close()
        s, v = req("journal/verify", token=com)
        check("Подделка записи журнала обнаруживается", s == 200 and v["ok"] is False and "изменена" in v["message"], v)
        srv.terminate(); srv.wait(5)
        rr = subprocess.run([sys.executable, os.path.join(ROOT, "server.py"), "restore", os.path.join(tmp, "bk", b["name"])],
                            env=env, capture_output=True, text=True)
        check("Восстановление из копии выполняется", rr.returncode == 0, rr.stderr)
        code = ("import sys,os;sys.path.insert(0,%r);import server;c=server.connect();print(server.journal_verify(c)['ok'])" % ROOT)
        vr = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True)
        check("После восстановления журнал снова цел", vr.stdout.strip() == "True", vr.stdout + vr.stderr)
    finally:
        srv.terminate()
        srv.wait(5)
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    print(f"\nИтого: {passed} из {len(RESULTS)} проверок пройдено")
    sys.exit(0 if passed == len(RESULTS) else 1)


if __name__ == "__main__":
    main()
