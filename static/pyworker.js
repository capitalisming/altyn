/* Сервер лагеря внутри браузера: Python (Pyodide) + SQLite, те же server.py и данные.
   База хранится в IndexedDB браузера, поэтому изменения остаются после перезагрузки страницы. */
importScripts('https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js');

let py = null, api = null, syncTimer = 0;
const say = text => postMessage({ type: 'progress', text });
const sync = populate => new Promise((ok, no) => py.FS.syncfs(populate, e => (e ? no(e) : ok())));
const mkdirs = dir => { let p = ''; for (const s of dir.split('/').filter(Boolean)) { p += '/' + s; try { py.FS.mkdir(p); } catch { /* уже есть */ } } };

async function init({ base, reset }) {
  say('Загружаем Python');
  py = await loadPyodide();
  say('Подключаем базу данных');
  await py.loadPackage('sqlite3');
  say('Копируем программу и данные');
  const manifest = await (await fetch(base + 'pyfiles.json')).json();
  await Promise.all(manifest.files.map(async f => {
    const buf = new Uint8Array(await (await fetch(base + f.url)).arrayBuffer());
    mkdirs(f.path.slice(0, f.path.lastIndexOf('/')));
    py.FS.writeFile(f.path, buf);
  }));
  mkdirs('/persist');
  py.FS.mount(py.FS.filesystems.IDBFS, {}, '/persist');
  await sync(true);
  let stamp = '';
  try { stamp = py.FS.readFile('/persist/version', { encoding: 'utf8' }); } catch { /* первая загрузка */ }
  if (reset || stamp !== manifest.version) {
    for (const f of ['altyn.db', 'altyn.db-wal', 'altyn.db-shm', 'altyn.db-journal']) { try { py.FS.unlink('/persist/' + f); } catch { /* нет файла */ } }
    py.FS.writeFile('/persist/version', manifest.version);
  }
  say('Запускаем сервер лагеря');
  py.runPython(`
import os, sys
os.environ["ALTYN_DB"] = "/persist/altyn.db"
os.environ["ALTYN_BACKUPS"] = "/tmp/backups"
sys.path.insert(0, "/app")
import browser_api
browser_api.start()
`);
  api = py.pyimport('browser_api');
  await sync(false);
}

onmessage = async ev => {
  const m = ev.data;
  if (m.type === 'init') {
    try { await init(m); postMessage({ type: 'ready' }); } catch (e) { postMessage({ type: 'fail', text: String(e) }); }
  } else if (m.type === 'call') {
    let out;
    try { out = JSON.parse(api.call(m.method, m.path, JSON.stringify(m.headers), m.body)); }
    catch (e) { out = [500, 'application/json', JSON.stringify({ error: { code: 'INTERNAL', message: 'Ошибка сервера. Данные не изменены', details: String(e) } })]; }
    postMessage({ type: 'result', id: m.id, out });
    if (m.method !== 'GET') { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(false).catch(() => {}), 400); }
  }
};
