"""Мост для запуска сервера внутри браузера (Pyodide). Те же правила и та же база, без сети.
Вызывается из static/pyworker.js: call(метод, путь, заголовки_json, тело) -> JSON [статус, тип, текст]."""
import io
import json

import server


class _Headers(dict):
    def __init__(self, d):
        super().__init__({k.lower(): v for k, v in d.items()})

    def get(self, k, default=None):
        return super().get(k.lower(), default)

    def __getitem__(self, k):
        return super().__getitem__(k.lower())


class _Call(server.Handler):
    """Обработчик без сокета: берёт запрос из аргументов, ответ складывает в self.out."""

    def __init__(self, method, path, headers, body):
        self.command, self.path = method, path
        self.headers = _Headers({**headers, "Content-Length": str(len(body))})
        self.rfile = io.BytesIO(body)
        self.out = (500, "application/json", "{}")

    def _send(self, status, body, ctype="application/json; charset=utf-8", extra=None):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False, default=str).encode()
        self.out = (status, ctype, data.decode("utf-8", "replace"))


def start():
    server.init_db()


def call(method, path, headers_json, body):
    h = _Call(method, path, json.loads(headers_json or "{}"), bytes(body) if body is not None else b"")
    h._dispatch(method)
    return json.dumps(h.out, ensure_ascii=False)
