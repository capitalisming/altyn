/* Запуск без сервера (GitHub Pages): запросы к /api/ обрабатывает Python в браузере.
   На обычном сервере файл ничего не делает. Чтобы сбросить данные: добавьте к адресу ?reset=1 */
(() => {
  const on = /\.github\.io$/.test(location.hostname) || /[?&]browser=1/.test(location.search);
  if (!on) return;
  const reset = /[?&]reset=1/.test(location.search);
  const veil = document.createElement('div');
  veil.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#121212;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;font:400 15px/1.4 Onest,system-ui,sans-serif;transition:opacity .4s';
  veil.innerHTML = '<img src="brand/logo-color-white.svg" alt="Альянс Алтын" style="height:54px"><div id="boot-t" style="color:rgba(255,255,255,.64)">Запускаем сервер лагеря</div><div style="width:200px;height:3px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden"><i id="boot-b" style="display:block;height:100%;width:8%;background:#FCB018;transition:width .6s"></i></div>';
  document.addEventListener('DOMContentLoaded', () => document.body.append(veil));
  const steps = ['Загружаем Python', 'Подключаем базу данных', 'Копируем программу и данные', 'Запускаем сервер лагеря'];
  const worker = new Worker('pyworker.js');
  const wait = {};
  let seq = 0, ok, bad;
  const ready = new Promise((a, b) => { ok = a; bad = b; });
  worker.onmessage = ev => {
    const m = ev.data;
    if (m.type === 'progress') {
      const t = document.getElementById('boot-t'), b = document.getElementById('boot-b');
      if (t) t.textContent = m.text;
      if (b) b.style.width = (20 + steps.indexOf(m.text) * 25) + '%';
    } else if (m.type === 'ready') {
      ok();
      veil.style.opacity = '0';
      setTimeout(() => veil.remove(), 450);
    } else if (m.type === 'fail') {
      bad(new Error(m.text));
      const t = document.getElementById('boot-t');
      if (t) t.textContent = 'Не удалось запустить. Проверьте интернет и обновите страницу';
    } else if (m.type === 'result') {
      wait[m.id](m.out);
      delete wait[m.id];
    }
  };
  worker.postMessage({ type: 'init', base: new URL('./', location.href).href, reset });
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const path = url.replace(location.origin, '');
    if (!path.startsWith('/api/')) return real(input, init);
    await ready;
    let body = init.body ?? null;
    if (typeof body === 'string') body = new TextEncoder().encode(body);
    else if (body instanceof Blob) body = new Uint8Array(await body.arrayBuffer());
    else if (body instanceof ArrayBuffer) body = new Uint8Array(body);
    const headers = {};
    new Headers(init.headers || {}).forEach((v, k) => { headers[k] = v; });
    const id = ++seq;
    const out = await new Promise(res => { wait[id] = res; worker.postMessage({ type: 'call', id, method: (init.method || 'GET').toUpperCase(), path, headers, body }); });
    return new Response(out[2], { status: out[0], headers: { 'Content-Type': out[1] } });
  };
})();
