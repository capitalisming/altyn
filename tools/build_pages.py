#!/usr/bin/env python3
"""Собирает папку _site для GitHub Pages: интерфейс, server.py с мостом и данные для запуска в браузере."""
import hashlib
import json
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "_site")

if os.path.isdir(OUT):
    shutil.rmtree(OUT)
shutil.copytree(os.path.join(ROOT, "static"), OUT)
files, h = [], hashlib.sha1()
src = [("server.py", "/app/server.py"), ("browser_api.py", "/app/browser_api.py")]
for dp, _, names in os.walk(os.path.join(ROOT, "data")):
    for n in sorted(names):
        rel = os.path.relpath(os.path.join(dp, n), ROOT)
        src.append((rel, "/app/" + rel.replace(os.sep, "/")))
for rel, dest in sorted(src):
    to = os.path.join(OUT, "py", rel)
    os.makedirs(os.path.dirname(to), exist_ok=True)
    shutil.copy(os.path.join(ROOT, rel), to)
    h.update(open(to, "rb").read())
    files.append({"url": "py/" + rel.replace(os.sep, "/"), "path": dest})
with open(os.path.join(OUT, "pyfiles.json"), "w", encoding="utf-8") as f:
    json.dump({"version": h.hexdigest()[:16], "files": files}, f, ensure_ascii=False)
open(os.path.join(OUT, ".nojekyll"), "w").close()
print("Собрано:", len(files), "файлов, версия", h.hexdigest()[:16])
