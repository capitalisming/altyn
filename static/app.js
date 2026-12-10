/* Альянс Алтын · Лагеря. Клиент без фреймворков и CDN, работает в локальной сети без интернета. */
'use strict';

// ───────────────────────── базовые утилиты ─────────────────────────
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* приватный режим */ } },
};
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const pd = iso => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmtD = iso => iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '';
const fmtDs = iso => iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) : '';
const fmtDL = iso => { if (!iso) return ''; const d = pd(iso); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
const fmtDT = iso => iso ? fmtDs(iso) + ' ' + iso.slice(11, 16) : '';
const wd = iso => WD[pd(iso).getUTCDay()];
const addDays = (iso, n) => { const d = pd(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const plural = (n, f) => { const a = Math.abs(n) % 100, b = a % 10; return n + ' ' + (a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]); };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const short = fio => { const p = String(fio || '').split(' '); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : fio; };
const CAMP_P = 'Пионерский лагерь', CAMP_L = 'Лагерь 2700';
// Лагеря: официальные названия и высота.
const CAMP_INFO = {
  [CAMP_P]: { name: 'Пионерский лагерь', short: 'Пионерский', sub: '1800 м', alt: '1800 м' },
  [CAMP_L]: { name: 'Рудничный лагерь', short: 'Рудничный', sub: '2700 м', alt: '2700 м' },
};
const campShort = c => CAMP_INFO[c]?.short || c;
const campName = c => CAMP_INFO[c]?.name || c;
const campSub = c => CAMP_INFO[c]?.sub || '';
const campAlt = c => CAMP_INFO[c]?.alt || '';
// Корпуса: назначение из Приложения 1 кейса.
const BLD = {
  'П1': ['Инженеры и руководители', 'ИТР'], 'П2': ['Фабрика, энергетика, ремонт', 'Фабрика'],
  'П3': ['Транспорт и хозслужба', 'Транспорт'], 'П4': ['Гости и подрядчики', 'Гостевой'],
  'Л1': ['Рудник, дневная смена', 'Рудник, день'], 'Л2': ['Рудник, ночная смена', 'Рудник, ночь'],
};
const bldName = b => BLD[b]?.[0] || b;
const bldShort = b => BLD[b]?.[1] || b;
const roomNo = id => String(id || '').split('-').slice(1).join('-') || id;
const roomBld = id => String(id || '').split('-')[0];
const roomLabel = id => BLD[roomBld(id)] ? `комн. ${roomNo(id)} · ${bldShort(roomBld(id))}` : id;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ───────────────────────── иконки (линейные, 1.6px, сетка 24) ─────────────────────────
const IC = {
  gauge: '<path d="M12 14l3.5-3.5"/><path d="M3.3 17a9 9 0 1 1 17.4 0"/><circle cx="12" cy="14" r="1.2"/>',
  bed: '<path d="M2 18V6M2 14h20v4M22 14v-2a3 3 0 0 0-3-3h-8v5"/><circle cx="6.5" cy="11" r="2"/>',
  users: '<path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20"/><circle cx="10" cy="8" r="3.5"/><path d="M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.6a3.5 3.5 0 0 1 0 6.8"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-7.3 7.3a2.1 2.1 0 0 1-3-3L18 10l-1.3-1.3a4 4 0 0 1-5-5L13.5 2 10 5.5"/><path d="M14.7 6.3L17 4"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
  home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15v2M11 11v6M15 7v10M19 12v5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  checkc: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  xc: '<circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 13h8M8 17h8M11 9H8"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
  door: '<path d="M14 21V4a1 1 0 0 0-1.2-1l-7 1.6A1 1 0 0 0 5 5.6V21M3 21h18M18 21V5h-4M10.5 12.5v.01"/>',
  move: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
  layers: '<path d="M12 2l10 5-10 5L2 7z"/><path d="M2 17l10 5 10-5M2 12l10 5 10-5"/>',
  mountain: '<path d="M3 20l6.5-11 4 6.5 2.5-4 5 8.5z"/><path d="M8 11.5l1.5 1.5 1.5-1.5"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  wifioff: '<path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 4.2-2.7M10.7 5.1A15 15 0 0 1 22 8.8M5 12.6a10 10 0 0 1 5.2-2.8M19 12.6a10 10 0 0 0-2-1.4M12 20h.01"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20c1 0 1.7-.8 1.7-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7h2A5.5 5.5 0 0 0 22 11c0-5-4.5-9-10-9z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 14.5 6 8"/><path d="M10.3 20.5a2 2 0 0 0 3.4 0"/>',
  barrier: '<rect x="3" y="6" width="18" height="6" rx="1"/><path d="M8 6l-3.5 6M14 6l-3.5 6M20 6l-3.5 6M6 12v8M18 12v8M4 20h4M16 20h4"/>',
};
const ic = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ''}</svg>`;

// ───────────────────────── состояние ─────────────────────────
const S = {
  token: store.get('altyn.token'),
  user: JSON.parse(store.get('altyn.user') || 'null'),
  meta: null,
  online: true,
  view: 0,
  timers: [],
  cache: {},
};

const NAV = {
  worker: [['home', 'Моя вахта', 'home'], ['sport', 'Спорт', 'dumbbell'], ['requests', 'Заявки', 'wrench'], ['repairs', 'Ремонты', 'barrier']],
  commandant: [['overview', 'Обзор', 'gauge'], ['rooms', 'Комнаты', 'bed'], ['repairs', 'Ремонты', 'barrier'], ['allocation', 'Расселение', 'users'], ['requests', 'Заявки', 'wrench'], ['stats', 'Спорт', 'dumbbell'], ['journal', 'Журнал', 'shield']],
  master: [['requests', 'Заявки', 'wrench'], ['repairs', 'Ремонты', 'barrier'], ['rooms', 'Комнаты', 'bed']],
  instructor: [['sport', 'Занятия', 'dumbbell'], ['stats', 'Посещаемость', 'chart'], ['repairs', 'Ремонты', 'barrier']],
  manager: [['overview', 'Обзор', 'gauge'], ['rooms', 'Комнаты', 'bed'], ['repairs', 'Ремонты', 'barrier'], ['requests', 'Заявки', 'wrench'], ['stats', 'Спорт', 'dumbbell'], ['journal', 'Журнал', 'shield']],
};
const TITLES = {
  home: ['Моя вахта', 'Комната, даты и записи'], overview: ['Обзор', 'Оперативная обстановка двух лагерей'],
  rooms: ['Комнаты', 'Жилой фонд и занятость'], allocation: ['Расселение', 'Загрузка списка и распределение'],
  requests: ['Заявки', 'Ремонт и неисправности'], repairs: ['Ремонты', 'Где идут работы и что недоступно'], sport: ['Спорт', 'Расписание и запись'],
  stats: ['Спорт', 'Загрузка залов и посещаемость'], journal: ['Журнал', 'Кто и что сделал в системе'], system: ['Дизайн-система', 'Токены и компоненты интерфейса'],
};

// ───────────────────────── API ─────────────────────────
async function api(path, { method = 'GET', body, raw, headers = {}, retries } = {}) {
  const opts = { method, headers: { ...headers } };
  if (S.token) opts.headers.Authorization = 'Bearer ' + S.token;
  if (raw) opts.body = raw;
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  retries = retries ?? (method === 'GET' ? 2 : 0);
  for (let i = 0; ; i++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), raw ? 60000 : 15000);
    let r;
    try {
      r = await fetch('/api/' + path, { ...opts, signal: ctl.signal });
    } catch (e) {
      clearTimeout(t);
      if (i < retries) { await sleep(600 * (i + 1)); continue; }
      setOnline(false);
      const err = new Error('Сервер лагеря недоступен. Проверьте подключение к сети');
      err.code = 'OFFLINE';
      throw err;
    }
    clearTimeout(t);
    setOnline(true);
    const data = await r.json().catch(() => ({}));
    if (r.ok) return data;
    if (r.status === 503 && i < retries) { await sleep(800 * (i + 1)); continue; }
    const err = new Error(data.error?.message || `Ошибка ${r.status}`);
    Object.assign(err, { status: r.status, code: data.error?.code, details: data.error?.details });
    if (r.status === 401 && path !== 'login') { logout(true); }
    throw err;
  }
}

let pingTimer = null;
function setOnline(v) {
  if (S.online === v) return;
  S.online = v;
  $('#offline').classList.toggle('on', !v);
  $$('.conn').forEach(c => { c.classList.toggle('off', !v); $('span', c).textContent = v ? 'Сервер на связи' : 'Нет связи'; });
  if (!v && !pingTimer) {
    pingTimer = setInterval(async () => {
      try { const r = await fetch('/api/health'); if (r.ok) { setOnline(true); clearInterval(pingTimer); pingTimer = null; toast('success', 'Связь восстановлена', 'Данные обновлены'); route(); } } catch { /* ждём */ }
    }, 4000);
  }
}

// ───────────────────────── UI-примитивы ─────────────────────────
function toast(type, title, text = '', ms = 4200) {
  const icon = { success: 'checkc', error: 'alert', warning: 'info', info: 'info' }[type] || 'info';
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${ic(icon)}<div><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}</div>`;
  $('#toasts').append(el);
  setTimeout(() => { el.style.transition = 'opacity .2s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 220); }, ms);
}

let drawerEl = null, drawerScrim = null, lastFocus = null;
function openDrawer(html, { wide = false, onClick } = {}) {
  closeDrawer(true);
  lastFocus = document.activeElement;
  drawerScrim = document.createElement('div');
  drawerScrim.className = 'scrim';
  drawerScrim.onclick = () => closeDrawer();
  drawerEl = document.createElement('aside');
  drawerEl.className = 'drawer' + (wide ? ' wide' : '');
  drawerEl.setAttribute('role', 'dialog');
  drawerEl.setAttribute('aria-modal', 'true');
  drawerEl.innerHTML = html;
  document.body.append(drawerScrim, drawerEl);
  requestAnimationFrame(() => { drawerScrim.classList.add('on'); drawerEl.classList.add('on'); });
  drawerEl.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return closeDrawer();
    onClick && onClick(e);
  });
  setTimeout(() => (drawerEl?.querySelector('[autofocus]') || drawerEl?.querySelector('button, input, select, textarea'))?.focus(), 60);
  return drawerEl;
}
function setDrawer(html) { if (drawerEl) drawerEl.innerHTML = html; }
function closeDrawer(instant) {
  if (!drawerEl) return;
  const d = drawerEl, s = drawerScrim;
  drawerEl = drawerScrim = null;
  if (instant) { d.remove(); s.remove(); return; }
  d.classList.remove('on'); s.classList.remove('on');
  setTimeout(() => { d.remove(); s.remove(); }, 240);
  lastFocus?.focus?.();
}
function drawerHead(title, sub = '', extra = '') {
  return `<div class="drawer-h"><div class="grow"><div class="row wrap" style="gap:10px"><h2>${title}</h2>${extra}</div>${sub ? `<div class="muted small" style="margin-top:4px">${sub}</div>` : ''}</div>
  <button class="btn ghost icon" data-close aria-label="Закрыть">${ic('x')}</button></div>`;
}

function dialog({ title, body = '', ok = 'Подтвердить', cancel = 'Отмена', danger = false, input = null }) {
  return new Promise(resolve => {
    const scrim = document.createElement('div');
    scrim.className = 'scrim modal-scrim';
    const m = document.createElement('div');
    m.className = 'modal';
    m.setAttribute('role', 'alertdialog');
    m.setAttribute('aria-modal', 'true');
    m.innerHTML = `<h2>${esc(title)}</h2><div class="small muted" style="font-size:14px">${body}</div>
      ${input ? `<div class="field" style="margin-top:16px"><label for="dlg-in">${esc(input.label)}</label>
        <textarea class="textarea" id="dlg-in" rows="3" placeholder="${esc(input.placeholder || '')}">${esc(input.value || '')}</textarea>
        <div class="err" hidden>${ic('alert', 'sm')}<span>Заполните поле</span></div></div>` : ''}
      <div class="actions"><button class="btn outline" data-v="0">${esc(cancel)}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div>`;
    document.body.append(scrim, m);
    requestAnimationFrame(() => { scrim.classList.add('on'); m.classList.add('on'); });
    const done = v => {
      if (v && input && input.required && !$('#dlg-in', m).value.trim()) { $('.err', m).hidden = false; $('#dlg-in', m).focus(); return; }
      const val = input ? $('#dlg-in', m).value.trim() : true;
      m.classList.remove('on'); scrim.classList.remove('on');
      setTimeout(() => { m.remove(); scrim.remove(); }, 200);
      document.removeEventListener('keydown', key);
      resolve(v ? val : null);
    };
    const key = e => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', key);
    m.onclick = e => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1'); };
    scrim.onclick = () => done(false);
    setTimeout(() => (input ? $('#dlg-in', m) : $('[data-v="1"]', m)).focus(), 50);
  });
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && drawerEl && !$('.modal')) closeDrawer();
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const s = $('#content [data-search]'); if (s) { e.preventDefault(); s.focus(); }
  }
});

const state = (kind, title, text = '', action = '') => {
  const g = { empty: 'box', error: 'alert', denied: 'lock', offline: 'wifioff', success: 'checkc', search: 'search', off: 'cal' }[kind] || 'info';
  return `<div class="state ${kind === 'error' || kind === 'offline' ? 'error' : kind === 'success' ? 'success' : ''}">
    <div class="glyph">${ic(g)}</div><h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ''}${action}</div>`;
};
const errorState = e => e.code === 'OFFLINE'
  ? state('offline', 'Сервер недоступен', 'Нет связи с сервером лагеря. Повторите, когда сеть восстановится.', `<button class="btn primary" data-retry>${ic('refresh')}Повторить</button>`)
  : e.status === 403 ? state('denied', 'Нет доступа', esc(e.message))
    : state('error', 'Не удалось загрузить данные', esc(e.message), `<button class="btn outline" data-retry>${ic('refresh')}Повторить</button>`);
const skel = (h = 16, w = '100%', r = 8) => `<div class="skel" style="height:${h}px;width:${w};border-radius:${r}px"></div>`;
const skelPage = () => `<div class="stack" style="gap:16px">${skel(120, '100%', 24)}<div class="grid g3">${skel(180, '100%', 24)}${skel(180, '100%', 24)}${skel(180, '100%', 24)}</div>${skel(320, '100%', 24)}</div>`;

const shiftChip = s => s === 'Дневная' ? `<span class="shift day"><i></i>Дневная</span>` : s === 'Ночная' ? `<span class="shift night"><i></i>Ночная</span>` : s ? `<span class="shift none">${esc(s)}</span>` : `<span class="shift none">Без смены</span>`;
const prioChip = p => { const l = { critical: 'Критическая', high: 'Высокая', normal: 'Обычная' }[p] || p; return `<span class="prio ${p}"><i></i>${l}</span>`; };
const REQ_ST = {
  new: ['Новая', 'yellow', 'plus'], assigned: ['Назначена', 'outline', 'user'], in_progress: ['В работе', 'dark', 'wrench'],
  done: ['Выполнена · ждёт подтверждения', 'success', 'check'], closed: ['Закрыта', 'muted', 'checkc'], rejected: ['Отклонена', 'muted', 'ban'],
};
const reqBadge = s => { const [l, c, i] = REQ_ST[s] || [s, '', 'info']; return `<span class="badge ${c}">${ic(i)}${l}</span>`; };
const roomStatus = r => r.issue ? avBadge(r.issue.avail) : r.status === 'repair' ? avBadge('repair') : avBadge('ok');
function dueText(r) {
  if (!r.due || ['closed', 'rejected', 'done'].includes(r.status)) return '';
  const h = Math.round((new Date(r.due) - new Date(S.now || r.created)) / 36e5);
  if (r.overdue) return `<span class="due over">${ic('clock', 'sm')} Просрочена на ${plural(Math.max(1, -h), ['час', 'часа', 'часов'])}</span>`;
  return `<span class="due">${ic('clock', 'sm')} Срок ${fmtDT(r.due)}</span>`;
}
function countUp(root) {
  if (reduced()) return;
  $$('[data-count]', root).forEach(el => {
    const to = +el.dataset.count; if (!to) return;
    const t0 = performance.now(), dur = 520;
    const f = t => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
}
const bedsHtml = r => `<span class="beds">${r.bed_list.map(b => {
  let c = 'bed';
  if (r.status === 'repair') c += b.occupant ? ' bad' : ' repair';
  else if (b.occupant) c += b.occupant.kind === 'guest' ? ' guest' : ' occ';
  else if (b.assigned.length) c += ' reserved';
  return `<i class="${c}"></i>`;
}).join('')}</span>`;

// ───────────────────────── оболочка, маршрутизация ─────────────────────────
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [page, qs] = h.split('?');
  return { page: page || '', q: Object.fromEntries(new URLSearchParams(qs || '')) };
}
function go(page, q = {}) {
  const qs = new URLSearchParams(q).toString();
  location.hash = '/' + page + (qs ? '?' + qs : '');
}
window.addEventListener('hashchange', route);

function shell() {
  const u = S.user, nav = NAV[u.role] || [];
  const initials = (u.name || '').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();
  $('#root').innerHTML = `<div class="app">
    <aside class="sidebar">
      <a class="brand" href="#/${nav[0][0]}" aria-label="На главную"><img class="full" src="brand/logo-color-white.svg" alt="Альянс Алтын"><img class="mark" src="brand/favicon-color.svg" alt=""><span>Вахтовые лагеря · Джеруй</span></a>
      <nav class="nav" aria-label="Разделы">${nav.map(([p, l, i]) => `<a href="#/${p}" data-nav="${p}" title="${l}">${ic(i)}<span>${l}</span></a>`).join('')}</nav>
      <div class="sidebar-foot">
        <div class="conn${S.online ? '' : ' off'}"><i></i><span>${S.online ? 'Сервер на связи' : 'Нет связи'}</span></div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <img src="brand/favicon-color.svg" alt="" class="m-logo">
        <div class="grow"><h1 id="t-title"></h1></div>
        <span class="datepill">Данные на ${fmtD(S.meta?.today)}</span>
        <button class="bell" data-bell aria-label="Уведомления" title="Уведомления">${ic('bell')}<span class="bell-n"></span></button>
        <div class="me"><button class="avatar-btn" data-me aria-haspopup="menu" aria-expanded="false" title="${esc(u.name === u.role_name ? u.name : u.name + ', ' + u.role_name)}">${esc(initials)}</button>
          <div class="me-menu" role="menu" hidden><b>${esc(u.name)}</b><span>${u.name === u.role_name ? '' : esc(u.role_name)}${u.camp && !['commandant', 'manager'].includes(u.role) ? ' · ' + esc(campShort(u.camp)) : ''}</span>
          <a href="#/system" role="menuitem">${ic('palette', 'sm')}Дизайн-система</a><button data-logout role="menuitem">${ic('logout', 'sm')}Выйти</button></div></div>
      </header>
      <main class="content" id="content" tabindex="-1"></main>
      <div class="dither" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    </div>
    <nav class="tabbar" aria-label="Разделы">${nav.map(([p, l, i]) => `<a href="#/${p}" data-nav="${p}">${ic(i)}<span>${l}</span></a>`).join('')}</nav>
  </div>`;
  $('#root').onclick = null;   // снимаем обработчик экрана входа
  $$('[data-logout]').forEach(b => b.onclick = () => logout());
  $('[data-bell]').onclick = () => openNotices();
  S.noticeMax = null;
  pollNotices(true);
  clearInterval(S.noticeTimer);
  S.noticeTimer = setInterval(() => { if (document.visibilityState === 'visible' && S.online) pollNotices(); }, 30000);
  const meBtn = $('[data-me]'), menu = $('.me-menu');
  meBtn.onclick = e => { e.stopPropagation(); const open = menu.hidden; menu.hidden = !open; meBtn.setAttribute('aria-expanded', String(open)); };
  document.addEventListener('click', e => { if (!e.target.closest('.me')) { menu.hidden = true; meBtn.setAttribute('aria-expanded', 'false'); } });
}

async function route() {
  S.timers.forEach(clearInterval); S.timers = [];
  closeDrawer(true);
  const { page, q } = parseHash();
  if (page === 'system') return pSystem(q);
  if (!S.token || !S.user) return pLogin();
  if (!S.meta) {
    try { S.meta = await api('meta'); } catch (e) { $('#root').innerHTML = `<div style="padding:48px">${errorState(e)}</div>`; $('#root').onclick = ev => ev.target.closest('[data-retry]') && route(); return; }
  }
  if (!$('.app') || $('.app').dataset.role !== S.user.role) { shell(); $('.app').dataset.role = S.user.role; }
  const nav = NAV[S.user.role];
  const allowed = nav.map(n => n[0]);
  const p = allowed.includes(page) ? page : null;
  if (!p) { if (!page) return go(allowed[0]); }
  $$('[data-nav]').forEach(a => { if (a.dataset.nav !== p) a.removeAttribute('aria-current'); else a.setAttribute('aria-current', 'page'); });
  const el = $('#content');
  el.onclick = null; el.oninput = null; el.onchange = null; el.onkeydown = null;
  el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
  const [title] = TITLES[p] || ['Нет доступа'];
  const tt = p === 'sport' && S.user.role === 'instructor' ? 'Занятия' : p === 'stats' && S.user.role === 'instructor' ? 'Посещаемость' : title;
  $('#t-title').textContent = tt;
  document.title = `${tt} · Альянс Алтын`;
  if (S.lastPage !== p) { window.scrollTo(0, 0); S.lastPage = p; }
  const v = ++S.view;
  if (!p) { el.innerHTML = state('denied', 'Раздел недоступен', `Роль «${esc(S.user.role_name)}» не имеет доступа к этому разделу.`, `<a class="btn primary" href="#/${allowed[0]}">Перейти в «${nav[0][1]}»</a>`); return; }
  const pages = { home: pHome, overview: pOverview, rooms: pRooms, allocation: pAllocation, requests: pRequests, repairs: pRepairs, sport: S.user.role === 'instructor' ? pInstructor : pSport, stats: pStats, journal: pJournal };
  try {
    await pages[p](el, q, v);
  } catch (e) {
    if (v !== S.view) return;
    console.error(e);
    el.innerHTML = errorState(e);
    el.onclick = ev => ev.target.closest('[data-retry]') && route();
  }
  updateBadges();
}
const alive = v => v === S.view;

async function updateBadges() {
  try {
    const r = S.user.role;
    let n = 0;
    if (r === 'commandant') n = (await api('requests?status=new,done')).length;
    else if (r === 'master') n = (await api('requests?status=new,assigned')).length;
    else if (r === 'worker') n = (await api('requests?status=done')).length;
    else return;
    $$('[data-nav="requests"]').forEach(a => { $('.count', a)?.remove(); if (n) a.insertAdjacentHTML('beforeend', `<span class="count">${n}</span>`); });
  } catch { /* не критично */ }
}

async function logout(expired) {
  if (!expired) { try { await api('logout', { method: 'POST' }); } catch { /* без связи выходим локально */ } }
  S.token = S.user = null; S.meta = null;
  store.set('altyn.token', null); store.set('altyn.user', null);
  if (expired) toast('warning', 'Сессия завершена', 'Войдите снова');
  if (location.hash !== '#/') location.hash = '/'; else route();
}

// ───────────────────────── Вход ─────────────────────────
const ROLE_INFO = {
  worker: ['user', 'Вахтовик', 'Комната, спорт, заявки'],
  commandant: ['door', 'Комендант', 'Фонд и расселение'],
  master: ['wrench', 'Мастер', 'Ремонтные заявки'],
  instructor: ['dumbbell', 'Инструктор', 'Занятия и явка'],
  manager: ['gauge', 'Руководитель', 'Обстановка в лагерях'],
};
async function pLogin() {
  $('#root').innerHTML = `<div class="login">
    <section class="login-art">
      <img class="logo" src="brand/logo-color-white.svg" alt="Альянс Алтын">
      ${contourSvg()}
      <h1>Вахтовые лагеря рудника Джеруй</h1>
      <div class="alt-scale"><div><b>1800<small>м</small></b><span>Пионерский лагерь</span></div><div><b>2700<small>м</small></b><span>Рудничный лагерь</span></div></div>
    </section>
    <section class="login-form">
      <div><h1 style="font-size:28px">Вход</h1><p class="muted" style="margin-top:6px">Выберите роль</p></div>
      <div class="roles" role="group" aria-label="Роль">${Object.entries(ROLE_INFO).map(([k, [i, l, d]]) => `<button class="role" data-role="${k}" aria-pressed="false">${ic(i)}<b>${l}</b><span>${d}</span></button>`).join('')}</div>
      <div id="login-step"></div>
    </section></div>`;
  let opts = null;
  try { opts = await api('login-options'); } catch (e) { $('#login-step').innerHTML = `<div class="banner danger">${ic('wifioff')}<div><b>Сервер недоступен.</b> ${esc(e.message)}</div></div>`; }
  const root = $('#root');
  root.onclick = async e => {
    const r = e.target.closest('[data-role]');
    if (r) {
      $$('[data-role]').forEach(b => b.setAttribute('aria-pressed', b === r ? 'true' : 'false'));
      return loginStep(r.dataset.role, opts);
    }
  };
}
function loginStep(role, opts) {
  const el = $('#login-step');
  let body = '';
  if (role === 'worker') {
    const ex = (opts?.sample_workers || []).slice(0, 4);
    body = `<div class="field"><label for="tab">Табельный номер</label><input class="input lg" id="tab" inputmode="numeric" autocomplete="off" placeholder="Например, 1002" autofocus>
      ${ex.length ? `<div class="hint">Сейчас на вахте, нажмите чтобы подставить:</div><div class="chips">${ex.map(w => `<button type="button" class="chip" data-tab="${esc(w.tab)}"><span class="num">${esc(w.tab)}</span><span class="cnt">${esc(short(w.fio))}</span></button>`).join('')}</div>` : ''}</div>`;
  } else if (role === 'master') {
    body = `<div class="field"><label for="tab">Мастер ремонтной службы</label><select class="select input lg" id="tab">${(opts?.masters || []).map(m => `<option value="${esc(m.tab)}">${esc(m.fio)} · ${esc(m.position)} · ${esc(campShort(m.camp))}</option>`).join('')}</select></div>`;
  } else if (role === 'instructor') {
    body = `<div class="field"><label for="ins">Инструктор</label><select class="select input lg" id="ins">${(opts?.instructors || []).map(i => `<option value="${esc(i.name)}">${esc(i.name)} · ${esc(i.facilities)}</option>`).join('')}</select></div>`;
  }
  el.innerHTML = `<form class="stack" id="lf" style="max-width:480px">${body}<div class="err" id="lerr" hidden></div>
    <button class="btn primary lg" type="submit">Войти${ic('arrow')}</button></form>`;
  el.onclick = e => { const t = e.target.closest('[data-tab]'); if (t) { e.preventDefault(); $('#tab').value = t.dataset.tab; $('#tab').removeAttribute('aria-invalid'); $('#lerr').hidden = true; $('#lf button[type=submit]').focus(); } };
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', el); btn.classList.add('loading');
    const body = { role };
    if ($('#tab')) body.tab = $('#tab').value.trim();
    if ($('#ins')) body.instructor = $('#ins').value;
    try {
      const r = await api('login', { method: 'POST', body });
      S.token = r.token; S.user = r.user;
      store.set('altyn.token', r.token); store.set('altyn.user', JSON.stringify(r.user));
      location.hash = '/' + NAV[role][0][0];
    } catch (err) {
      btn.classList.remove('loading');
      const le = $('#lerr'); le.hidden = false; le.innerHTML = `${ic('alert', 'sm')}<span>${esc(err.message)}</span>`; le.scrollIntoView({ block: 'nearest' });
      $('#tab')?.setAttribute('aria-invalid', 'true');
    }
  };
  setTimeout(() => $('#lf input, #lf select')?.focus(), 30);
}
function contourSvg() {
  // горизонтали рельефа: линии 1px, как геосетка бренда
  const paths = [];
  for (let i = 0; i < 9; i++) {
    const k = i * 22;
    paths.push(`<path d="M${-40 + k * .4} ${420 - k} C ${120 + k} ${300 - k * 1.1}, ${220 + k * .3} ${330 - k * 1.6}, ${330 + k * .2} ${210 - k * .9} S ${520 - k * .5} ${120 - k * .4}, ${640} ${150 - k * .8}" stroke="${i === 4 ? '#FCB018' : '#3a3a3a'}" stroke-width="1" fill="none"/>`);
  }
  return `<svg class="contour" viewBox="0 0 640 440" aria-hidden="true">${paths.join('')}<g fill="#FF760D"><rect x="326" y="118" width="12" height="2"/><rect x="331" y="113" width="2" height="12"/></g></svg>`;
}

function repairsPanel(rp, camp) {
  const c = rp.camps[camp] || {};
  const q = encodeURIComponent(camp);
  const stat = (n, l, f, cls = '') => `<a class="rp-s ${n ? cls : 'zero'}" href="#/repairs?f=${f}&camp=${q}"><b class="num">${n}</b><span>${l}</span></a>`;
  const recent = rp.recent.filter(e => e.camp === camp).slice(0, 3);
  return `<div class="ovo-panel-h"><h2>Ремонты и неполадки</h2><a class="btn sm ghost" href="#/repairs?camp=${q}">Все ремонты${ic('arrow', 'sm')}</a></div>
    <div class="rp-stats">${stat(c.repair + c.closed, 'на ремонте и недоступно', 'blocked', 'rep')}${stat(c.critical, 'критичных', 'critical', 'bad')}${stat(c.finished, 'ждут подтверждения', 'finished', 'rep')}${stat(c.overdue, 'срок прошёл', 'overdue', 'bad')}</div>
    ${c.unavailable?.length ? `<div class="rp-list">${c.unavailable.slice(0, 4).map(u => `<a class="rp-i" href="#/repairs?f=blocked&camp=${q}">${avBadge(u.avail)}<b>${esc(u.name || u.id)}</b><span class="muted">${esc(u.title)}</span><span class="rp-eta">${u.avail === 'finished' ? 'ждёт подтверждения' : etaText(u.eta)}</span></a>`).join('')}</div>`
      : `<p class="muted small rp-none">${ic('checkc', 'sm')} Все помещения и спортобъекты доступны</p>`}
    ${recent.length ? `<div class="rp-recent"><span class="caps muted">Последние обновления</span>${recent.map(e => `<div><span class="num muted">${fmtDT(e.ts)}</span><span><b>${esc(e.obj_name || '')}</b>: ${esc(e.text)}</span></div>`).join('')}</div>` : ''}`;
}

async function pOverview(el, q, v) {
  el.innerHTML = `<div class="ovo-hero ovo-skel">${skel(28, '320px', 999)}<div style="height:48px"></div>${skel(84, '220px', 12)}<div style="height:40px"></div>${skel(8, '100%', 4)}</div>`;
  const d = await api('overview');
  if (!alive(v)) return;
  S.now = d.now;
  const st = S.cache.ov || (S.cache.ov = { camp: 0 });
  const alerts = buildAlertsO(d, S.user.role);
  const shown = alerts.filter(a => a.lvl !== 'ok');
  const f = d.guest_forecast, peak = Math.max(...f.map(x => x.men)), cap = f[0]?.p4_beds || 0;
  const upcoming = d.sport.today.filter(s => s.end > d.now.slice(11, 16));
  const sportCap = d.sport.week?.cap || 0, sportBooked = d.sport.week?.booked || 0;

  el.innerHTML = `
  <section class="ovo-hero" aria-label="Загрузка лагеря">
    <svg class="topo" id="topo" aria-hidden="true"></svg>
    <div class="ovo-top">
      <div class="ovo-camps" role="tablist" aria-label="Лагерь">${d.camps.map((c, i) => `<button role="tab" data-camp="${i}" aria-selected="${st.camp === i}">${esc(campShort(c.camp))}<span>${c.altitude} м</span></button>`).join('')}</div>
      <span class="spacer"></span>
      <span class="ovo-live"><i></i>${d.now.slice(11, 16)}</span>
      <button class="ovo-btn" data-act="refresh" aria-label="Обновить">${ic('refresh', 'sm')}<span class="lbl">Обновить</span></button>
    </div>
    <div class="ovo-main">
      <div class="ovo-pct num"><span id="ovo-pct">0</span><small>%</small></div>
      <div class="ovo-sub" id="ovo-sub"></div>
    </div>
    <div class="ovo-bar" id="ovo-bar" role="img"><i class="occ"></i><i class="rep"></i></div>
    <div class="ovo-stats" id="ovo-stats"></div>
  </section>

  <section class="ovo-panel">
    <div class="ovo-panel-h"><h2>Требует внимания</h2><span class="badge ${shown.some(a => a.lvl === 'danger') ? 'danger' : shown.length ? 'outline' : 'success'}">${shown.length ? plural(shown.length, ['событие', 'события', 'событий']) : 'всё в норме'}</span></div>
    <div class="ovo-alerts">${alerts.map((a, i) => `<${a.go ? `a href="${a.go}"` : 'div'} class="ovo-alert ${a.lvl}" style="--i:${i}">
      <span class="ovo-ic">${ic(a.icon)}</span><span class="ovo-at"><b>${a.title}</b><span>${a.short || a.text}</span></span>${a.go ? `<span class="ovo-go">${a.btn || 'Открыть'}${ic('arrow', 'sm')}</span>` : ''}</${a.go ? 'a' : 'div'}>`).join('')}</div>
  </section>

  <section class="ovo-panel rp" id="ovo-rep" aria-label="Ремонты и неполадки"></section>

  <section class="ovo-strip">
    <a class="ovo-tile" href="#/requests"><span class="caps">Заявки</span><b class="num ${d.requests.critical ? 'bad' : ''}">${d.requests.open}</b><span>${d.requests.open ? `открыто · критических ${d.requests.critical} · просрочено ${d.requests.overdue}` : 'открытых заявок нет'}</span></a>
    <a class="ovo-tile" href="#/stats"><span class="caps">Спорт</span><b class="num">${pct(sportBooked, sportCap)}<small>%</small></b><span>мест занято на неделе${upcoming.length ? ` · ближайшее в ${upcoming[0].start}` : ''}</span></a>
    <div class="ovo-tile"><span class="caps">Гостевой корпус</span><b class="num ${peak >= cap ? 'warn' : ''}">${peak}<small>/ ${cap}</small></b><span>пик броней за 14 дней</span><span class="spark">${f.map(x => `<i style="height:${Math.max(2, x.men / Math.max(cap, peak) * 100)}%" class="${x.men >= cap ? 'full' : ''}"></i>`).join('')}</span></div>
  </section>`;

  const camps = d.camps;
  let prev = { pct: 0, occupied: 0, free: 0, unassigned: 0 };
  const show = (i, first) => {
    const c = camps[i];
    const p = pct(c.occupied, c.beds_work);
    const repairBeds = c.beds - c.beds_work;
    tween($('#ovo-pct'), first ? 0 : prev.pct, p, first ? 900 : 500);
    $('#ovo-sub').innerHTML = `Загрузка рабочего фонда <span class="dot">·</span> <span class="num">${c.occupied} / ${c.beds_work}</span> мест <span class="dot">·</span> ${esc(campName(c.camp))}`;
    const bar = $('#ovo-bar');
    bar.setAttribute('aria-label', `Проживают ${c.occupied}, на ремонте ${repairBeds}, свободно ${c.free} из ${c.beds}`);
    requestAnimationFrame(() => {
      $('.occ', bar).style.width = pct(c.occupied, c.beds) + '%';
      $('.rep', bar).style.width = repairBeds ? `max(6px, ${repairBeds / c.beds * 100}%)` : '0';
    });
    $('#ovo-stats').innerHTML = `
      <div><b class="num" data-to="${c.occupied}">${c.occupied}</b><span>Проживают</span><em>${c.shifts['Дневная']} день · ${c.shifts['Ночная']} ночь${c.guests ? ` · ${c.guests} гост.` : ''}</em></div>
      <div><b class="num" data-to="${c.free}">${c.free}</b><span>Свободно сегодня</span><em>в рабочих комнатах</em></div>
      <div title="Кровати без закреплённых сменщиков"><b class="num" data-to="${c.unassigned}">${c.unassigned}</b><span>Резерв</span><em>для новых сотрудников</em></div>
      <div class="${c.repair_rooms.length ? 'rep' : ''}"><b class="num">${c.repair_rooms.length}</b><span>${c.repair_rooms.length ? `<span class="pill">Ремонт: ${c.repair_rooms.map(r => esc(roomLabel(r))).join(', ')}</span>` : 'Ремонт'}</span><em>${c.repair_rooms.length ? 'исключены из расселения' : 'комнат на ремонте нет'}</em></div>`;
    $$('#ovo-stats [data-to]').forEach((b, k) => tween(b, first ? 0 : [prev.occupied, prev.free, prev.unassigned][k], +b.dataset.to, first ? 900 : 500));
    drawTopo($('#topo'), c.altitude === 2700 ? 14 : 10, c.altitude);
    $('#ovo-rep').innerHTML = repairsPanel(d.repairs, c.camp);
    prev = { pct: p, occupied: c.occupied, free: c.free, unassigned: c.unassigned };
  };
  show(st.camp, true);

  el.onclick = e => {
    const t = e.target.closest('[data-camp]');
    if (t) {
      const i = +t.dataset.camp; if (i === st.camp) return;
      st.camp = i;
      $$('[data-camp]', el).forEach(b => b.setAttribute('aria-selected', b === t ? 'true' : 'false'));
      return show(i, false);
    }
    if (e.target.closest('[data-act=refresh]')) route();
  };
  el.onkeydown = e => {
    if (!e.target.matches('[data-camp]') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const n = (st.camp + 1) % camps.length; $(`[data-camp="${n}"]`, el).focus(); $(`[data-camp="${n}"]`, el).click();
  };
  S.timers.push(setInterval(async () => {
    if (drawerEl || !alive(v) || document.visibilityState !== 'visible') return;
    try { const nd = await api('overview', { retries: 0 }); if (JSON.stringify(nd.camps) !== JSON.stringify(d.camps) || nd.requests.open !== d.requests.open || nd.violations.length !== d.violations.length || JSON.stringify(nd.repairs) !== JSON.stringify(d.repairs)) route(); } catch { /* индикатор связи покажет */ }
  }, 30000));
}

function tween(el, from, to, dur) {
  if (!el) return;
  if (reduced() || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

// Горизонтали рельефа: процедурные замкнутые линии вокруг двух вершин.
// Чем выше лагерь, тем больше горизонталей. Линии прорисовываются, затем по ним проходит волна.
function drawTopo(svg, rings, seed) {
  const W = 1240, H = 360;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'xMaxYMid slice');
  const rnd = (() => { let s = seed; return () => (s = (s * 9301 + 49297) % 233280) / 233280; })();
  const peaks = [{ x: 860 + rnd() * 80, y: 140 + rnd() * 50, k: 1 }, { x: 520 + rnd() * 70, y: 270 + rnd() * 40, k: .62 }];
  const harm = peaks.map(() => [1, 2, 3, 5].map(n => ({ n, a: rnd() * .22 / Math.sqrt(n), p: rnd() * 6.28 })));
  let paths = '', idx = 0;
  peaks.forEach((pk, pi) => {
    const count = Math.round(rings * pk.k * (pi ? 1.2 : 2.7));
    for (let r = 1; r <= count; r++) {
      const R = 12 + r * (pi ? 17 : 17);
      let dStr = '';
      const N = 72;
      for (let j = 0; j <= N; j++) {
        const t = j / N * Math.PI * 2;
        let m = 1;
        harm[pi].forEach(h => { m += h.a * Math.sin(h.n * t + h.p + r * .18); });
        const x = pk.x + Math.cos(t) * R * m * 1.35, y = pk.y + Math.sin(t) * R * m * .95;
        dStr += (j ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      }
      const major = r % 5 === 0;
      paths += `<path d="${dStr}Z" pathLength="1" class="${major ? 'mj' : ''}" style="--r:${r};--d:${idx * 28}ms"/>`;
      idx++;
    }
  });
  const top = peaks[0];
  svg.innerHTML = `<defs><radialGradient id="tg" cx="${top.x / W * 100}%" cy="${top.y / H * 100}%" r="60%"><stop offset="0" stop-color="#FCB018" stop-opacity=".9"/><stop offset="1" stop-color="#FCB018" stop-opacity=".25"/></radialGradient></defs>
    <g class="lines">${paths}</g>
    <g class="peak" transform="translate(${top.x} ${top.y})"><circle r="3"/><circle r="3" class="ping"/><text x="10" y="-8">${seed} м</text></g>`;
  svg.classList.remove('in'); void svg.getBoundingClientRect(); svg.classList.add('in');
}


function buildAlertsO(d, role) {
  const a = [];
  if (d.violations.length) a.push({ lvl: 'danger', icon: 'alert', title: `${plural(d.violations.length, ['человек живёт', 'человека живут', 'человек живут'])} в комнате на ремонте`, text: 'переселить: ' + d.violations.slice(0, 2).map(x => esc(x.who) + ', ' + esc(x.room)).join('; '), go: '#/rooms?filter=violation', btn: 'Переселить' });
  if (d.requests.critical) a.push({ lvl: 'danger', icon: 'wrench', title: `Критических заявок: ${d.requests.critical}`, text: 'нет воды, тепла или света, срок 4 часа', go: '#/requests?f=critical' });
  if (d.requests.overdue) a.push({ lvl: 'danger', icon: 'clock', title: `Просрочено заявок: ${d.requests.overdue}`, text: 'срок истёк', go: '#/requests?f=overdue' });
  if (d.unplaced.length) a.push({ lvl: 'danger', icon: 'users', title: `Не размещены по списку: ${d.unplaced.length}`, text: d.unplaced.slice(0, 2).map(u => `№ ${esc(u.tab)}: ${esc(u.reason)}`).join('; '), go: role === 'commandant' ? '#/allocation' : null });
  const f = d.guest_forecast, peak = Math.max(...f.map(x => x.men)), cap = f[0]?.p4_beds || 0;
  if (peak >= cap && cap) {
    const days = f.filter(x => x.men >= cap);
    a.push({ lvl: peak > cap ? 'danger' : 'warning', icon: 'alert', title: peak > cap ? `Перебор броней в гостевом корпусе: ${peak} на ${cap}` : 'Гостевой корпус загружен на 100%', text: `${fmtDs(days[0].date)}–${fmtDs(days[days.length - 1].date)}: ${peak} мужчин на ${cap} кроватей` });
  }
  d.camps.forEach(c => c.repair_rooms.forEach(r => a.push({ lvl: 'warning', icon: 'wrench', title: `Комната ${roomNo(r)} на ремонте`, text: `${bldName(roomBld(r))} · ${campName(c.camp)}`, go: `#/rooms?q=${encodeURIComponent(r)}`, btn: 'Комната' })));
  if (d.women_floor.unassigned <= 4) a.push({ lvl: 'warning', icon: 'bed', title: `Женский этаж: свободно ${d.women_floor.unassigned}`, text: d.women_floor.unassigned ? `для новых сотрудниц и гостий осталось ${plural(d.women_floor.unassigned, ['кровать', 'кровати', 'кроватей'])}` : 'свободных закреплений нет', go: '#/rooms?women=1' });
  if (d.next_change && role === 'commandant') a.push({ lvl: 'info', icon: 'file', title: `Пересменка ${fmtDs(d.next_change.date)}: список не загружен`, text: 'загрузите список отдела кадров', go: '#/allocation', btn: 'Загрузить' });
  if (d.requests.new) a.push({ lvl: 'info', icon: 'plus', title: `Без исполнителя: ${d.requests.new}`, text: 'назначьте мастера', go: '#/requests?f=new' });
  if (d.requests.waiting) a.push({ lvl: 'info', icon: 'check', title: `Ждут подтверждения: ${d.requests.waiting}`, text: 'мастер отметил выполнение', go: '#/requests?f=done' });
  if (!a.length) a.push({ lvl: 'ok', icon: 'checkc', title: 'Критических событий нет', text: 'нарушений и просроченных заявок нет' });
  return a;
}


function tween(el, from, to, dur) {
  if (!el) return;
  if (reduced() || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function buildAlerts(d, role) {
  const a = [];
  if (d.violations.length) a.push({ lvl: 'danger', icon: 'alert', title: `${plural(d.violations.length, ['человек живёт', 'человека живут', 'человек живут'])} в комнате на ремонте`, text: 'переселить: ' + d.violations.slice(0, 2).map(x => esc(x.who) + ', ' + esc(x.room)).join('; '), go: '#/rooms?filter=violation', btn: 'Переселить' });
  if (d.requests.critical) a.push({ lvl: 'danger', icon: 'wrench', title: `Критических заявок: ${d.requests.critical}`, text: 'нет воды, тепла или света, срок 4 часа', go: '#/requests?f=critical' });
  if (d.requests.overdue) a.push({ lvl: 'danger', icon: 'clock', title: `Просрочено заявок: ${d.requests.overdue}`, text: 'срок истёк', go: '#/requests?f=overdue' });
  if (d.unplaced.length) a.push({ lvl: 'danger', icon: 'users', title: `Не размещены по списку: ${d.unplaced.length}`, text: d.unplaced.slice(0, 2).map(u => `№ ${esc(u.tab)}: ${esc(u.reason)}`).join('; '), go: role === 'commandant' ? '#/allocation' : null });
  const f = d.guest_forecast, peak = Math.max(...f.map(x => x.men)), cap = f[0]?.p4_beds || 0;
  if (peak >= cap && cap) {
    const days = f.filter(x => x.men >= cap);
    a.push({ lvl: peak > cap ? 'danger' : 'warning', icon: 'alert', title: peak > cap ? `Перебор броней в гостевом корпусе: ${peak} на ${cap}` : 'Гостевой корпус загружен на 100%', text: `${fmtDs(days[0].date)}–${fmtDs(days[days.length - 1].date)}: ${peak} мужчин на ${cap} кроватей` });
  }
  d.camps.forEach(c => c.repair_rooms.forEach(r => a.push({ lvl: 'warning', icon: 'wrench', title: `Комната ${roomNo(r)} на ремонте`, text: `${bldName(roomBld(r))} · ${campName(c.camp)}`, go: `#/rooms?q=${encodeURIComponent(r)}`, btn: 'Комната' })));
  if (d.women_floor.unassigned <= 4) a.push({ lvl: 'warning', icon: 'bed', title: `Женский этаж: свободно ${d.women_floor.unassigned}`, text: d.women_floor.unassigned ? `для новых сотрудниц и гостий осталось ${plural(d.women_floor.unassigned, ['кровать', 'кровати', 'кроватей'])}` : 'свободных закреплений нет', go: '#/rooms?women=1' });
  if (d.next_change && role === 'commandant') a.push({ lvl: 'info', icon: 'file', title: `Пересменка ${fmtDs(d.next_change.date)}: список не загружен`, text: 'загрузите список отдела кадров, иначе заезд не будет расселён', go: '#/allocation', btn: 'Загрузить' });
  if (d.requests.new) a.push({ lvl: 'info', icon: 'plus', title: `Без исполнителя: ${d.requests.new}`, text: 'назначьте мастера', go: '#/requests?f=new' });
  if (d.requests.waiting) a.push({ lvl: 'info', icon: 'check', title: `Ждут подтверждения: ${d.requests.waiting}`, text: 'мастер отметил выполнение', go: '#/requests?f=done' });
  if (!a.length) a.push({ lvl: 'ok', icon: 'checkc', title: 'Критических событий нет', text: 'нарушений и просроченных заявок нет' });
  return a;
}

// ───────────────────────── Комнаты ─────────────────────────
async function pRooms(el, q, v) {
  const st = S.cache.rooms || (S.cache.rooms = { view: 'plan', camp: CAMP_P, bld: '', q: '', filter: 'all', shift: 'all', women: false, date: S.meta.today, more: false });
  if (q.filter) st.filter = q.filter;
  if (q.women) st.women = true;
  if (q.q) st.q = q.q;
  if (q.camp && [CAMP_P, CAMP_L].includes(q.camp)) { st.camp = q.camp; st.q = ''; st.bld = q.bld || ''; }
  el.innerHTML = skelPage();
  const data = await api('rooms?date=' + st.date);
  if (!alive(v)) return;
  const rooms = data.rooms;
  const canEdit = S.user.role === 'commandant';
  const FILTERS = { all: 'Все комнаты', free: 'Есть свободные места', full: 'Заполненные', repair: 'Ремонт и недоступные', attention: 'Требуют внимания', violation: 'Живут в ремонте' };
  const bstat = rs => {
    const work = rs.filter(r => r.status === 'work');
    return { beds: work.reduce((n, r) => n + r.beds, 0), occ: rs.reduce((n, r) => n + r.occupied, 0), free: work.reduce((n, r) => n + r.free, 0), repair: rs.filter(r => r.status === 'repair').length };
  };
  const draw = () => {
    const ql = st.q.trim().toLowerCase();
    const match = r => !ql || r.id.toLowerCase().includes(ql) || roomNo(r.id).startsWith(ql) || bldName(r.building).toLowerCase().includes(ql)
      || r.bed_list.some(b => b.occupant && ((b.occupant.fio || '').toLowerCase().includes(ql) || String(b.occupant.tab).startsWith(ql)));
    const pass = r => (!st.women || r.women) && (st.shift === 'all' || (st.shift === 'none' ? !r.shift : r.shift === st.shift))
      && (st.filter === 'all' || (st.filter === 'free' && r.status === 'work' && r.free > 0) || (st.filter === 'full' && r.free === 0 && r.status === 'work')
        || (st.filter === 'repair' && r.status === 'repair') || (st.filter === 'attention' && r.issue?.avail === 'attention') || (st.filter === 'violation' && r.violation));
    const campRooms = rooms.filter(r => r.camp === st.camp);
    const blds = [...new Set(campRooms.map(r => r.building))];
    if (!blds.includes(st.bld)) st.bld = blds[0];
    const extra = [st.shift !== 'all', st.women, st.date !== S.meta.today, st.filter !== 'all'].filter(Boolean).length;
    const violations = rooms.filter(r => r.violation).length;
    // при поиске ищем по обоим лагерям; без поиска показываем один корпус
    const hits = ql ? rooms.filter(r => pass(r) && match(r)) : null;
    const scope = ql ? rooms.filter(r => hits.some(h => h.building === r.building)) : campRooms.filter(r => r.building === st.bld);
    const shown = scope.filter(pass);
    el.innerHTML = `
      <div class="toolbar rooms-top">
        <div class="seg camp-seg" role="group" aria-label="Лагерь">${[CAMP_P, CAMP_L].map(c => `<button data-camp="${c}" aria-pressed="${st.camp === c && !ql}">${campShort(c)}<span class="alt">${campAlt(c)}</span></button>`).join('')}</div>
        <div class="search grow" style="max-width:320px">${ic('search')}<input class="input" data-search placeholder="Комната, сотрудник или корпус" value="${esc(st.q)}" aria-label="Поиск"><kbd>/</kbd></div>
        <span class="spacer"></span>
        <button class="btn ${extra ? 'dark' : 'ghost'}" data-more aria-expanded="${st.more ? 'true' : 'false'}">${ic('layers', 'sm')}Фильтры${extra ? ` · ${extra}` : ''}</button>
        <div class="seg" role="group" aria-label="Вид"><button data-view="plan" aria-pressed="${st.view === 'plan'}" aria-label="Схема">${ic('grid', 'sm')}</button><button data-view="list" aria-pressed="${st.view === 'list'}" aria-label="Список">${ic('list', 'sm')}</button></div>
      </div>
      ${st.more ? `<div class="filters">
        <select class="select" data-filter aria-label="Комнаты">${Object.entries(FILTERS).map(([k, l]) => `<option value="${k}" ${st.filter === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select class="select" data-shift aria-label="Смена"><option value="all">Любая смена</option><option ${st.shift === 'Дневная' ? 'selected' : ''} value="Дневная">Дневная</option><option ${st.shift === 'Ночная' ? 'selected' : ''} value="Ночная">Ночная</option><option ${st.shift === 'none' ? 'selected' : ''} value="none">Пустые</option></select>
        <input type="date" class="input" data-date value="${st.date}" min="${S.meta.today}" max="${addDays(S.meta.today, 90)}" aria-label="Занятость на дату">
        <label class="check"><input type="checkbox" data-women ${st.women ? 'checked' : ''}>Женский этаж</label>
        ${extra ? '<button class="btn ghost sm" data-reset>Сбросить</button>' : ''}</div>` : ''}
      ${violations && st.filter !== 'violation' ? `<button class="banner danger rooms-alert" data-filter-set="violation">${ic('alert')}<div>${plural(violations, ['комната на ремонте занята', 'комнаты на ремонте заняты', 'комнат на ремонте заняты'])}. Показать</div></button>` : ''}
      ${ql ? `<p class="muted small" style="margin:4px 0 16px">${hits.length ? `Найдено: ${plural(hits.length, ['комната', 'комнаты', 'комнат'])}` : ''}</p>` : `
      <div class="bsel" role="tablist" aria-label="Корпус">${blds.map(b => {
        const x = bstat(campRooms.filter(r => r.building === b));
        return `<button class="bcard" role="tab" data-bld="${b}" aria-selected="${st.bld === b}">
          <span class="bcode">${b}</span><b>${esc(bldName(b))}</b>
          <span class="bbar"><i style="width:${pct(x.occ, x.beds)}%"></i></span>
          <span class="bmeta"><span class="num">${x.free}</span> свободно<span class="muted"> из ${x.beds}</span>${x.repair ? `<em>${ic('wrench', 'sm')}${x.repair}</em>` : ''}</span></button>`;
      }).join('')}</div>`}
      ${st.date !== S.meta.today ? `<p class="muted small" style="margin:-4px 0 12px">Занятость на ${fmtD(st.date)}</p>` : ''}
      ${ql && !hits.length ? `<div class="card">${state('search', `Ничего не найдено по «${esc(st.q)}»`, '', '<button class="btn outline" data-clear>Очистить поиск</button>')}</div>`
        : !shown.length ? `<div class="card">${state('search', 'Нет комнат по фильтру', '', '<button class="btn outline" data-reset>Сбросить фильтры</button>')}</div>`
          : st.view === 'plan' ? planView(shown, hits ? new Set(hits.map(r => r.id)) : null) : listView(hits || shown)}`;
  };
  draw();
  el.oninput = e => {
    if (e.target.matches('[data-search]')) { st.q = e.target.value; const pos = e.target.selectionStart; draw(); const s = $('[data-search]', el); s.focus(); s.setSelectionRange(pos, pos); }
  };
  el.onchange = e => {
    const t = e.target;
    if (t.matches('select[data-filter]')) st.filter = t.value;
    else if (t.matches('[data-shift]')) st.shift = t.value;
    else if (t.matches('[data-women]')) st.women = t.checked;
    else if (t.matches('[data-date]')) { st.date = t.value || S.meta.today; return pRooms(el, {}, v); }
    else return;
    draw();
  };
  el.onclick = e => {
    const b = e.target.closest('button, tr[data-room]');
    if (!b || b.matches('select')) return;
    if (b.dataset.camp) { st.camp = b.dataset.camp; st.bld = ''; st.q = ''; draw(); }
    else if (b.dataset.bld) { st.bld = b.dataset.bld; draw(); }
    else if (b.dataset.view) { st.view = b.dataset.view; draw(); }
    else if (b.hasAttribute('data-more')) { st.more = !st.more; draw(); }
    else if (b.dataset.filterSet) { st.filter = b.dataset.filterSet; st.q = ''; const r = rooms.find(x => x.violation); if (r) { st.camp = r.camp; st.bld = r.building; } draw(); }
    else if (b.hasAttribute('data-clear')) { st.q = ''; draw(); }
    else if (b.hasAttribute('data-reset')) { const reload = st.date !== S.meta.today; Object.assign(st, { q: '', filter: 'all', shift: 'all', women: false, date: S.meta.today }); if (reload) return pRooms(el, {}, v); draw(); }
    else if (b.dataset.room) openRoom(rooms.find(r => r.id === b.dataset.room), { canEdit, date: st.date, reload: () => pRooms(el, {}, v) });
  };
}
function planView(rooms, hit) {
  const byB = {};
  rooms.forEach(r => { (byB[r.building] ||= { camp: r.camp, floors: {} }).floors[r.floor] ||= []; byB[r.building].floors[r.floor].push(r); });
  return `<div class="plan">${Object.entries(byB).map(([b, x]) => {
    const all = Object.values(x.floors).flat();
    const maxN = Math.max(...Object.values(x.floors).map(f => f.length));
    const cols = Math.max(8, maxN <= 13 ? maxN : Math.ceil(maxN / Math.ceil(maxN / 13)));
    return `<section class="bld">
      <div class="bld-h"><div class="grow"><h3>${esc(bldName(b))}</h3><span class="muted small">Корпус ${b} · ${esc(campName(x.camp))} · ${plural(all.length, ['комната', 'комнаты', 'комнат'])}</span></div>
        <span class="legend-bar"><span><i class="bed occ"></i>занято</span><span><i class="bed"></i>свободно</span><span title="Сегодня свободна, закреплена за сменщиком"><i class="bed reserved"></i>за сменщиком</span>${b === 'П4' ? '<span><i class="bed guest"></i>гость</span>' : ''}<span><i class="lg-sw full"></i>мест нет</span><span><i class="lg-sw rep"></i>ремонт</span></span></div>
      ${Object.entries(x.floors).sort((a, b) => b[0] - a[0]).map(([f, rs]) => `<div class="floor"><div class="floor-l"><b>${f}</b><span>этаж</span>${rs[0].women ? '<span class="women" title="Женский этаж">Ж</span>' : ''}</div>
        <div class="tiles" style="--cols:${cols}">${rs.map(r => tile(r, hit)).join('')}</div></div>`).join('')}
    </section>`;
  }).join('')}</div>`;
}
function tile(r, hit) {
  // Свободные места важнее занятых: комната без мест уходит в фон, красный только для нарушения
  const full = r.status === 'work' && r.free === 0;
  const av = r.issue?.avail || (r.status === 'repair' ? 'repair' : 'ok');
  const cls = ['tile', full ? 'full' : '', r.status === 'repair' ? 'repair' : '', av === 'closed' ? 'closed' : '', av === 'attention' ? 'attn' : '', r.violation ? 'violation' : '', hit && !hit.has(r.id) ? 'dim' : ''].join(' ');
  const stt = av !== 'ok' ? `${AV[av][0].toLowerCase()}${r.issue ? ': ' + r.issue.title : ''}${blocking(av) && av !== 'finished' ? ', ' + etaText(r.issue?.eta).toLowerCase() : ''}` : full ? "мест нет" : `свободно ${r.free}`;
  const tip = `Комната ${roomNo(r.id)} · ${stt}${r.shift && av === 'ok' ? ' · ' + r.shift.toLowerCase() + ' смена' : ''}`;
  return `<button class="${cls}" data-room="${r.id}" title="${esc(tip)}" aria-label="${esc(tip)}">
    <span class="n">${roomNo(r.id)}</span>${av !== 'ok' ? `<span class="tw">${ic(AV[av][1], 'sm')}</span>` : ''}
    ${bedsHtml(r)}${r.requests.open ? `<span class="req ${r.requests.critical ? 'crit' : ''}">${r.requests.open}</span>` : ''}</button>`;
}
function listView(rooms) {
  return `<div class="table-wrap"><table class="table tstack"><thead><tr><th>Комната</th><th>Корпус</th><th>Смена</th><th>Места</th><th>Проживают</th><th>Статус</th><th class="num">Заявки</th></tr></thead><tbody>
    ${rooms.map(r => {
    const names = r.bed_list.filter(b => b.occupant).map(b => esc(short(b.occupant.fio)) + (b.occupant.kind === 'guest' ? ' (гость)' : ''));
    return `<tr class="click ${r.violation ? 'row-danger' : ''}" data-room="${r.id}" tabindex="0"><td class="st-main"><b class="num">${roomNo(r.id)}</b> <span class="muted small">${r.floor} эт.</span>${r.women ? ' <span class="women">Ж</span>' : ''}</td><td class="small" data-label="Корпус">${esc(bldShort(r.building))} <span class="muted">${r.building}</span></td>
      <td data-label="Смена">${r.status === 'repair' ? '' : shiftChip(r.shift)}</td><td data-label="Места"><div class="occ-cell">${bedsHtml(r)}<span class="num small">${r.occupied}/${r.beds}</span></div></td>
      <td class="small st-wide" style="max-width:320px">${names.join(', ')}</td><td data-label="Статус">${r.violation ? `<span class="badge danger">${ic('alert')}Живут в ремонте</span>` : roomStatus(r)}</td>
      <td class="num" data-label="Заявки">${r.requests.open ? `<span class="badge ${r.requests.critical ? 'danger' : 'warning'}">${r.requests.open}</span>` : '<span class="muted">0</span>'}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('tr[tabindex]')) e.target.click(); });

async function openRoom(r, ctx) {
  const [reqs, issues] = await Promise.all([api('requests?room=' + encodeURIComponent(r.id)).catch(() => []), api('issues?room=' + encodeURIComponent(r.id)).catch(() => [])]);
  const role = S.user.role, finished = issues.filter(i => i.state === 'finished'), hasBlock = issues.some(i => blocking(i.avail));
  const openReqs = reqs.filter(x => !['closed', 'rejected'].includes(x.status));
  const html = `${drawerHead(`Комната ${esc(roomNo(r.id))}`, `${esc(bldName(r.building))} · корпус ${r.building}, ${r.floor} этаж${r.women ? ', женский' : ''} · ${esc(campName(r.camp))}`, roomStatus(r) + (r.status === 'work' ? shiftChip(r.shift) : ''))}
    <div class="drawer-b">
      ${r.violation ? `<div class="banner danger">${ic('alert')}<div>Комната на ремонте, но в ней живут. Переселите жильцов.</div></div>` : ''}
      ${techBlock(issues)}
      <section><div class="caps muted" style="margin-bottom:8px">Койко-места${ctx.date !== S.meta.today ? ` на ${fmtD(ctx.date)}` : ''}</div>
      <div class="list">${r.bed_list.map(b => {
    const o = b.occupant;
    return `<div class="li" style="align-items:flex-start">${bedsHtml({ ...r, bed_list: [b] })}<div class="grow">
        <div class="row wrap"><b style="font-weight:500">Кровать ${b.id.split('-').pop()}</b><span class="muted small num">${b.id}</span>${o ? (o.kind === 'guest' ? '<span class="badge outline">Гость</span>' : shiftChip(o.shift)) + (o.is_new ? '<span class="badge yellow">Новый</span>' : '') : r.status === 'repair' ? '<span class="badge outline">Закрыта на ремонт</span>' : `<span class="badge ${b.assigned.length ? 'outline' : 'success dot'}">${b.assigned.length ? 'Сегодня свободна' : 'Свободна'}</span>`}</div>
        ${o ? `<div style="margin-top:6px">${esc(o.fio)} <span class="muted small">№ ${esc(o.tab)}</span></div><div class="muted small">${o.kind === 'guest' ? esc(o.org || '') : esc([o.dept, o.position].filter(Boolean).join(' · '))} · ${fmtDs(o.start)}–${fmtDs(o.end)}</div>` : ''}
        ${b.assigned.length ? `<div class="muted small" style="margin-top:4px">Сменщики: ${b.assigned.map(a => `№ ${esc(a.tab)} ${esc(short(a.fio || ''))}${a.grp ? ` (${esc(a.grp)})` : ''}`).join(' · ')}</div>` : ''}
        ${b.next ? `<div class="muted small">Заезд ${fmtDs(b.next.start)}: ${esc(short(b.next.fio))}</div>` : ''}
      </div>${ctx.canEdit && o && o.kind === 'emp' ? `<button class="btn sm outline" data-move="${o.stay_id}">Переселить</button>` : ''}</div>`;
  }).join('')}</div></section>
      <section><div class="row" style="margin-bottom:8px"><span class="caps muted">Заявки</span><span class="spacer"></span>${['commandant', 'master'].includes(S.user.role) ? `<button class="btn sm ghost" data-newreq>${ic('plus', 'sm')}Создать</button>` : ''}</div>
        ${openReqs.length ? `<div class="list">${openReqs.map(x => `<div class="li"><div class="grow"><div class="t small">${esc(x.title)}</div><div class="row wrap small muted">${prioChip(x.priority)}${esc(x.category)}</div></div>${reqBadge(x.status)}</div>`).join('')}</div>` : '<p class="muted small">Нет открытых заявок</p>'}</section>
    </div>
    ${['commandant', 'master'].includes(role) ? `<div class="drawer-f">
      ${role === 'master' || !hasBlock ? `<button class="btn ${role === 'master' ? 'primary' : 'danger-outline'}" data-issue-new>${ic('wrench')}${role === 'master' ? 'Отметить неисправность' : 'Закрыть на ремонт'}</button>` : ''}
      ${role === 'commandant' && hasBlock ? `<button class="btn outline" data-issue-new>${ic('plus')}Ещё неисправность</button>` : ''}
      ${role === 'commandant' && finished.length ? `<button class="btn primary" data-issue="${finished[0].id}">${ic('checkc')}Проверить и подтвердить</button>` : ''}</div>` : ''}`;
  openDrawer(html, {
    onClick: async e => {
      const m = e.target.closest('[data-move]');
      if (m) return moveFlow(+m.dataset.move, r, ctx);
      if (e.target.closest('[data-newreq]')) { closeDrawer(); return newRequestDrawer({ room: r.id }); }
      const iss = e.target.closest('[data-issue]');
      if (iss) return openIssue(+iss.dataset.issue, ctx.reload);
      if (e.target.closest('[data-issue-new]')) return issueForm({ kind: 'room', obj: r.id, impact: role === 'commandant' ? 'repair' : 'attention', reload: ctx.reload });
    },
  });
}
async function roomStatusFlow(r, status, ctx) {
  const toRepair = status === 'repair';
  const note = await dialog({
    title: toRepair ? `Закрыть комнату ${roomNo(r.id)} на ремонт?` : `Вернуть комнату ${roomNo(r.id)} в работу?`,
    body: toRepair ? 'Комната будет исключена из расселения.' : 'Комната снова доступна для расселения.',
    ok: toRepair ? 'Закрыть на ремонт' : 'Вернуть в работу', danger: toRepair,
    input: { label: toRepair ? 'Причина' : 'Комментарий', placeholder: toRepair ? 'Течь в санузле' : 'Ремонт завершён', required: toRepair },
  });
  if (note === null) return;
  try {
    await api(`rooms/${encodeURIComponent(r.id)}/status`, { method: 'POST', body: { status, note } });
  } catch (e) {
    if (e.code === 'ROOM_OCCUPIED') {
      const ok = await dialog({
        title: 'В комнате есть проживающие', danger: true, ok: 'Всё равно закрыть',
        body: `Их нужно будет переселить:<br><br>${e.details.residents.map(x => `• ${esc(x.fio)} (№ ${esc(x.pid)}), ${fmtDs(x.start)}–${fmtDs(x.end)}`).join('<br>')}`,
      });
      if (!ok) return;
      try { await api(`rooms/${encodeURIComponent(r.id)}/status`, { method: 'POST', body: { status, note, confirm: true } }); } catch (e2) { return toast('error', 'Не сохранено', e2.message); }
      toast('warning', `${r.id} на ремонте`, `${plural(e.details.residents.length, ['человека', 'человек', 'человек'])} нужно переселить`);
      closeDrawer(); return ctx.reload();
    }
    return toast('error', 'Не сохранено', e.message);
  }
  toast('success', toRepair ? `Комната ${roomNo(r.id)} на ремонте` : `Комната ${roomNo(r.id)} снова в работе`);
  closeDrawer(); ctx.reload();
}
async function moveFlow(stayId, room, ctx) {
  setDrawer(`${drawerHead('Переселение', 'Загружаем подходящие кровати…')}<div class="drawer-b">${skel(60)}${skel(300)}</div>`);
  let d;
  try { d = await api('move-candidates?stay_id=' + stayId); } catch (e) { return setDrawer(`${drawerHead('Переселение')}<div class="drawer-b">${errorState(e)}</div>`); }
  const ok = d.candidates.filter(c => c.ok), bad = d.candidates.filter(c => !c.ok);
  const reasons = {};
  bad.forEach(c => reasons[c.reason] = (reasons[c.reason] || 0) + 1);
  let sel = null, filter = '';
  const draw = () => {
    const list = ok.filter(c => !filter || c.bed.toLowerCase().includes(filter.toLowerCase()));
    setDrawer(`${drawerHead(`Переселить: ${esc(d.person.fio)}`, `№ ${esc(d.person.tab)} · ${esc(d.person.dept || '')} · сейчас ${esc(d.stay.bed)}`, shiftChip(d.person.shift))}
    <div class="drawer-b">
      <p class="muted small">Только кровати, которые подходят по правилам расселения и свободны до ${fmtD(d.stay.end)}.</p>
      <div class="row"><div class="search grow">${ic('search')}<input class="input" data-f placeholder="Кровать, например П2-3" value="${esc(filter)}"></div><span class="muted small nowrap">${ok.length} доступно</span></div>
      ${list.length ? `<div class="list" style="max-height:340px;overflow:auto">${list.slice(0, 80).map(c => `<label class="li check" style="cursor:pointer"><input type="radio" name="bed" value="${c.bed}" ${sel === c.bed ? 'checked' : ''}><div class="grow"><b class="num" style="font-weight:500">${c.bed}</b> <span class="muted small">корпус ${c.building}</span>${c.soft.length ? `<div class="small" style="color:#B34E00">${ic('info', 'sm')} ${esc(c.soft.join('; '))}</div>` : ''}</div></label>`).join('')}</div>` : state('empty', 'Подходящих кроватей нет')}
      <details><summary class="small muted" style="cursor:pointer">Недоступно ${bad.length}: ${Object.entries(reasons).map(([k, n]) => `${esc(k)}: ${n}`).join(', ')}</summary></details>
      ${d.mate.length ? `<label class="check"><input type="checkbox" id="with-mate" checked>Вместе со сменщиком № ${esc(d.mate[0])}</label>` : ''}
      <div class="field"><label for="mv-reason">Причина переселения</label><textarea class="textarea" id="mv-reason" rows="2" placeholder="Комната закрыта на ремонт"></textarea></div>
    </div>
    <div class="drawer-f"><button class="btn outline" data-back>${ic('back')}Назад</button><button class="btn primary" data-do ${sel ? '' : 'disabled'}>Переселить${sel ? ' на ' + sel : ''}</button></div>`);
  };
  draw();
  drawerEl.oninput = e => { if (e.target.matches('[data-f]')) { filter = e.target.value; const reason = $('#mv-reason')?.value; draw(); $('#mv-reason').value = reason; const f = $('[data-f]', drawerEl); f.focus(); f.setSelectionRange(filter.length, filter.length); } };
  drawerEl.onchange = e => { if (e.target.name === 'bed') { sel = e.target.value; const reason = $('#mv-reason').value; const wm = $('#with-mate')?.checked; draw(); $('#mv-reason').value = reason; if ($('#with-mate')) $('#with-mate').checked = wm; } };
  drawerEl.onclick = async e => {
    if (e.target.closest('[data-close]')) return closeDrawer();
    if (e.target.closest('[data-back]')) { drawerEl.oninput = drawerEl.onchange = drawerEl.onclick = null; return openRoom(room, ctx); }
    const btn = e.target.closest('[data-do]');
    if (!btn || !sel) return;
    const body = { stay_id: stayId, bed: sel, reason: $('#mv-reason').value, with_mate: $('#with-mate') ? $('#with-mate').checked : false };
    if (!body.reason.trim()) { $('#mv-reason').setAttribute('aria-invalid', 'true'); $('#mv-reason').focus(); return toast('warning', 'Укажите причину'); }
    btn.classList.add('loading');
    try {
      await api('move', { method: 'POST', body });
    } catch (err) {
      btn.classList.remove('loading');
      if (err.code === 'SOFT_RULE') {
        const go2 = await dialog({ title: 'Нарушено мягкое правило', body: esc(err.message), ok: 'Переселить осознанно' });
        if (!go2) return;
        try { await api('move', { method: 'POST', body: { ...body, accept_soft: true } }); } catch (e3) { return toast('error', 'Не переселено', e3.message); }
      } else return toast('error', 'Не переселено', err.message);
    }
    toast('success', 'Переселение выполнено', `${d.person.fio}: ${d.stay.bed} → ${sel}`);
    closeDrawer(); ctx.reload();
  };
}

// ───────────────────────── Расселение ─────────────────────────
async function pAllocation(el, q, v) {
  const st = S.cache.alloc || (S.cache.alloc = { imp: null, tab: 'all', camp: '', q: '', policy: 'soft', done: null });
  if (q.id && (!st.imp || st.imp.id !== +q.id)) { try { st.imp = await api('imports/' + q.id); } catch { /* покажем шаг 1 */ } }
  if (st.done) return allocDone(el, st);
  if (st.imp && st.imp.status === 'draft') return st.gate ? allocGate(el, st, v) : allocPlan(el, st, v);
  st.imp = null;
  el.innerHTML = skelPage();
  const [samples, hist] = await Promise.all([api('imports/samples'), api('imports')]);
  if (!alive(v)) return;
  const step = stepper(1);
  const done = hist.filter(h => h.status === 'committed');
  el.innerHTML = `<div class="narrow">${step}
    <label class="drop" id="drop" tabindex="0"><input type="file" id="file" accept=".xlsx,.csv" hidden>
      <div class="glyph">${ic('upload', 'lg')}</div><b>Список на пересменку</b>
      <span class="muted small">Перетащите Excel с листами «Заезд» и «Выезд» или выберите файл</span>
      <span class="btn dark">Выбрать файл</span></label>
    <div id="up-err" style="margin-top:12px"></div>
    ${policyBox('pol', st.policy)}
    <div class="row wrap" style="margin:28px 0 12px"><span class="caps muted">Списки отдела кадров</span><span class="spacer"></span>
      <button class="btn ghost sm" data-sandbox title="Пробный расчёт без записи в базу">${ic('layers', 'sm')}Вводная: проверить ситуацию</button></div>
    <div class="files">${samples.map(s => `<button class="file ${s.committed ? 'done' : ''}" data-sample="${esc(s.name)}">${s.committed ? ic('checkc') : ic('file')}<span class="grow num">${fmtD(s.name.replace('Вахта_', '').replace('.xlsx', ''))}</span>${s.committed ? '<span class="tiny muted">применён</span>' : ''}</button>`).join('')}</div>
    ${done.length ? `<details class="hist"><summary class="small muted">История: ${plural(done.length, ['загрузка', 'загрузки', 'загрузок'])}</summary><div class="list">${done.slice(0, 10).map(h => { const s = JSON.parse(h.summary || '{}'); return `<div class="li small"><span class="grow">${esc(h.filename)}</span><span class="muted">${fmtDT(h.committed)}</span><span class="muted">не размещено ${s.unplaced ?? 0}</span></div>`; }).join('')}</div></details>` : ''}
  </div>`;
  const drop = $('#drop'), input = $('#file');
  const upload = async (file) => {
    if (!file) return;
    $('#up-err').innerHTML = '';
    drop.innerHTML = `<div class="glyph">${ic('refresh', 'lg')}</div><b>${esc(file.name)}</b><span class="muted small">Проверяем и распределяем</span>${skel(6, '240px', 4)}`;
    try {
      const buf = await file.arrayBuffer();
      st.imp = await api('imports?policy=' + st.policy, { method: 'POST', raw: buf, headers: { 'X-Filename': encodeURIComponent(file.name), 'Content-Type': 'application/octet-stream' } });
      st.tab = 'all'; st.gate = true; allocGate(el, st, v);
    } catch (e) { pAllocation(el, {}, v).then(() => { $('#up-err').innerHTML = uploadError(e); }); }
  };
  input.onchange = () => upload(input.files[0]);
  drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => upload(e.dataTransfer.files[0]));
  el.onclick = async e => {
    const pol = e.target.closest('[data-pol]');
    if (pol) { st.policy = pol.dataset.pol; pol.closest('.policy').outerHTML = policyBox('pol', st.policy); return; }
    const s = e.target.closest('[data-sample]');
    if (s) {
      s.classList.add('loading');
      try { st.imp = await api('imports/sample?policy=' + st.policy, { method: 'POST', body: { name: s.dataset.sample } }); st.tab = 'all'; st.gate = true; allocGate(el, st, v); }
      catch (err) { $('#up-err').innerHTML = uploadError(err); s.classList.remove('loading'); }
    }
    const o = e.target.closest('[data-open]');
    if (o) { st.imp = await api('imports/' + o.dataset.open); allocPlan(el, st, v); }
    if (e.target.closest('[data-sandbox]')) sandboxDrawer(st);
  };
}
// Правило подбора корпуса: понятная формулировка вместо «Предпочтительно / Строго»
const policyBox = (attr, cur) => `<div class="policy"><div class="grow"><b>Если в корпусе своей службы нет мест</b><span>${cur === 'strict' ? 'Сотрудник останется без места, решение за комендантом' : 'Система подберёт другой рабочий корпус этого лагеря'}</span></div>
  <div class="seg" role="group" aria-label="Корпус службы"><button data-${attr}="soft" aria-pressed="${cur === 'soft'}">Другой корпус</button><button data-${attr}="strict" aria-pressed="${cur === 'strict'}">Только свой</button></div></div>`;
const uploadError = e => `<div class="banner danger">${ic('alert')}<div><b>Файл не принят.</b> ${esc(e.message)}${e.code === 'XLS_OLD' ? '<br>В Excel: «Сохранить как», формат «Книга Excel (.xlsx)».' : ''}</div></div>`;
function stepper(n, bad) {
  return `<div class="stepper">${['Файл', 'Шлюз', 'План расселения', 'Применено'].map((l, i) => `<div class="step ${i + 1 === n ? 'on' : ''} ${i + 1 < n ? 'done' : ''} ${bad && i + 1 === n ? 'bad' : ''}"><i>${i + 1 < n ? '✓' : i + 1}</i><span>${l}</span></div>`).join('')}</div>`;
}
const PSTAT = {
  assigned: ['success', 'checkc', 'Закреплённое место'], auto: ['success', 'checkc', 'Место подобрано'], reassigned: ['warning', 'move', 'Новое место'],
  unplaced: ['danger', 'xc', 'Не размещён'], error: ['danger', 'alert', 'Ошибка в строке'], skip: ['muted', 'ban', 'Пропущен'],
  departure: ['dark', 'logout', 'Выезд'], warning: ['warning', 'alert', 'Проверить'],
};
// quiet: штатные решения спокойным текстом, громко только исключения
const pBadge = (x, quiet) => { const k = x.status === 'placed' ? x.kind : x.status; const [c, i, l] = PSTAT[k] || ['', 'info', k]; return quiet && c === 'success' ? `<span class="okline">${l}</span>` : `<span class="badge ${c}">${ic(i)}${l}</span>`; };

function allocPlan(el, st, v) {
  const imp = st.imp, plan = imp.plan, s = plan.summary, parse = imp.parse || {};
  const arr = plan.arrivals, dep = plan.departures;
  const structBad = ['arrivals', 'departures'].some(k => parse[k] && (parse[k].missing?.length || parse[k].header_row == null));
  arr.forEach(x => { x.dir = 'in'; }); dep.forEach(x => { x.dir = 'out'; });
  const rowsAll = [...arr, ...dep];
  const groups = {
    all: arr, placed: arr.filter(x => x.status === 'placed'), unplaced: arr.filter(x => x.status === 'unplaced'),
    errors: rowsAll.filter(x => x.status === 'error' || x.status === 'skip'), warn: rowsAll.filter(x => (x.warnings || []).length || x.status === 'warning'), dep,
  };
  const draw = () => {
    const ql = st.q.toLowerCase();
    let list = groups[st.tab] || arr;
    list = list.filter(x => (!st.camp || x.camp === st.camp) && (!ql || String(x.tab).includes(ql) || (x.fio || '').toLowerCase().includes(ql) || (x.bed || '').toLowerCase().includes(ql)));
    el.innerHTML = `${stepper(structBad ? 2 : 3, structBad || s.unplaced > 0)}
      <div class="page-head"><div class="grow"><div class="caps muted">${esc(imp.filename)} · черновик</div><h1 style="margin-top:4px">Заезд ${fmtD(s.arrival_date)}</h1></div>
        <button class="btn ghost" data-sandbox title="Пробный расчёт без записи в базу">${ic('layers', 'sm')}Вводная</button></div>
      ${policyBox('policy', plan.policy)}
      ${imp.duplicate_of ? `<div class="banner danger" style="margin-bottom:16px">${ic('alert')}<div><b>Этот файл уже применён ${fmtDT(imp.duplicate_of.committed)}.</b> Повторно применить его нельзя.</div></div>` : ''}
      ${(parse.warnings || []).map(w => `<div class="banner warning" style="margin-bottom:12px">${ic('info')}<div>${esc(w)}</div></div>`).join('')}
      ${plan.gate ? (() => { const g = plan.gate, okN = g.posts.filter(p => p.status === 'ok').length, bad = g.posts.some(p => p.status === 'error'); return `<button class="gate-line ${bad ? 'bad' : okN < g.posts.length ? 'warn' : ''}" data-gate>
        <span class="gl-dots">${g.posts.map(p => `<i class="${p.status}"></i>`).join('')}</span>
        <span class="grow"><b>Шлюз</b> · ${okN} из ${g.posts.length} постов без замечаний · ${plan.checks ? `правила: нарушений ${plan.checks.reduce((n, c) => n + c.count, 0)}` : ''}</span><span class="muted small">Открыть ${ic('arrow', 'sm')}</span></button>`; })() : structureCard(parse, structBad)}
      <div class="kpi-row" style="margin:16px 0">
        ${kpiBox(s.arrivals, 'заезд')}${kpiBox(s.placed_assigned + s.placed_auto, `размещены${s.placed_auto ? `, из них ${s.placed_auto} на новые места` : ''}`, 'success')}
        ${kpiBox(s.unplaced, 'не размещены', s.unplaced ? 'danger' : '')}${kpiBox(s.departures, 'выезд')}
      </div>
      ${s.unplaced ? `<div class="banner danger" style="margin-bottom:16px">${ic('users')}<div>Не хватило мест: ${s.unplaced}. Они останутся в списке на решение коменданта.</div></div>` : ''}
      <div class="card tight">
        <div style="padding:8px 16px 0"><div class="tabs" role="tablist">${[['all', 'Заезд', arr.length], ['placed', 'Размещены', groups.placed.length], ['unplaced', 'Не размещены', groups.unplaced.length, 'danger'], ['errors', 'Ошибки', groups.errors.length, 'danger'], ['warn', 'Предупреждения', groups.warn.length], ['dep', 'Выезд', dep.length]].map(([k, l, n, c]) => `<button role="tab" data-tab="${k}" aria-selected="${st.tab === k}">${l}<span class="cnt ${c && n ? c : ''}">${n}</span></button>`).join('')}</div></div>
        <div class="toolbar" style="padding:12px 16px;margin:0"><div class="search" style="flex:1;max-width:360px">${ic('search')}<input class="input" data-search placeholder="ФИО, таб. № или кровать" value="${esc(st.q)}"></div>
          <div class="seg">${[['', 'Оба'], [CAMP_P, 'Пионерский'], [CAMP_L, 'Рудничный']].map(([c, l]) => `<button data-camp="${c}" aria-pressed="${st.camp === c}">${l}</button>`).join('')}</div><span class="spacer"></span><span class="muted small">${list.length} строк</span></div>
        ${list.length ? `<div class="table-wrap" style="border:0;border-radius:0;border-top:1px solid var(--border)"><table class="table tstack"><thead><tr><th>Решение</th><th>Сотрудник</th><th>Смена</th><th>Лагерь</th><th>Даты</th><th>Кровать</th><th>Почему</th></tr></thead><tbody>
          ${list.slice(0, 400).map((x, i) => `<tr class="click ${x.status === 'unplaced' || x.status === 'error' ? 'row-danger' : (x.warnings || []).length ? 'row-warn' : ''}" data-row="${rowsAll.indexOf(x)}" tabindex="0">
            <td data-label="Решение">${pBadge(x, true)}</td><td class="who st-main"><b>${esc(x.fio || 'Без ФИО')}</b><span>№ ${esc(x.tab || '')} · стр. ${x.row}${x.is_new ? ' · <span class="t-warn">новый</span>' : ''}</span></td>
            <td data-label="Смена">${x.shift ? shiftChip(x.shift) : ''}</td><td class="small" data-label="Лагерь">${esc(campShort(x.camp || ''))}</td><td class="num small nowrap" data-label="Даты">${fmtDs(x.start)}–${fmtDs(x.end)}</td>
            <td class="num nowrap" data-label="Кровать">${x.bed ? `<b style="font-weight:500">${x.bed}</b>` : '<span class="muted">нет</span>'}</td>
            <td class="st-wide"><div class="expl">${esc(x.status === 'placed' ? (x.explain || '').split('. Проверено')[0] : x.reason || x.explain || '')}${(x.warnings || []).length ? `<div style="color:#B34E00">${ic('info', 'sm')} ${esc(x.warnings[0])}</div>` : ''}</div></td></tr>`).join('')}
          </tbody></table></div>${list.length > 400 ? `<div class="pager">Показаны первые 400 из ${list.length}. Уточните поиск.</div>` : ''}` : `<div style="border-top:1px solid var(--border)">${st.tab === 'unplaced' ? state('success', 'Все размещены') : st.tab === 'errors' ? state('success', 'Ошибок нет') : state('search', 'Нет строк')}</div>`}
      </div>
      <div class="actionbar">
        <div class="grow small">Заселить ${s.placed_assigned + s.placed_auto}, выезд ${s.departures}${s.unplaced ? ` · <span style="color:var(--danger)">без места ${s.unplaced}</span>` : ''}</div>
        <button class="btn ghost" data-cancel>Отменить</button>
        <button class="btn primary lg" data-commit ${structBad || imp.duplicate_of || (s.placed_assigned + s.placed_auto + s.departures === 0) ? 'disabled' : ''}>${ic('check')}Применить план</button>
      </div>`;
  };
  draw();
  el.oninput = e => { if (e.target.matches('[data-search]')) { st.q = e.target.value; draw(); const s2 = $('[data-search]', el); s2.focus(); s2.setSelectionRange(st.q.length, st.q.length); } };
  el.onchange = null;
  el.onclick = async e => {
    const t = e.target.closest('button, tr[data-row]');
    if (!t) return;
    if (t.dataset.tab) { st.tab = t.dataset.tab; draw(); }
    else if (t.dataset.camp !== undefined) { st.camp = t.dataset.camp; draw(); }
    else if (t.dataset.row) planRowDrawer(rowsAll[+t.dataset.row]);
    else if (t.dataset.policy) { if (t.dataset.policy === plan.policy) return; t.classList.add('loading'); try { st.imp = await api(`imports/${imp.id}/replan`, { method: 'POST', body: { policy: t.dataset.policy } }); st.policy = t.dataset.policy; allocPlan(el, st, v); toast('info', 'План пересчитан', t.dataset.policy === 'strict' ? 'Только корпус своей службы' : 'Корпус службы предпочтительно'); } catch (err) { toast('error', 'Не пересчитано', err.message); t.classList.remove('loading'); } }
    else if (t.hasAttribute('data-remap')) remap(el, st, v);
    else if (t.hasAttribute('data-gate')) { st.gate = true; allocGate(el, st, v); window.scrollTo(0, 0); }
    else if (t.hasAttribute('data-sandbox')) sandboxDrawer(st);
    else if (t.hasAttribute('data-cancel')) { const ok = await dialog({ title: 'Отменить загрузку?', body: 'Фонд не изменится.', ok: 'Отменить', cancel: 'Вернуться', danger: true }); if (!ok) return; await api(`imports/${imp.id}/cancel`, { method: 'POST' }).catch(() => { }); st.imp = null; pAllocation(el, {}, v); }
    else if (t.hasAttribute('data-commit')) {
      const ok = await dialog({
        title: 'Применить план?', ok: 'Применить',
        body: `<div class="rule-checks" style="margin-top:8px"><div><span class="ok">${ic('check', 'sm')}</span>Заселение: ${s.placed_assigned + s.placed_auto}</div><div><span class="ok">${ic('check', 'sm')}</span>Выезд: ${s.departures}</div>${s.unplaced ? `<div><span class="no">${ic('x', 'sm')}</span>Без места: ${s.unplaced}</div>` : ''}${s.errors ? `<div><span class="no">${ic('x', 'sm')}</span>Строки с ошибками: ${s.errors}, не применяются</div>` : ''}</div>`,
      });
      if (!ok) return;
      t.classList.add('loading');
      try {
        const r = await api(`imports/${imp.id}/commit`, { method: 'POST' });
        st.done = r; st.imp = null; S.cache.rooms = null;
        allocDone(el, st);
        toast('success', 'План применён', `Заселено ${r.summary.placed_assigned + r.summary.placed_auto}, выезд ${r.summary.departures}`);
      } catch (err) {
        t.classList.remove('loading');
        if (err.code === 'PLAN_STALE') { st.imp = err.details.import; st.gate = false; allocPlan(el, st, v); toast('warning', 'Фонд изменился', 'План пересчитан, проверьте его ещё раз', 7000); }
        else toast('error', 'План не применён', err.message, 7000);
      }
    }
  };
}
const kpiBox = (n, l, cls = '') => `<div class="kpi ${cls}"><span class="v num">${n}</span><span class="l">${l}</span></div>`;
function structureCard(parse, bad) {
  const sh = ['arrivals', 'departures'].map(k => parse[k] && { k, ...parse[k] }).filter(Boolean);
  if (!sh.length) return '';
  return `<details class="card" ${bad ? 'open' : ''} style="padding:16px 20px"><summary class="row" style="cursor:pointer;list-style:none">
    <span class="${bad ? '' : 'okmark'}" style="${bad ? 'color:var(--danger)' : ''}">${bad ? ic('alert') : ic('check', 'sm')}</span>
    <b style="font-weight:500">${bad ? 'Структура файла требует внимания' : 'Структура распознана'}</b>
    <span class="muted small grow">${sh.map(x => `«${esc(x.name)}»: ${x.count} строк, заголовок в строке ${x.header_row ?? 'не найден'}${x.error_count ? `, ошибок ${x.error_count}` : ''}`).join(' · ')}</span>
    <span class="btn sm ghost">Подробнее ${ic('chevron', 'sm')}</span></summary>
    <div style="margin-top:16px" class="stack">
      ${sh.map(x => `<div><div class="caps muted" style="margin-bottom:8px">Лист «${esc(x.name)}» · сопоставление колонок</div>
        ${x.header_row == null ? `<div class="banner danger">${ic('alert')}<div>Строка заголовков не найдена. Нужны колонки «Таб. №» и «ФИО».</div></div>` : `
        <div class="map-grid"><span class="h">Поле системы</span><span class="h">Колонка в файле</span><span class="h">Пример</span>
        ${Object.entries(parse.fields).map(([f, meta]) => `<span>${esc(meta.label)}${meta.required ? ' <span style="color:var(--danger)">*</span>' : ''}</span>
          <select class="select" data-map="${x.k}:${f}" aria-label="${esc(meta.label)}"><option value="">Нет</option>${x.header.map((h, i) => `<option value="${i}" ${x.mapping[f] === i ? 'selected' : ''}>${esc(h || `Колонка ${i + 1}`)}</option>`).join('')}</select>
          <span class="small muted">${esc(x.sample[0]?.[f] ?? '')}</span>`).join('')}</div>`}
        ${x.missing?.length ? `<div class="banner danger" style="margin-top:12px">${ic('alert')}<div>Не найдены обязательные колонки: <b>${esc(x.missing.join(', '))}</b>. Укажите их выше.</div></div>` : ''}
        ${x.errors.length ? `<div style="margin-top:12px"><div class="caps muted" style="margin-bottom:6px">Замечания по строкам</div><div class="list">${x.errors.slice(0, 12).map(er => `<div class="li small"><span class="badge ${er.level === 'warning' ? 'warning' : 'danger'}">стр. ${er.row ?? '?'}</span><span class="grow">${esc(er.message)}</span></div>`).join('')}</div>${x.error_count > 12 ? `<p class="muted small">… и ещё ${x.error_count - 12}</p>` : ''}</div>` : ''}
      </div>`).join('')}
      <div><button class="btn dark" data-remap>${ic('refresh')}Пересчитать с этим сопоставлением</button></div>
    </div></details>`;
}
async function remap(el, st, v) {
  const mapping = {};
  $$('[data-map]', el).forEach(s => { const [k, f] = s.dataset.map.split(':'); (mapping[k] ||= {})[f] = s.value === '' ? null : +s.value; });
  try { st.imp = await api(`imports/${st.imp.id}/replan`, { method: 'POST', body: { mapping } }); st.gateSeen = null; (st.gate ? allocGate : allocPlan)(el, st, v); toast('success', 'План пересчитан', 'Сопоставление колонок применено'); }
  catch (e) { toast('error', 'Не пересчитано', e.message); }
}
function planRowDrawer(x) {
  const checks = [];
  if (x.status === 'placed') {
    checks.push(['ok', `Свой лагерь: ${campName(x.camp)}`], ['ok', `Комната ${roomNo(x.room)} (${bldShort(roomBld(x.room))}) не на ремонте`], ['ok', x.sex === 'Ж' ? 'Женский этаж П3' : 'Не женский этаж'],
      ['ok', `В комнате ${x.room} только ${x.shift.toLowerCase()} смена`], ['ok', `Кровать ${x.bed} свободна с ${fmtD(x.start)} по ${fmtD(x.end)}`]);
  }
  const statsList = x.stats ? Object.entries(x.stats).map(([k, n]) => [k, n]) : [];
  const L = { repair: 'комната на ремонте', guest: 'гостевой корпус П4', women_floor_f: 'не женский этаж', women_floor_m: 'женский этаж', reserved: 'закреплена за сменщиками', busy: 'занята в даты вахты', shift: 'в комнате другая смена', building: 'корпус другой службы' };
  openDrawer(`${drawerHead(esc(x.fio || 'Строка ' + x.row), `№ ${esc(x.tab || '')} · строка ${x.row}${x.is_new ? ' · новый сотрудник' : ''}`, x.shift ? shiftChip(x.shift) : '')}
    <div class="drawer-b">
      <div class="decision ${x.status === 'placed' ? 'placed' : x.status === 'unplaced' || x.status === 'error' ? 'unplaced' : ''}">
        <div class="row">${pBadge(x)}${x.bed ? `<b class="num" style="font-size:20px;font-weight:500">${x.bed}</b>` : ''}</div>
        <div style="font-size:14px">${esc(x.status === 'placed' ? (x.explain || '').split('. Проверено')[0] : x.reason || '')}</div>
        ${x.reason_code ? `<div class="tiny muted">Код причины: ${esc(x.reason_code)}</div>` : ''}
      </div>
      ${checks.length ? `<section><div class="caps muted" style="margin-bottom:8px">Проверка правил</div><div class="rule-checks">${checks.map(([c, t]) => `<div><span class="${c}">${ic(c === 'ok' ? 'check' : 'x', 'sm')}</span>${esc(t)}</div>`).join('')}</div></section>` : ''}
      ${x.funnel ? `<section><div class="caps muted" style="margin-bottom:10px">Трасса решения</div>${funnelHtml(x.funnel)}</section>` : statsList.length ? `<section><div class="caps muted" style="margin-bottom:8px">Почему не подошли другие кровати</div><div class="bars">${statsList.sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div class="bar-row" style="grid-template-columns:1fr 60px"><span class="small">${esc(L[k] || k)}</span><span class="num small" style="text-align:right">${n}</span></div>`).join('')}</div>
        <p class="muted small" style="margin-top:8px">${esc((x.explain || '').split('. ').find(p => p.startsWith('Проверено')) || x.explain || '')}</p></section>` : ''}
      ${(x.warnings || []).length ? `<section><div class="caps muted" style="margin-bottom:8px">Предупреждения</div>${x.warnings.map(w => `<div class="banner warning" style="margin-bottom:8px">${ic('info')}<div>${esc(w)}</div></div>`).join('')}</section>` : ''}
      <section><div class="caps muted" style="margin-bottom:8px">Данные из файла</div><dl class="dl">
        ${[['Пол', x.sex], ['Подразделение', x.dept], ['Должность', x.position], ['Лагерь', campName(x.camp)], ['Заезд', fmtD(x.start)], ['Выезд', fmtD(x.end)], ['Примечание', x.note]].filter(r => r[1]).map(([k, val]) => `<dt>${k}</dt><dd>${esc(val)}</dd>`).join('')}</dl></section>
      ${x.status === 'unplaced' ? `<div class="banner">${ic('info')}<div>Сотрудник останется в списке на обзоре. Решение принимает комендант.</div></div>` : ''}
    </div>`);
}
function allocDone(el, st) {
  const r = st.done, s = r.summary;
  const un = r.plan.arrivals.filter(x => x.status === 'unplaced');
  el.innerHTML = `${stepper(4)}
    <div class="card">${state('success', 'План применён', `${esc(r.filename)} · ${fmtDT(r.committed)}`)}
      <div class="kpi-row" style="max-width:900px;margin:0 auto">${kpiBox(s.placed_assigned + s.placed_auto, 'заселено', 'success')}${kpiBox(s.placed_auto, 'на новые места')}${kpiBox(s.departures, 'выезд оформлен')}${kpiBox(s.unplaced, 'не размещены', s.unplaced ? 'danger' : '')}</div>
      ${un.length ? `<div style="max-width:900px;margin:24px auto 0"><div class="caps muted" style="margin-bottom:8px">Без места</div><div class="list">${un.map(x => `<div class="li"><span class="badge danger">${ic('xc')}Не размещён</span><div class="grow"><b style="font-weight:500">${esc(x.fio)}</b> <span class="muted small">№ ${esc(x.tab)} · ${esc(x.dept || '')}</span><div class="small muted">${esc(x.reason)}</div></div>${shiftChip(x.shift)}</div>`).join('')}</div></div>` : ''}
      <div class="row" style="justify-content:center;margin-top:24px;gap:8px"><a class="btn outline" href="#/rooms">Открыть комнаты</a><button class="btn primary" data-next>${ic('upload')}Загрузить следующий список</button></div>
    </div>`;
  el.onclick = e => { if (e.target.closest('[data-next]')) { st.done = null; route(); } };
}

// ───────── «Шлюз»: девять постов импорта и полоса строк файла ─────────
const STRIP = {
  assigned: ['Закреплённое место', 's-ok'], auto: ['Подобрано место', 's-auto'], reassigned: ['Новое место', 's-new'],
  unplaced: ['Не размещён', 's-bad'], error: ['Ошибка в строке', 's-err'], skip: ['Уже проживает', 's-skip'],
  dup: ['Повтор строки', 's-skip'], departure: ['Выезд', 's-out'], warning: ['Выезд: проверить', 's-warn'],
};
function allocGate(el, st, v) {
  window.scrollTo(0, 0);
  const imp = st.imp, g = imp.plan.gate, parse = imp.parse || {};
  if (!g) { st.gate = false; return allocPlan(el, st, v); }
  const structBad = ['arrivals', 'departures'].some(k => parse[k] && (parse[k].missing?.length || parse[k].header_row == null));
  const bad = g.posts.some(p => p.status === 'error');
  const legend = ['assigned', 'auto', 'reassigned', 'unplaced', 'error', 'skip', 'departure'].filter(k => g.strip.some(r => r.st === k || (k === 'skip' && r.st === 'dup')));
  el.innerHTML = `${stepper(2, bad)}
    <div class="gate">
      <div class="gate-h"><div class="grow"><div class="caps muted">${esc(imp.filename)}</div><h1>Шлюз</h1><p class="muted small">Девять проверок файла до записи в базу</p></div>
        <div class="gate-ms"><span class="muted small num">Расчёт ${String(g.ms).replace('.', ',')} мс</span><button class="btn ghost sm" data-fast>Показать сразу</button></div></div>
      <ol class="posts">${g.posts.map((p, i) => `<li class="post ${p.status}" data-post="${i}" tabindex="0">
        <span class="pi num">${i + 1}</span><div class="pb"><b>${esc(p.title)}</b><span>${esc(p.value)}</span></div>
        <span class="ps">${p.status === 'ok' ? ic('check', 'sm') : p.status === 'warn' ? ic('info', 'sm') : ic('x', 'sm')}</span>
        ${p.ms != null ? `<span class="pms num">${String(p.ms).replace('.', ',')} мс</span>` : ''}
        <div class="pd">${p.details.map(d => `<div>${esc(d)}</div>`).join('')}</div></li>`).join('')}</ol>
      <section class="strip-card">
        <div class="row wrap" style="margin-bottom:12px"><span class="caps muted">Строки файла · ${g.strip.length}</span><span class="spacer"></span>
          <span class="legend-bar">${legend.map(k => `<span><i class="sc ${STRIP[k][1]}"></i>${STRIP[k][0].toLowerCase()}</span>`).join('')}</span></div>
        <div class="strip">${g.strip.map((r, i) => `<button class="sc ${STRIP[r.st]?.[1] || ''}" style="--i:${i}" data-srow="${r.dir}:${r.row}" title="${esc(`стр. ${r.row} · № ${r.tab || ''} · ${STRIP[r.st]?.[0] || r.st}`)}" aria-label="${esc(`Строка ${r.row}, ${STRIP[r.st]?.[0] || r.st}`)}"></button>`).join('')}</div>
        <p class="muted tiny" style="margin-top:10px">Нажмите на строку, чтобы увидеть решение и его трассу.</p>
      </section>
      ${parse.arrivals || parse.departures ? structureCard(parse, structBad) : ''}
      <div class="actionbar"><span class="grow small">${bad ? '<span class="t-danger">Есть ошибки: проверьте посты с крестиком</span>' : 'Проверки пройдены. В базу пока ничего не записано'}</span><button class="btn ghost" data-cancel>Отменить</button>
        <button class="btn primary lg" data-toplan ${structBad ? 'disabled' : ''}>К плану расселения${ic('arrow')}</button></div>
    </div>`;
  // посты загораются по очереди: показ замедлен, сам расчёт уже выполнен
  const posts = $$('.post', el), strip = $('.strip', el);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || st.gateSeen === imp.id;
  let timer = null;
  const finish = () => { clearTimeout(timer); posts.forEach(p => p.classList.add('on')); strip.classList.add('on'); $('[data-fast]', el)?.remove(); st.gateSeen = imp.id; };
  if (reduce) finish();
  else {
    let k = 0;
    const next = () => { if (k < posts.length) { posts[k++].classList.add('on'); timer = setTimeout(next, 210); } else finish(); };
    timer = setTimeout(next, 150);
  }
  el.oninput = null; el.onchange = null;
  el.onclick = async e => {
    const t = e.target.closest('button, [data-post]');
    if (!t) return;
    if (t.hasAttribute('data-fast')) finish();
    else if (t.dataset.post != null) t.classList.toggle('open');
    else if (t.dataset.srow) {
      const [dir, row] = t.dataset.srow.split(':');
      const x = (dir === 'in' ? imp.plan.arrivals : imp.plan.departures).find(r => String(r.row) === row);
      if (x) planRowDrawer(x); else toast('info', `Строка ${row}`, 'Повтор предыдущей строки, пропущена');
    }
    else if (t.hasAttribute('data-toplan')) { st.gate = false; allocPlan(el, st, v); window.scrollTo(0, 0); }
    else if (t.hasAttribute('data-remap')) remap(el, st, v);
    else if (t.hasAttribute('data-cancel')) { const ok = await dialog({ title: 'Отменить загрузку?', body: 'Фонд не изменится.', ok: 'Отменить', cancel: 'Вернуться', danger: true }); if (!ok) return; await api(`imports/${imp.id}/cancel`, { method: 'POST' }).catch(() => { }); st.imp = null; st.gate = false; pAllocation(el, {}, v); }
  };
  el.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-post]')) { e.preventDefault(); e.target.classList.toggle('open'); } };
}

// ───────── «Трасса»: воронка фильтров для одного решения ─────────
function funnelHtml(f) {
  if (!f) return '';
  const total = f.steps[0].left || 1;
  return `<div class="funnel">${f.steps.map((s, i) => `<div class="fs" style="--i:${i}">
      <span class="fl">${esc(s.label)}</span><span class="fb"><i style="width:${Math.max(s.left ? 1.5 : 0, s.left / total * 100)}%"></i></span>
      <span class="fn num">${s.left}</span><span class="fc num">${s.cut ? '−' + s.cut : ''}</span></div>`).join('')}
    <div class="fs-final ${f.bed ? 'ok' : 'zero'}" style="--i:${f.steps.length}">${f.bed
      ? `${ic('check', 'sm')}<span>Подошло ${plural(f.candidates, ['кровать', 'кровати', 'кроватей'])}. Выбрана <b>${esc(f.bed)}</b>: ${esc(f.tier || '')}</span>`
      : `${ic('x', 'sm')}<span>Подходящих кроватей: 0. Система не заселяет наугад</span>`}</div></div>`;
}

// ───────── «Вводная»: пробный расчёт без записи в базу ─────────
async function sandboxDrawer(st) {
  const imp = st.imp;
  openDrawer(`${drawerHead('Вводная', 'Проверка ситуации на копии фонда. В базу ничего не записывается', '<span class="badge outline">Не сохраняется</span>')}
    <div class="drawer-b"><div class="stack" style="gap:12px">${skel(80, '100%', 12)}${skel(80, '100%', 12)}${skel(80, '100%', 12)}</div></div>`, {
    onClick: async e => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      const preset = b.dataset.v, out = $('#v-out');
      b.classList.add('loading');
      try {
        const r = await api('sandbox', { method: 'POST', body: { preset, import_id: imp?.id, room: $('#v-room')?.value, date: $('#v-date')?.value } });
        out.innerHTML = sandboxResult(r);
        out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) { out.innerHTML = `<div class="banner danger">${ic('alert')}<div>${esc(err.message)}</div></div>`; }
      b.classList.remove('loading');
    },
  });
  const data = await api('rooms').catch(() => ({ rooms: [] }));
  const work = data.rooms.filter(r => r.status === 'work' && r.building !== 'П4');
  const occupied = work.filter(r => r.occupied > 0);
  const def = addDays(S.meta.today, 4);
  const body = `<div class="drawer-b">
      <div class="vcard"><div class="vh"><b>Закрыть комнату на ремонт</b><span class="muted small">Кого придётся переселить и как изменится план</span></div>
        <div class="row"><select class="select" id="v-room" aria-label="Комната">${occupied.map(r => `<option value="${r.id}">${esc(roomNo(r.id))} · ${esc(bldShort(r.building))} · живут ${r.occupied}</option>`).join('')}</select>
        <button class="btn dark" data-v="repair">Проверить</button></div></div>
      <div class="vcard"><div class="vh"><b>Сотрудница в Рудничном лагере</b><span class="muted small">Женского этажа там нет: правила 1 и 4 расходятся</span></div>
        <div class="row"><button class="btn dark" data-v="woman">Проверить</button></div></div>
      <div class="vcard"><div class="vh"><b>Ещё один гость в гостевой корпус</b><span class="muted small">Поместится ли дополнительная бронь на дату</span></div>
        <div class="row"><input type="date" class="input" id="v-date" value="${def}" min="${S.meta.today}" max="${addDays(S.meta.today, 30)}" aria-label="Дата"><button class="btn dark" data-v="guest">Проверить</button></div></div>
      <div id="v-out"></div>
      ${imp ? '' : '<p class="muted small">Загрузите список на пересменку, чтобы видеть и влияние на план расселения.</p>'}
    </div>`;
  setDrawer(`${drawerHead('Вводная', 'Проверка ситуации на копии фонда. В базу ничего не записывается', '<span class="badge outline">Не сохраняется</span>')}${body}`);
}
function sandboxResult(r) {
  const head = `<div class="vres-h"><b>${esc(r.title)}</b><span class="badge outline">Не сохранено</span></div>`;
  if (r.preset === 'repair') {
    return `<div class="vres">${head}
      <div class="caps muted" style="margin:12px 0 6px">Нужно переселить · ${r.residents.length}</div>
      ${r.residents.length ? `<div class="list">${r.residents.map(x => `<div class="li small"><span class="grow">${esc(x.fio)} <span class="muted">№ ${esc(x.tab)}</span></span><span class="num muted">${esc(x.bed)} · ${fmtDs(x.start)}–${fmtDs(x.end)}</span></div>`).join('')}</div>` : '<p class="muted small">В ближайшие 30 дней в комнате никто не живёт</p>'}
      ${r.diff ? `<div class="caps muted" style="margin:16px 0 6px">Изменения в плане · ${r.diff.length}</div>
        ${r.diff.length ? `<div class="list">${r.diff.map(x => `<div class="li small"><span class="grow">${esc(x.fio)} <span class="muted">№ ${esc(x.tab)}</span><div class="muted tiny">${esc(x.reason || '')}</div></span><span class="num nowrap">${esc(sbx(x.before))} → <b>${esc(sbx(x.after))}</b></span></div>`).join('')}</div>` : '<p class="muted small">План заезда не меняется</p>'}
        <p class="small" style="margin-top:8px">Без места: ${r.before.unplaced} → <b>${r.after.unplaced}</b></p>` : ''}
      <p class="muted tiny" style="margin-top:12px">Закрыть комнату по-настоящему можно на экране «Комнаты».</p></div>`;
  }
  if (r.preset === 'woman') {
    const x = r.person;
    return `<div class="vres">${head}<div class="decision ${x.status === 'placed' ? 'placed' : 'unplaced'}" style="margin-top:12px">${pBadge(x)}<div style="font-size:14px">${esc(x.reason || x.explain || '')}</div>${x.reason_code ? `<div class="tiny muted">Код причины: ${esc(x.reason_code)}</div>` : ''}</div>
      <div class="caps muted" style="margin:16px 0 8px">Трасса решения</div>${funnelHtml(x.funnel)}</div>`;
  }
  if (r.preset === 'guest') {
    return `<div class="vres">${head}
      <div class="vg"><div><b class="num">${r.booked}</b><span>мужчин в бронях на ${fmtD(r.date)}</span></div><div><b class="num">${r.beds}</b><span>кроватей в гостевом корпусе</span></div></div>
      <div class="meter lg" style="margin:12px 0"><i class="${r.fits ? '' : 'd'}" style="width:${Math.min(100, r.after / Math.max(r.beds, 1) * 100)}%"></i></div>
      <div class="banner ${r.fits ? 'success' : 'danger'}">${ic(r.fits ? 'checkc' : 'alert')}<div>${r.fits ? `Поместится: ${r.after} из ${r.beds}` : `Не поместится: ${r.after} на ${r.beds} кроватей. Нужна другая дата или решение коменданта`}</div></div></div>`;
  }
  return '';
}
const sbx = k => ({ unplaced: 'без места', error: 'ошибка', skip: 'пропущен' }[k] || k);

// ───────────────────────── Заявки ─────────────────────────
async function pRequests(el, q, v) {
  const role = S.user.role;
  if (role === 'worker') return reqWorker(el, v);
  if (role === 'master') return reqMaster(el, v, q);
  const st = S.cache.req || (S.cache.req = { f: 'open', camp: '', q: '' });
  if (q.f) st.f = q.f;
  el.innerHTML = skelPage();
  const all = await api('requests');
  if (!alive(v)) return;
  S.now = (await api('health')).now;
  const F = {
    open: ['Открытые', r => !['closed', 'rejected'].includes(r.status)], new: ['Новые', r => r.status === 'new'],
    critical: ['Критические', r => r.priority === 'critical' && !['closed', 'rejected', 'done'].includes(r.status)], overdue: ['Просроченные', r => r.overdue],
    done: ['На проверке', r => r.status === 'done'], closed: ['Закрытые', r => ['closed', 'rejected'].includes(r.status)],
  };
  const draw = () => {
    const ql = st.q.toLowerCase();
    const base = all.filter(r => !st.camp || r.camp === st.camp);
    const list = base.filter(F[st.f][1]).filter(r => !ql || r.title.toLowerCase().includes(ql) || r.room.toLowerCase().includes(ql) || String(r.id) === ql.replace('#', '') || (r.assignee_name || '').toLowerCase().includes(ql));
    el.innerHTML = `<div class="toolbar"><div class="chips">${Object.entries(F).map(([k, [l, fn]]) => { const n = base.filter(fn).length; if (!n && !['open', st.f].includes(k)) return ''; return `<button class="chip" data-f="${k}" aria-pressed="${st.f === k}">${l}<span class="cnt">${n}</span></button>`; }).join('')}</div>
        <span class="spacer"></span>${role === 'commandant' && all.length ? `<button class="btn primary" data-new>${ic('plus')}Новая заявка</button>` : ''}</div>
      <div class="toolbar"><div class="search grow" style="max-width:340px">${ic('search')}<input class="input" data-search placeholder="Поиск" value="${esc(st.q)}"><kbd>/</kbd></div>
        <div class="seg">${[['', 'Все'], [CAMP_P, 'Пионерский'], [CAMP_L, 'Рудничный']].map(([c, l]) => `<button data-camp="${c}" aria-pressed="${st.camp === c}">${l}</button>`).join('')}</div></div>
      ${list.length ? `<div class="table-wrap"><table class="table tstack"><thead><tr><th>№</th><th>Приоритет</th><th>Заявка</th><th>Комната</th><th>Статус</th><th>Исполнитель</th><th>Срок</th></tr></thead><tbody>
        ${list.map(r => `<tr class="click ${r.overdue ? 'row-danger' : ''}" data-id="${r.id}" tabindex="0"><td class="num muted st-hide">#${r.id}</td><td data-label="Приоритет">${prioChip(r.priority)}</td>
          <td class="who st-main"><b>${esc(r.title)}</b><span><span class="st-only">#${r.id} · </span>${esc(r.category)} · ${esc(r.author_name)} · ${fmtDT(r.created)}</span></td><td class="num" data-label="Комната">${esc(r.room)}</td><td data-label="Статус">${reqBadge(r.status)}</td>
          <td class="small" data-label="Исполнитель">${r.assignee_name ? esc(short(r.assignee_name)) : '<span class="t-warn">Не назначен</span>'}</td><td class="small nowrap">${dueText(r)}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="card">${all.length ? state('search', 'Нет заявок по фильтру') : state('empty', 'Заявок нет', 'Новые заявки появятся здесь.', role === 'commandant' ? `<button class="btn primary" data-new>${ic('plus')}Создать первую заявку</button>` : '')}</div>`}`;
  };
  draw();
  el.oninput = e => { if (e.target.matches('[data-search]')) { st.q = e.target.value; draw(); const s = $('[data-search]', el); s.focus(); s.setSelectionRange(st.q.length, st.q.length); } };
  el.onclick = e => {
    const t = e.target.closest('button, tr[data-id]');
    if (!t) return;
    if (t.dataset.f) { st.f = t.dataset.f; draw(); }
    else if (t.dataset.camp !== undefined) { st.camp = t.dataset.camp; draw(); }
    else if (t.dataset.id) openRequest(+t.dataset.id, () => pRequests(el, {}, v));
    else if (t.hasAttribute('data-new')) newRequestDrawer({ reload: () => pRequests(el, {}, v) });
  };
}
async function reqWorker(el, v) {
  el.innerHTML = skelPage();
  const [list, me] = await Promise.all([api('requests'), api('me')]);
  if (!alive(v)) return;
  S.now = (await api('health')).now;
  const open = list.filter(r => !['closed', 'rejected'].includes(r.status)), closed = list.filter(r => ['closed', 'rejected'].includes(r.status));
  el.innerHTML = `${me.stay && list.length ? `<div class="page-head"><div class="grow"></div><button class="btn primary" data-new>${ic('plus')}Новая заявка</button></div>` : ''}
    ${!list.length ? `<div class="card">${state('empty', 'Заявок нет', me.stay ? `Комната ${esc(me.stay.room.id)}` : 'Заявку можно подать во время вахты.', me.stay ? `<button class="btn primary" data-new>${ic('plus')}Новая заявка</button>` : '')}</div>` : ''}
    <div class="stack">${open.map(reqCard).join('')}</div>
    ${closed.length ? `<div class="section-label caps" style="margin:24px 0 12px"><span class="cross"></span>Закрытые</div><div class="stack">${closed.map(reqCard).join('')}</div>` : ''}`;
  el.onclick = e => {
    const c = e.target.closest('[data-id]');
    if (c) return openRequest(+c.dataset.id, () => reqWorker(el, v));
    if (e.target.closest('[data-new]')) newRequestDrawer({ room: me.stay?.room.id, reload: () => reqWorker(el, v) });
  };
}
const reqCard = r => `<button class="req-card ${r.priority === 'critical' && !['closed', 'rejected', 'done'].includes(r.status) ? 'crit' : ''}" data-id="${r.id}">
  <div class="row wrap">${reqBadge(r.status)}${prioChip(r.priority)}<span class="spacer"></span><span class="muted small num">#${r.id}</span></div>
  <h3>${esc(r.title)}</h3><div class="meta"><span>${ic('door', 'sm')} ${esc(roomLabel(r.room))}</span><span>${esc(r.category)}</span>${r.assignee_name ? `<span>${ic('user', 'sm')} ${esc(short(r.assignee_name))}</span>` : ''}${dueText(r)}</div>
  ${r.status === 'done' && S.user.role === 'worker' ? `<div class="banner success small">${ic('checkc')}<div>Готово. Проверьте и подтвердите.</div></div>` : ''}</button>`;
async function reqMaster(el, v, q) {
  const st = S.cache.mreq || (S.cache.mreq = { tab: 'mine' });
  el.innerHTML = skelPage();
  const list = await api('requests');
  if (!alive(v)) return;
  S.now = (await api('health')).now;
  const me = S.user.tab;
  const tabs = {
    mine: ['В работе', r => r.assignee_tab === me && ['assigned', 'in_progress'].includes(r.status)],
    new: ['Новые', r => r.status === 'new'],
    done: ['На проверке', r => r.assignee_tab === me && r.status === 'done'],
  };
  const cur = list.filter(tabs[st.tab][1]);
  el.innerHTML = `<div class="tabs" role="tablist" style="margin-bottom:16px">${Object.entries(tabs).map(([k, [l, fn]]) => { const n = list.filter(fn).length; return `<button role="tab" data-tab="${k}" aria-selected="${st.tab === k}">${l}<span class="cnt ${k === 'new' && n ? 'danger' : ''}">${n}</span></button>`; }).join('')}</div>
    ${cur.length ? `<div class="grid g2">${cur.map(r => `<div class="req-card ${r.priority === 'critical' ? 'crit' : ''}" data-id="${r.id}">
      <div class="row wrap">${reqBadge(r.status)}${prioChip(r.priority)}<span class="spacer"></span><span class="muted small num">#${r.id}</span></div>
      <h3>${esc(r.title)}</h3>${r.descr ? `<p class="small muted">${esc(r.descr)}</p>` : ''}
      <div class="meta"><span>${ic('door', 'sm')} ${esc(roomLabel(r.room))} · ${esc(campShort(r.camp))}</span><span>${esc(r.category)}</span>${dueText(r)}</div>
      <div class="row wrap" style="margin-top:4px">
        ${r.status === 'new' ? `<button class="btn primary" data-do="take" data-rid="${r.id}">${ic('wrench')}Взять в работу</button>` : ''}
        ${r.status === 'assigned' ? `<button class="btn primary" data-do="start" data-rid="${r.id}">${ic('wrench')}Начать работу</button>` : ''}
        ${r.status === 'in_progress' ? `<button class="btn primary" data-do="done" data-rid="${r.id}">${ic('check')}Выполнено</button>` : ''}
        <button class="btn outline" data-open="${r.id}">Подробнее</button></div></div>`).join('')}</div>`
      : `<div class="card">${state(st.tab === 'new' ? 'success' : 'empty', st.tab === 'mine' ? 'Заявок в работе нет' : st.tab === 'new' ? 'Новых заявок нет' : 'Нет заявок на проверке')}</div>`}`;
  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) { st.tab = t.dataset.tab; return reqMaster(el, v); }
    if (t.dataset.open) return openRequest(+t.dataset.open, () => reqMaster(el, v));
    if (t.dataset.do) return doReqAction(+t.dataset.rid, t.dataset.do, t, () => reqMaster(el, v));
  };
}
async function doReqAction(id, action, btn, reload, extra = {}) {
  let comment = '';
  if (['done', 'reopen', 'reject'].includes(action)) {
    comment = await dialog({
      title: { done: 'Отметить выполнение', reopen: 'Вернуть в работу', reject: 'Отклонить заявку' }[action],
      body: { done: 'Что сделано?', reopen: 'Что осталось не так?', reject: 'Причину увидит автор.' }[action],
      ok: { done: 'Выполнено', reopen: 'Вернуть', reject: 'Отклонить' }[action], danger: action === 'reject',
      input: { label: 'Комментарий', required: true, placeholder: action === 'done' ? 'Заменил смеситель, протечки нет' : '' },
    });
    if (comment === null) return;
  }
  btn?.classList.add('loading');
  try {
    const r = await api(`requests/${id}/action`, { method: 'POST', body: { action, comment, ...extra } });
    toast('success', { take: 'Заявка ваша', start: 'Работа начата', done: 'Отмечено как выполнено', confirm: 'Заявка закрыта', reopen: 'Возвращена в работу', reject: 'Заявка отклонена', assign: 'Мастер назначен', comment: 'Комментарий добавлен' }[action], `#${id} · ${REQ_ST[r.status][0]}`);
    updateBadges();
    reload && reload(r);
    return r;
  } catch (e) {
    btn?.classList.remove('loading');
    toast('error', 'Действие не выполнено', e.message, 6000);
    if (e.code === 'BAD_STATE') reload && reload();
  }
}
async function openRequest(id, reload) {
  openDrawer(`${drawerHead('Заявка #' + id)}<div class="drawer-b">${skel(80)}${skel(200)}</div>`);
  let r, masters = [];
  try {
    [r, masters] = await Promise.all([api('requests/' + id), S.user.role === 'commandant' ? api('requests/masters') : []]);
  } catch (e) { return setDrawer(`${drawerHead('Заявка #' + id)}<div class="drawer-b">${errorState(e)}</div>`); }
  const role = S.user.role;
  const acts = [];
  if (role === 'commandant' && ['new', 'assigned', 'in_progress'].includes(r.status)) acts.push('assign');
  if (role === 'commandant' && ['new', 'assigned'].includes(r.status)) acts.push('reject');
  if (role === 'master' && r.status === 'new') acts.push('take');
  if (role === 'master' && r.status === 'assigned' && r.assignee_tab === S.user.tab) acts.push('start');
  if (role === 'master' && r.status === 'in_progress' && r.assignee_tab === S.user.tab) acts.push('done');
  if ((role === 'commandant' || (role === 'worker' && r.author_tab === S.user.tab)) && r.status === 'done') acts.push('reopen', 'confirm');
  const roomMasters = masters.filter(m => m.camp === r.camp);
  setDrawer(`${drawerHead(esc(r.title), `#${r.id} · ${esc(r.category)} · ${esc(roomLabel(r.room))}, ${esc(campName(r.camp))}`, reqBadge(r.status))}
    <div class="drawer-b">
      ${r.overdue ? `<div class="banner danger">${ic('clock')}<div><b>Срок истёк ${fmtDT(r.due)}.</b> Ответственный: ${r.assignee_name ? esc(r.assignee_name) : 'не назначен'}.</div></div>` : ''}
      <dl class="dl"><dt>Приоритет</dt><dd>${prioChip(r.priority)}</dd><dt>Срок</dt><dd class="num">${fmtDT(r.due)}</dd><dt>Автор</dt><dd>${esc(r.author_name)} <span class="muted small">(${esc(S.meta.roles[r.author_role] || r.author_role)})</span></dd>
        <dt>Исполнитель</dt><dd>${r.assignee_name ? esc(r.assignee_name) + ` <span class="muted small">№ ${esc(r.assignee_tab)}</span>` : '<span style="color:#B34E00">Не назначен</span>'}</dd>${r.descr ? `<dt>Описание</dt><dd>${esc(r.descr)}</dd>` : ''}</dl>
      ${r.room_state || r.issues?.length ? techBlock(r.issues?.length ? r.issues : [], { title: 'Состояние комнаты' }) : ''}
      ${['master', 'commandant'].includes(role) && !['closed', 'rejected'].includes(r.status) && !r.issues?.some(x => x.avail) ? `<button class="btn outline sm" data-a="issue">${ic('barrier', 'sm')}Отметить состояние комнаты</button>` : ''}
      ${acts.includes('assign') ? `<div class="field assign"><label for="as">${r.assignee_name ? 'Переназначить мастера' : 'Назначить мастера'}</label><div class="row"><select class="select" id="as">${roomMasters.map(m => `<option value="${esc(m.tab)}" ${m.tab === r.assignee_tab ? 'selected' : ''}>${esc(m.fio)} · ${esc(m.position)} · ${m.shift === 'Дневная' ? 'день' : 'ночь'}</option>`).join('')}</select><button class="btn dark" data-a="assign">Назначить</button></div></div>` : ''}
      <section><div class="caps muted" style="margin-bottom:12px">История</div><div class="timeline">${r.events.map(e => `<div class="tl ${e.kind}"><div>${esc(e.text)}</div><div class="m">${fmtDT(e.ts)} · ${esc(e.actor)}</div></div>`).join('')}</div></section>
      <div class="field"><label for="cm">Комментарий</label><textarea class="textarea" id="cm" rows="2"></textarea><div><button class="btn sm outline" data-a="comment">Отправить</button></div></div>
    </div>
    ${acts.filter(a => a !== 'assign').length ? `<div class="drawer-f">
      ${acts.includes('reject') ? '<button class="btn danger-outline" data-a="reject">Отклонить</button>' : ''}${acts.includes('reopen') ? '<button class="btn outline" data-a="reopen">Вернуть в работу</button>' : ''}
      ${acts.includes('take') ? `<button class="btn primary" data-a="take">${ic('wrench')}Взять в работу</button>` : ''}${acts.includes('start') ? `<button class="btn primary" data-a="start">${ic('wrench')}Начать работу</button>` : ''}
      ${acts.includes('done') ? `<button class="btn primary" data-a="done">${ic('check')}Выполнено</button>` : ''}${acts.includes('confirm') ? `<button class="btn primary" data-a="confirm">${ic('checkc')}Подтвердить выполнение</button>` : ''}</div>` : ''}`);
  drawerEl.onclick = async e => {
    if (e.target.closest('[data-close]')) return closeDrawer();
    const ti = e.target.closest('[data-issue]');
    if (ti) return openIssue(+ti.dataset.issue, reload);
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'issue') return issueForm({ kind: 'room', obj: r.room, request_id: r.id, title: r.title, impact: r.priority === 'critical' ? 'closed' : 'repair', reload: () => openRequest(id, reload) });
    if (a === 'comment') {
      const text = $('#cm').value.trim();
      if (!text) { $('#cm').focus(); return; }
      b.classList.add('loading');
      try { await api(`requests/${id}/action`, { method: 'POST', body: { action: 'comment', comment: text } }); openRequest(id, reload); } catch (err) { toast('error', 'Не добавлено', err.message); b.classList.remove('loading'); }
      return;
    }
    const extra = a === 'assign' ? { assignee: $('#as').value } : {};
    const res = await doReqAction(id, a, b, null, extra);
    if (res) { reload && reload(); openRequest(id, reload); }
  };
}
async function newRequestDrawer({ room = '', reload } = {}) {
  const role = S.user.role;
  let rooms = [];
  if (role !== 'worker') { try { rooms = (await api('rooms')).rooms.map(r => r.id); } catch { /* ввод вручную */ } }
  const f = { category: '', priority: 'normal' };
  openDrawer(`${drawerHead('Новая заявка', role === 'worker' ? `Комната ${esc(room)}` : '')}
    <form class="drawer-b" id="rf">
      ${role !== 'worker' ? `<div class="field"><label for="rroom">Комната</label><input class="input" id="rroom" list="rooms-dl" value="${esc(room)}" placeholder="П2-308" required><datalist id="rooms-dl">${rooms.map(r => `<option value="${r}">`).join('')}</datalist></div>` : ''}
      <div class="field"><span class="label">Что случилось</span><div class="cat-pick" role="group">${S.meta.categories.map(c => `<button type="button" data-cat="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('')}</div></div>
      <div class="field"><label for="rtitle">Описание</label><input class="input" id="rtitle" maxlength="120" placeholder="Не работает розетка у окна" required></div>
      <div class="field"><label for="rdescr">Подробности</label><textarea class="textarea" id="rdescr" rows="2"></textarea></div>
      <div class="field"><span class="label">Срочность</span><div class="prio-pick">
        ${Object.entries(S.meta.priorities).map(([k, p]) => `<label><input type="radio" name="prio" value="${k}" ${k === 'normal' ? 'checked' : ''}><div><b>${p.label} · до ${p.hours} ч</b><span>${{ critical: 'Нет воды, тепла или света', high: 'Мешает, но не опасно', normal: 'Плановый ремонт' }[k]}</span></div></label>`).join('')}
      </div></div>
      <div class="err" id="rerr" hidden></div>
    </form>
    <div class="drawer-f"><button class="btn outline" data-close>Отмена</button><button class="btn primary" data-send>Отправить</button></div>`, {
    onClick: async e => {
      const c = e.target.closest('[data-cat]');
      if (c) { f.category = c.dataset.cat; $$('[data-cat]').forEach(b => b.setAttribute('aria-pressed', b === c ? 'true' : 'false')); return; }
      const s = e.target.closest('[data-send]');
      if (!s) return;
      const body = { category: f.category, priority: $('input[name=prio]:checked').value, title: $('#rtitle').value, descr: $('#rdescr').value, room: role === 'worker' ? room : $('#rroom').value.trim() };
      const err = !body.category ? 'Выберите, что случилось' : body.title.trim().length < 3 ? 'Опишите проблему в нескольких словах' : (!body.room ? 'Укажите комнату' : '');
      if (err) { const re = $('#rerr'); re.hidden = false; re.innerHTML = `${ic('alert', 'sm')}<span>${err}</span>`; return; }
      s.classList.add('loading');
      try {
        const r = await api('requests', { method: 'POST', body });
        closeDrawer();
        toast('success', `Заявка #${r.id} принята`, `Срок до ${fmtDT(r.due)}`);
        reload ? reload() : (location.hash === '#/requests' ? route() : go('requests'));
      } catch (er) { s.classList.remove('loading'); const re = $('#rerr'); re.hidden = false; re.innerHTML = `${ic('alert', 'sm')}<span>${esc(er.message)}</span>`; }
    },
  });
}

// ───────────────────────── Вахтовик: главная ─────────────────────────
async function pHome(el, q, v) {
  el.innerHTML = skelPage();
  const [me, reqs] = await Promise.all([api('me'), api('requests')]);
  if (!alive(v)) return;
  const e = me.employee, st = me.stay;
  const openReqs = reqs.filter(r => !['closed', 'rejected'].includes(r.status));
  if (!st) {
    el.innerHTML = `<div class="card">${state('off', 'Сейчас вы не на вахте', me.next_stay ? `Следующий заезд ${fmtD(me.next_stay.start)}, кровать ${esc(me.next_stay.bed)}` : 'Дата следующего заезда пока неизвестна')}</div>
      <div class="card" style="margin-top:16px"><dl class="dl"><dt>Сотрудник</dt><dd>${esc(e.fio)} · № ${esc(e.tab)}</dd><dt>Подразделение</dt><dd>${esc(e.dept || '')}</dd><dt>Смена</dt><dd>${shiftChip(e.shift)}</dd><dt>Лагерь</dt><dd>${esc(campName(e.camp))}, ${esc(campSub(e.camp))}</dd></dl></div>`;
    return;
  }
  const myIss = (st.room_issues || []).filter(i => i.avail);
  const myBanner = myIss.length ? `<div class="banner ${blocking(myIss[0].avail) ? (myIss[0].avail === 'closed' ? 'danger' : 'repair') : 'warning'} home-iss" style="margin-bottom:16px">${ic(AV[myIss[0].avail][1])}<div><b>В вашей комнате: ${AV[myIss[0].avail][0].toLowerCase()}.</b> ${myIss.map(i => esc(i.title)).join('; ')}. ${blocking(myIss[0].avail) && myIss[0].avail !== 'finished' ? etaText(myIss[0].eta, 'Ожидаемое завершение ') + '.' : AV_HINT[myIss[0].avail] + '.'} <a href="#/repairs">Подробнее</a></div></div>` : '';
  const total = daysBetween(st.start, st.end), passed = Math.max(0, Math.min(total, daysBetween(st.start, S.meta.today) + 1));
  el.innerHTML = `${myBanner}<div class="grid" style="grid-template-columns:minmax(0,3fr) minmax(0,2fr)" id="h-grid">
    <section class="hero-room" id="hero">
      <svg class="topo" id="h-topo" aria-hidden="true"></svg>
      <div class="hr-cap caps">${esc(campName(st.camp))} · ${esc(campSub(st.camp))}</div>
      <div class="hr-label">комната</div>
      <div class="hr-num num" aria-label="Комната ${esc(roomNo(st.room.id))}">${[...roomNo(st.room.id)].map((ch, i) => /\d/.test(ch) ? `<span class="dg" style="--i:${i}" data-d="${ch}"><b>${[0,1,2,3,4,5,6,7,8,9].map(n => `<i>${n}</i>`).join('')}</b></span>` : `<span class="dg-s">${esc(ch)}</span>`).join('')}<small class="hr-bed">кровать ${esc(st.bed.split('-').pop())}</small></div>
      <div class="row wrap hr-tags" style="gap:8px">${shiftChip(e.shift)}${st.room.women ? '<span class="badge yellow">Женский этаж</span>' : ''}</div>
      <div class="facts hr-facts"><div><b>${fmtDL(st.start)} – ${fmtDL(st.end)}</b>вахта</div><div><b>День <span id="hr-day">0</span> из ${total}</b>до выезда ${plural(Math.max(0, daysBetween(S.meta.today, st.end)), ['день', 'дня', 'дней'])}</div><div><b>${esc(bldName(st.room.building))}</b>корпус ${esc(st.room.building)}, ${st.room.floor} этаж</div></div>
      <div class="hr-track"><i class="hr-fill" id="hr-fill"></i><span class="hr-dot" id="hr-dot"></span></div>
    </section>
    <section class="card"><div class="card-h"><h2>Соседи</h2></div>
      <div class="list">${st.roommates.length ? st.roommates.map(m => `<div class="li">${ic('user')}<div class="grow">${esc(m.fio)}<div class="muted small">кровать ${esc(m.bed)}</div></div></div>`).join('') : '<p class="muted small">Вы живёте один</p>'}
      ${st.partner ? `<div class="li">${ic('refresh')}<div class="grow">${esc(st.partner.fio)}<div class="muted small">сменщик</div></div></div>` : ''}</div>
    </section>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <section class="card"><div class="card-h"><h2>Спорт</h2><span class="spacer"></span><a class="btn sm ghost" href="#/sport">Расписание ${ic('arrow', 'sm')}</a></div>
      ${me.bookings.length ? `<div class="list">${me.bookings.map(b => `<div class="li"><span class="num" style="width:100px">${wd(b.date)}, ${fmtDs(b.date)}</span><div class="grow"><b style="font-weight:500">${esc(b.facility)}</b> <span class="muted small num">${b.start}–${b.end}</span></div><span class="okmark">${ic('check', 'sm')}</span></div>`).join('')}</div>` : state('empty', 'Записей нет', '', `<a class="btn primary" href="#/sport">Записаться</a>`)}
    </section>
    <section class="card"><div class="card-h"><h2>Заявки</h2><span class="spacer"></span><button class="btn sm outline" data-new>${ic('plus', 'sm')}Новая</button></div>
      ${openReqs.length ? `<div class="list">${openReqs.map(r => `<a class="li" href="#/requests" style="text-decoration:none"><div class="grow"><div class="t small">${esc(r.title)}</div><div class="muted tiny">#${r.id} · ${esc(r.category)}</div></div>${reqBadge(r.status)}</a>`).join('')}</div>` : '<p class="muted small">Нет открытых заявок</p>'}
    </section>
  </div>`;
  if (window.innerWidth < 1000) $('#h-grid').style.gridTemplateColumns = '1fr';
  el.onclick = ev => { if (ev.target.closest('[data-new]')) newRequestDrawer({ room: st.room.id, reload: () => pHome(el, q, v) }); };
  // ── движение ──
  const hero = $('#hero'), still = reduced();
  drawTopo($('#h-topo'), st.camp === CAMP_P ? 10 : 14, st.camp === CAMP_P ? 1800 : 2700);
  const w = Math.round(pct(passed, total));
  if (still) {
    $$('.dg', hero).forEach(d => { d.style.setProperty('--n', d.dataset.d); d.classList.add('set'); });
    $('#hr-day').textContent = passed; $('#hr-fill').style.width = w + '%'; $('#hr-dot').style.left = w + '%'; hero.classList.add('go');
  } else {
    requestAnimationFrame(() => {
      hero.classList.add('go');
      $$('.dg', hero).forEach(d => { d.style.setProperty('--n', d.dataset.d); d.classList.add('set'); });
      $('#hr-fill').style.width = w + '%'; $('#hr-dot').style.left = w + '%';
      tween($('#hr-day'), 0, passed, 1400);
    });
    // лёгкий параллакс: рельеф и цифра следуют за курсором
    let raf = 0, rect = null;
    hero.addEventListener('pointerenter', () => { rect = hero.getBoundingClientRect(); });
    hero.addEventListener('pointermove', ev => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0; const r = rect || hero.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - .5, y = (ev.clientY - r.top) / r.height - .5;
        hero.style.setProperty('--px', (x * 26).toFixed(1) + 'px'); hero.style.setProperty('--py', (y * 16).toFixed(1) + 'px');
      });
    });
    hero.addEventListener('pointerleave', () => { hero.style.setProperty('--px', '0px'); hero.style.setProperty('--py', '0px'); });
  }
}

// ───────────────────────── Спорт: вахтовик ─────────────────────────
async function pSport(el, q, v) {
  const st = S.cache.sport || (S.cache.sport = { day: S.meta.today });
  el.innerHTML = skelPage();
  const [me, sessions] = await Promise.all([api('me'), api(`sport/sessions?from=${S.meta.today}&to=${addDays(S.meta.today, 6)}`)]);
  if (!alive(v)) return;
  let data = sessions;
  const e = me.employee;
  const days = [...Array(7)].map((_, i) => addDays(S.meta.today, i));
  const camp = me.stay?.camp || e.camp;
  const draw = (flash = new Set()) => {
    const list = data.filter(s => s.date === st.day);
    const mine = data.filter(s => s.mine);
    el.innerHTML = `<p class="muted small" style="margin:-4px 0 16px">${esc(campName(camp))}, ${esc(campSub(camp))}</p>
      ${!me.stay ? `<div class="banner warning" style="margin-bottom:16px">${ic('cal')}<div>Запись доступна в дни вахты.</div></div>` : ''}
      ${mine.length ? `<div class="mybk"><span class="caps muted">Ваши записи</span>${mine.map(s => `<button class="mybk-i" data-day="${s.date}" title="Показать день">${ic('check', 'sm')}<span class="num">${wd(s.date)} ${fmtDs(s.date)}, ${s.start}</span><span class="muted">${esc(s.facility)}</span></button>`).join('')}</div>` : ''}
      <div class="days" role="group" aria-label="День">${days.map(d => { const n = data.filter(s => s.date === d && !s.past && s.free > 0 && s.on_site).length; return `<button class="daybtn ${n ? '' : 'off'}" data-day="${d}" aria-pressed="${st.day === d}"><small>${d === S.meta.today ? 'сегодня' : wd(d)}</small><b>${pd(d).getUTCDate()}</b></button>`; }).join('')}</div>
      <div class="slots" style="margin-top:16px">${list.length ? list.map(s => slot(s, e, flash.has(s.id))).join('') : `<div class="card">${state('empty', 'В этот день занятий нет')}</div>`}</div>`;
  };
  draw();
  const refresh = async (silent = true) => {
    try {
      const nd = await api(`sport/sessions?from=${S.meta.today}&to=${addDays(S.meta.today, 6)}`, { retries: 0 });
      const changed = new Set(nd.filter(n => { const o = data.find(x => x.id === n.id); return o && (o.booked !== n.booked || o.mine !== n.mine); }).map(n => n.id));
      data = nd;
      if (changed.size || !silent) draw(changed);
    } catch { /* индикатор офлайна */ }
  };
  S.timers.push(setInterval(() => { if (alive(v) && document.visibilityState === 'visible' && !$('.modal')) refresh(); }, 15000));
  el.onclick = async ev => {
    const d = ev.target.closest('[data-day]');
    if (d) { st.day = d.dataset.day; return draw(); }
    const b = ev.target.closest('[data-book],[data-cancel]');
    if (!b) return;
    const sid = +(b.dataset.book || b.dataset.cancel);
    const s = data.find(x => x.id === sid);
    if (b.dataset.book) {
      if (s.shift_conflict) {
        const ok = await dialog({ title: 'Занятие пересекается со сменой', body: `Ваша смена ${e.shift === 'Дневная' ? '08:00–20:00' : '20:00–08:00'}, занятие ${s.start}–${s.end}.`, ok: 'Записаться' });
        if (!ok) return;
      }
      b.classList.add('loading');
      try {
        const r = await api('sport/book', { method: 'POST', body: { session_id: sid }, retries: 1 });
        toast('success', r.already ? 'Вы уже записаны' : 'Вы записаны', `${esc(s.facility)}, ${wd(s.date)} ${fmtDs(s.date)} в ${s.start}`);
      } catch (err) {
        toast(['FULL', 'FACILITY_CLOSED'].includes(err.code) ? 'warning' : 'error', err.code === 'FULL' ? 'Мест больше нет' : err.code === 'FACILITY_CLOSED' ? 'Зал закрыт' : 'Запись не выполнена', err.message, 6000);
      }
      await refresh(false);
      const card = $(`[data-sid="${sid}"]`); card?.classList.add('just');
    } else {
      const ok = await dialog({ title: 'Отменить запись?', body: `${esc(s.facility)}, ${wd(s.date)} ${fmtDs(s.date)} в ${s.start}`, ok: 'Отменить запись', cancel: 'Оставить', danger: true });
      if (!ok) return;
      b.classList.add('loading');
      try { await api('sport/cancel', { method: 'POST', body: { session_id: sid }, retries: 1 }); toast('success', 'Запись отменена'); }
      catch (err) { toast('error', 'Не отменено', err.message); }
      refresh(false);
    }
  };
}
function slot(s, e, flash) {
  const low = s.free > 0 && s.free <= 3;
  const fs = s.facility_state, shut = fs && fs.blocking;
  let btn;
  if (shut && !s.past) btn = `<span class="slot-note shut">${ic(AV[fs.avail][1], 'sm')}${fs.avail === 'finished' ? 'Скоро откроется' : 'Зал закрыт'}</span>`;
  else if (s.mine) btn = s.past ? `<span class="slot-note">${ic('check', 'sm')}Были записаны</span>` : `<button class="btn quiet" data-cancel="${s.id}">Отменить</button>`;
  else if (s.past) btn = '<span class="slot-note">Прошло</span>';
  else if (s.free <= 0) btn = '<span class="slot-note">Мест нет</span>';
  else if (!s.on_site) btn = '<span class="slot-note">Не на вахте</span>';
  else btn =  `<button class="btn primary" data-book="${s.id}" aria-label="Записаться: ${esc(s.facility)}, ${s.start}">Записаться</button>`;
  return `<div class="slot ${shut ? 'shut' : ''} ${s.mine ? 'mine' : ''} ${s.free <= 0 && !s.mine ? 'full' : ''} ${s.past ? 'past' : ''} ${flash ? 'just' : ''}" data-sid="${s.id}">
    <div class="time num">${s.start}<small>до ${s.end}</small></div>
    <div class="what"><b>${esc(s.facility)}${s.mine ? `<span class="mine-tag">${ic('check', 'sm')}Вы записаны</span>` : ''}</b><span class="muted small">${esc(s.type)} · ${esc(short(s.instructor))}</span>
      ${fs ? `<span class="slot-av">${avBadge(fs.avail)}<span>${esc(fs.title)}${shut && fs.avail !== 'finished' ? ` · ${etaText(fs.eta).toLowerCase()}` : ''}</span></span>` : ''}
      ${s.shift_conflict && !s.past ? `<span class="warn">Совпадает со сменой</span>` : ''}</div>
    <div class="cap"><div class="meter"><i class="${s.free <= 0 ? 'g' : low ? 'o2' : 'n'}" style="width:${pct(s.booked, s.capacity)}%"></i></div>
      <span class="num">${s.free <= 0 ? '<b>Мест нет</b>' : low ? `<b class="t-warn">Осталось ${s.free}</b>` : `Свободно ${s.free}`} из ${s.capacity}</span></div>
    ${btn}</div>`;
}

// ───────────────────────── Спорт: инструктор ─────────────────────────
async function pInstructor(el, q, v) {
  const st = S.cache.ins || (S.cache.ins = { day: S.meta.today, sid: null });
  el.innerHTML = skelPage();
  const facs = (await api('sport/facilities')).filter(f => f.instructor === S.user.name);
  const sessions = (await api(`sport/sessions?from=${S.meta.today}&to=${addDays(S.meta.today, 6)}`)).filter(s => facs.some(f => f.id === s.facility_id));
  if (!alive(v)) return;
  const days = [...Array(7)].map((_, i) => addDays(S.meta.today, i));
  const list = sessions.filter(s => s.date === st.day);
  if (!list.find(s => s.id === st.sid)) st.sid = (list.find(s => !s.past) || list[0])?.id || null;
  el.innerHTML = `<div class="page-head"><div class="grow"><h1>${facs.map(f => esc(f.name)).join(', ')}</h1><p>${esc(campName(facs[0]?.camp || ''))} · ${facs.map(f => `${esc(f.name.toLowerCase())}: ${f.capacity} мест`).join(', ')}</p></div></div>
    <div class="days" role="group" aria-label="День">${days.map(d => `<button class="daybtn" data-day="${d}" aria-pressed="${st.day === d}"><small>${d === S.meta.today ? 'сегодня' : wd(d)}</small><b>${pd(d).getUTCDate()}</b></button>`).join('')}</div>
    <div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(0,3fr);margin-top:16px" id="ins-grid">
      <section class="slots">${list.length ? list.map(s => `<button class="slot ${s.id === st.sid ? 'mine' : ''} ${s.past ? 'past' : ''}" data-sid="${s.id}" style="text-align:left;cursor:pointer;grid-template-columns:80px 1fr">
        <div class="time">${s.start}<small>до ${s.end}</small></div><div class="what"><b>${esc(s.facility)}</b><span class="muted small">${esc(s.type)}</span>
        <div class="cap"><div class="meter"><i class="${s.free <= 0 ? 'd' : s.free <= 3 ? 'y' : 'n'}" style="width:${pct(s.booked, s.capacity)}%"></i></div><span class="num">${s.booked} / ${s.capacity}</span></div></div></button>`).join('') : `<div class="card">${state('empty', 'В этот день занятий нет')}</div>`}</section>
      <section class="card" id="roster">${st.sid ? skel(300) : state('empty', 'Выберите занятие')}</section>
    </div>`;
  if (window.innerWidth < 1000) $('#ins-grid').style.gridTemplateColumns = '1fr';
  const loadRoster = async () => {
    if (!st.sid) return;
    const box = $('#roster');
    let r;
    try { r = await api(`sport/sessions/${st.sid}/roster`); } catch (e) { box.innerHTML = errorState(e); return; }
    const s = r.session, canMark = s.date <= S.meta.today;
    const came = r.people.filter(p => p.attended === 1).length;
    box.innerHTML = `<div class="card-h"><div class="grow"><h2>${esc(s.facility)} · ${wd(s.date)} ${fmtDs(s.date)}, ${s.start}–${s.end}</h2></div></div>
      <div class="row" style="gap:24px;margin-bottom:16px;flex-wrap:wrap"><div class="kpi"><span class="v num">${s.booked}<small>/ ${s.capacity}</small></span><span class="l">записано</span></div>
        <div class="kpi ${s.free <= 0 ? 'danger' : ''}"><span class="v num">${Math.max(0, s.free)}</span><span class="l">${s.free <= 0 ? 'мест нет' : 'свободно'}</span></div>
        <div class="kpi success"><span class="v num">${came}</span><span class="l">пришли</span></div>
        <div class="grow" style="min-width:160px"><div class="meter lg"><i class="${s.free <= 0 ? 'd' : 'n'}" style="width:${pct(s.booked, s.capacity)}%"></i></div></div></div>
      <form class="row" id="walk" style="margin-bottom:12px"><input class="input" id="wtab" inputmode="numeric" placeholder="Табельный номер" ${s.free <= 0 ? 'disabled' : ''}><button class="btn dark" ${s.free <= 0 ? 'disabled' : ''}>${ic('plus', 'sm')}Записать</button></form>
      ${s.free <= 0 ? `<div class="banner" style="margin-bottom:12px">${ic('ban')}<div>Зал заполнен: ${s.capacity} из ${s.capacity}.</div></div>` : ''}
      ${!canMark ? `<p class="muted small" style="margin-bottom:12px">Явка отмечается в день занятия.</p>` : ''}
      ${r.people.length ? `<div class="list">${r.people.map(p => `<div class="li"><div class="grow"><b style="font-weight:500">${esc(p.fio || '№ ' + p.tab)}</b> <span class="muted small">№ ${esc(p.tab)}</span><div class="muted small">${esc(p.dept || '')} · ${p.shift ? p.shift.toLowerCase() + ' смена' : ''}</div></div>
        <div class="att" role="group" aria-label="Явка"><button class="yes" data-att="1" data-bid="${p.booking_id}" aria-pressed="${p.attended === 1}" ${canMark ? '' : 'disabled'}>${ic('check', 'sm')}Пришёл</button><button class="no" data-att="0" data-bid="${p.booking_id}" aria-pressed="${p.attended === 0}" ${canMark ? '' : 'disabled'}>Не пришёл</button></div></div>`).join('')}</div>`
        : state('empty', 'Никто не записан')}`;
    $('#walk').onsubmit = async ev => {
      ev.preventDefault();
      const tab = $('#wtab').value.trim(); if (!tab) return;
      try { await api('sport/walkin', { method: 'POST', body: { session_id: st.sid, tab } }); toast('success', 'Добавлен', `№ ${tab}`); loadRoster(); }
      catch (err) { toast('error', 'Не добавлен', err.message); }
    };
  };
  loadRoster();
  el.onclick = async ev => {
    const d = ev.target.closest('[data-day]'); if (d) { st.day = d.dataset.day; st.sid = null; return pInstructor(el, q, v); }
    const s = ev.target.closest('[data-sid]'); if (s) { st.sid = +s.dataset.sid; $$('[data-sid]').forEach(x => x.classList.toggle('mine', x === s)); if (window.innerWidth < 1000) $('#roster')?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }); return loadRoster(); }
    const a = ev.target.closest('[data-att]');
    if (a) {
      const val = a.getAttribute('aria-pressed') === 'true' ? null : +a.dataset.att;
      try { await api('sport/attendance', { method: 'POST', body: { booking_id: +a.dataset.bid, attended: val } }); loadRoster(); }
      catch (err) { toast('error', 'Не отмечено', err.message); }
    }
  };
}

// ───────────────────────── Спорт: статистика ─────────────────────────
async function pStats(el, q, v) {
  el.innerHTML = skelPage();
  const d = await api('sport/stats');
  if (!alive(v)) return;
  const cap = d.facilities.reduce((s, f) => s + f.cap, 0), booked = d.facilities.reduce((s, f) => s + f.booked, 0);
  const marked = d.facilities.reduce((s, f) => s + f.marked, 0), came = d.facilities.reduce((s, f) => s + f.came, 0);
  const maxDay = Math.max(1, ...d.by_day.map(x => x.cap));
  el.innerHTML = `<p class="muted small" style="margin-bottom:12px">${fmtD(S.meta.today)} – ${fmtD(addDays(S.meta.today, 6))}</p>
    <div class="kpi-row" style="margin-bottom:16px">${kpiBox(pct(booked, cap) + '%', 'загрузка')}${kpiBox(booked, `записей из ${cap}`)}${kpiBox(marked ? pct(came, marked) + '%' : '0', 'явка')}</div>
    <div class="grid g2">
      <section class="card"><div class="card-h"><h2>По залам</h2></div>
        <div class="table-wrap" style="border:0"><table class="table tstack"><thead><tr><th>Объект</th><th>Занятий</th><th>Загрузка</th><th class="num">Явка</th></tr></thead><tbody>
        ${d.facilities.map(f => `<tr><td class="who st-main"><b>${esc(f.name)}</b><span>${esc(campShort(f.camp))} · ${esc(short(f.instructor))} · ${f.capacity} мест</span></td><td class="num" data-label="Занятий">${f.sessions}</td>
          <td style="min-width:180px" data-label="Загрузка"><div class="row"><div class="meter grow"><i class="n" style="width:${pct(f.booked, f.cap)}%"></i></div><span class="num small">${pct(f.booked, f.cap)}%</span></div><div class="tiny muted">${f.booked} из ${f.cap}</div></td>
          <td class="num small nowrap" data-label="Явка">${f.marked ? `${f.came} из ${f.marked}` : '<span class="muted">0</span>'}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="card"><div class="card-h"><h2>По дням</h2><span class="spacer"></span><span class="legend-bar"><span><i style="width:10px;height:10px;background:var(--corp-norma);border-radius:3px;display:inline-block"></i>записано</span><span><i style="width:10px;height:10px;background:var(--corp-gray-200);border-radius:3px;display:inline-block"></i>вместимость</span></span></div>
        <div class="cols" style="height:180px">${d.by_day.map(x => `<div class="c" title="${fmtD(x.date)}: ${x.booked} из ${x.cap}"><i style="height:${(x.cap - x.booked) / maxDay * 100}%;background:var(--corp-gray-200);border-radius:3px 3px 0 0"></i><i style="height:${x.booked / maxDay * 100}%;background:var(--corp-norma);border-radius:0"></i></div>`).join('')}</div>
        <div class="cols-x">${d.by_day.map(x => `<span>${wd(x.date)} ${fmtDs(x.date).slice(0, 2)}</span>`).join('')}</div>
      </section>
    </div>`;
}

// ───────────────────────── Журнал ─────────────────────────
// Главное: список событий. Целостность и резервные копии одной строкой сверху.
// Технические подробности в формате JSON показываем как «ключ: значение»
const jdetails = d => { if (!/^\s*\{/.test(d || '')) return d || ''; try { return Object.entries(JSON.parse(d)).map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`).join(', '); } catch { return d; } };
async function pJournal(el, q, v) {
  el.innerHTML = `<div class="stack" style="gap:16px">${skel(72, '100%', 24)}${skel(44, '100%', 12)}${skel(420, '100%', 24)}</div>`;
  const load = () => Promise.all([api('journal?limit=200'), api('backups'), api('journal/verify')]);
  let [rows, bks, chk] = await load();
  if (!alive(v)) return;
  const st = S.cache.journal || (S.cache.journal = { q: '', act: '' });
  const when = ts => `${fmtDs(ts.slice(0, 10))} ${ts.slice(11, 16)}`;
  const bkTime = b => { const m = /(\d{8})-(\d{2})(\d{2})/.exec(b?.name || ''); return m ? `${m[1].slice(6, 8)}.${m[1].slice(4, 6)} ${m[2]}:${m[3]}` : ''; };
  const drawStatus = () => {
    $('#j-status', el).innerHTML = `
      <div class="jstat ${chk.ok ? 'ok' : 'bad'}"><span class="jstat-ic">${ic(chk.ok ? 'shield' : 'alert')}</span>
        <div class="grow"><b>${chk.ok ? 'Журнал не изменялся' : 'Целостность журнала нарушена'}</b>
          <span>${chk.ok ? `Цепочка хэшей проверена: ${plural(chk.checked, ['запись', 'записи', 'записей'])}` : esc(chk.message)}</span></div>
        <button class="btn outline sm" data-verify>${ic('refresh', 'sm')}Проверить</button></div>
      <div class="jstat"><span class="jstat-ic">${ic('box')}</span>
        <div class="grow"><b>${bks.length ? `Резервных копий: ${bks.length}` : 'Резервных копий нет'}</b>
          <span>${bks.length ? `Последняя ${bkTime(bks[0])} · ` : ''}создаются сами при старте и каждые 10 минут</span></div>
        <button class="btn outline sm" data-backup>${ic('plus', 'sm')}Создать копию</button></div>`;
  };
  const drawList = () => {
    const ql = st.q.trim().toLowerCase();
    const list = rows.filter(r => (!st.act || r.action === st.act) && (!ql || `${r.actor} ${r.action} ${r.details}`.toLowerCase().includes(ql)));
    $('#j-list', el).innerHTML = list.length ? `<div class="table-wrap"><table class="table tstack jtable"><thead><tr><th>Время</th><th>Кто</th><th>Действие</th><th>Подробности</th><th class="st-hide">Хэш</th></tr></thead><tbody>
      ${list.map(r => `<tr class="${r.action === 'Отказ в доступе' ? 'row-danger' : ''}"><td class="num small nowrap muted" data-label="Время">${when(r.ts)}</td>
        <td class="st-main"><b class="jactor">${esc(r.actor)}</b></td>
        <td data-label="Действие">${r.action === 'Отказ в доступе' ? `<span class="badge danger">${esc(r.action)}</span>` : `<span class="jact">${esc(r.action)}</span>`}</td>
        <td class="small st-wide">${esc(jdetails(r.details))}</td><td class="hash st-hide" title="${esc(r.hash || '')}">${esc((r.hash || '').slice(0, 10) || 'нет')}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted tiny" style="margin-top:10px">Показаны последние ${rows.length} записей${list.length !== rows.length ? `, по фильтру ${list.length}` : ''}. Восстановление из копии выполняет администратор сервера.</p>`
      : `<div class="card">${state('search', 'Нет событий по фильтру', '', '<button class="btn outline" data-jreset>Сбросить фильтр</button>')}</div>`;
  };
  const actions = [...new Set(rows.map(r => r.action))].sort();
  el.innerHTML = `<div class="jstats" id="j-status"></div>
    <div class="toolbar" style="margin-top:20px"><div class="search grow" style="max-width:360px">${ic('search')}<input class="input" data-search placeholder="Кто, действие или подробности" value="${esc(st.q)}" aria-label="Поиск по журналу"><kbd>/</kbd></div>
      <select class="select" data-act aria-label="Действие" style="width:auto;min-width:200px"><option value="">Все действия</option>${actions.map(a => `<option ${st.act === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></div>
    <div id="j-list"></div>`;
  drawStatus(); drawList();
  el.oninput = e => { if (e.target.matches('[data-search]')) { st.q = e.target.value; drawList(); } };
  el.onchange = e => { if (e.target.matches('[data-act]')) { st.act = e.target.value; drawList(); } };
  el.onclick = async ev => {
    if (ev.target.closest('[data-jreset]')) { st.q = ''; st.act = ''; $('[data-search]', el).value = ''; $('[data-act]', el).value = ''; return drawList(); }
    const vb = ev.target.closest('[data-verify]'), bb = ev.target.closest('[data-backup]');
    if (!vb && !bb) return;
    const btn = vb || bb; btn.classList.add('loading');
    try {
      if (bb) { const r = await api('backups', { method: 'POST', body: {} }); toast('success', 'Копия создана', `${r.name}, ${Math.round(r.bytes / 1024)} КБ`); }
      else { const r = await api('journal/verify'); toast(r.ok ? 'success' : 'error', r.ok ? 'Журнал не изменялся' : 'Журнал нарушен', r.message); }
      if (!alive(v)) return;
      [rows, bks, chk] = await load();
      if (alive(v)) { drawStatus(); drawList(); }
    } catch (e) { toast('error', 'Не получилось', e.message || ''); btn.classList.remove('loading'); }
  };
}

// ───────────────────────── Дизайн-система ─────────────────────────
function pSystem() {
  const logged = S.user && S.token;
  const sw = (name, varName, role, hex, fg = '#121212') => `<div class="ds-sw"><div style="background:var(${varName});color:${fg};display:flex;align-items:flex-end;padding:8px 10px;font-size:11px">${hex}</div><p><b>${name}</b>${role}</p></div>`;
  const row = (spec, sample) => `<div class="row wrap" style="align-items:baseline;gap:24px"><span class="ds-spec" style="width:160px">${spec}</span>${sample}</div>`;
  const html = `<div style="max-width:1200px;margin:0 auto;padding:32px clamp(16px,4vw,48px) 80px">
    <div class="row wrap" style="margin-bottom:40px;gap:16px"><img src="brand/logo-color-black.svg" alt="Альянс Алтын" style="width:140px"><span class="spacer"></span>
      <a class="btn outline" href="#/">${ic('back')}${logged ? 'В систему' : 'Ко входу'}</a></div>
    <h1 style="font-size:40px;font-weight:400;letter-spacing:-.02em">Дизайн-система</h1>
    <p class="muted" style="margin-top:8px">Токены и компоненты интерфейса на основе фирменного стиля.</p>

    <h2 style="margin:48px 0 16px">Цвет</h2>
    <div class="grid g6">
      ${sw('Жёлтый', '--corp-yellow', 'Основное действие', '#FCB018')}${sw('Оранжевый', '--corp-orange', 'Акцент, ремонт', '#FF760D')}
      ${sw('Чёрный', '--corp-ink', 'Текст, занято', '#121212', '#fff')}${sw('Норма', '--corp-norma', 'Свободно, готово', '#00948D', '#fff')}
      ${sw('Авария', '--corp-avariya', 'Нарушение, отказ', '#E22D00', '#fff')}${sw('Тёмно-серый', '--corp-dark-gray', 'Ночная смена', '#333333', '#fff')}
      ${sw('Серый', '--corp-gray', 'Вторичный текст', '#646464', '#fff')}${sw('Светло-серый', '--corp-light-gray', 'Неактивное', '#A7A7A7')}
      ${sw('Фон', '--corp-gray-100', 'Холст', '#F4F4F4')}${sw('Линии', '--corp-gray-200', 'Рамки', '#EAEAEA')}${sw('Жёлтый мягкий', '--corp-yellow-soft', 'Дневная смена', '#FFECC5')}${sw('Белый', '--corp-white', 'Карточки', '#FFFFFF')}
    </div>

    <h2 style="margin:48px 0 16px">Статусы</h2>
    <div class="grid g3">
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Кровать</div><div class="stack small">
        <div class="row"><i class="bed occ"></i>Занята</div><div class="row"><i class="bed"></i>Свободна</div><div class="row"><i class="bed reserved"></i>Закреплена за сменщиком</div>
        <div class="row"><i class="bed guest"></i>Гость</div><div class="row"><i class="bed repair"></i>Ремонт</div><div class="row"><i class="bed bad"></i>Живут в ремонте</div></div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Комната</div><div class="ds-row">${shiftChip('Дневная')}${shiftChip('Ночная')}${shiftChip(null)}<span class="women">Ж</span>
        <span class="badge success dot">Работает</span><span class="badge warning">${ic('wrench')}На ремонте</span></div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Расселение</div><div class="ds-row">${['assigned', 'auto', 'reassigned', 'unplaced', 'error', 'departure'].map(k => pBadge(['assigned', 'auto', 'reassigned'].includes(k) ? { status: 'placed', kind: k } : { status: k })).join('')}</div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Заявка</div><div class="ds-row">${Object.keys(REQ_ST).map(reqBadge).join('')}</div><div class="ds-row" style="margin-top:12px">${prioChip('critical')}${prioChip('high')}${prioChip('normal')}</div></div>
      <div class="card span2"><div class="caps muted" style="margin-bottom:12px">Занятие</div><div class="slots">
        ${slot({ id: 0, start: '17:00', end: '19:00', facility: 'Фитнес-зал', type: 'Свободное посещение', instructor: 'Осмонов Медер', booked: 9, capacity: 20, free: 11, on_site: true }, {})}
        ${slot({ id: 0, start: '20:30', end: '22:30', facility: 'Фитнес-зал', type: 'Свободное посещение', instructor: 'Осмонов Медер', booked: 18, capacity: 20, free: 2, on_site: true, shift_conflict: true }, {})}
        ${slot({ id: 0, start: '06:00', end: '07:30', facility: 'Фитнес-зал', type: 'Свободное посещение', instructor: 'Осмонов Медер', booked: 20, capacity: 20, free: 0, on_site: true }, {})}
        ${slot({ id: 0, start: '17:00', end: '19:00', facility: 'Волейбол', type: 'Секция', instructor: 'Касымов Улан', booked: 7, capacity: 14, free: 7, on_site: true, mine: true }, {})}</div></div>
    </div>

    <h2 style="margin:48px 0 16px">Типографика · Onest</h2>
    <div class="card stack" style="gap:18px">
      ${row('Показатель 64', '<span class="num" style="font-size:72px;line-height:1;letter-spacing:-.04em;font-weight:500">82<span style="font-size:32px">%</span></span>')}
      ${row('Заголовок 40', '<span style="font-size:40px;letter-spacing:-.02em">Оперативная обстановка</span>')}
      ${row('H1 28 / 500', '<h1>Расселение</h1>')}
      ${row('H2 22 / 500', '<h2>Загрузка корпусов</h2>')}
      ${row('Текст 15', '<span>Кровать П2-310-1 свободна с 12.12 по 27.12</span>')}
      ${row('Таблица 14', '<span class="small">П2-310-1 · ночная смена</span>')}
      ${row('Подпись 12 / caps', '<span class="caps" style="color:var(--accent)">Списки отдела кадров</span>')}
    </div>

    <h2 style="margin:48px 0 16px">Сетка</h2>
    <div class="grid g4">
      <div class="card"><div class="caps muted">Отступы</div><div class="row wrap" style="margin-top:12px;align-items:flex-end">${[4, 8, 12, 16, 24, 32, 48].map(n => `<div style="text-align:center"><div style="width:${n}px;height:${n}px;background:var(--primary);border-radius:2px"></div><div class="tiny muted">${n}</div></div>`).join('')}</div></div>
      <div class="card"><div class="caps muted">Скругления</div><div class="row wrap" style="margin-top:12px">${[4, 8, 12, 16, 24].map(n => `<div style="text-align:center"><div style="width:40px;height:40px;border:1.5px solid var(--corp-ink);border-radius:${n}px"></div><div class="tiny muted">${n}</div></div>`).join('')}</div></div>
      <div class="card"><div class="caps muted">Каркас</div><dl class="dl" style="grid-template-columns:100px 1fr;margin-top:12px;font-size:13px"><dt>Меню</dt><dd>248 / 76</dd><dt>Шапка</dt><dd>64</dd><dt>Контент</dt><dd>до 1480</dd><dt>Поля</dt><dd>32 / 16</dd></dl></div>
      <div class="card"><div class="caps muted">Ширина экрана</div><dl class="dl" style="grid-template-columns:100px 1fr;margin-top:12px;font-size:13px"><dt>1200+</dt><dd>рабочее место</dd><dt>1024</dt><dd>ноутбук</dd><dt>760</dt><dd>планшет</dd><dt>до 760</dt><dd>телефон</dd></dl></div>
    </div>

    <h2 style="margin:48px 0 16px">Компоненты</h2>
    <div class="grid g2">
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Кнопки</div><div class="ds-row"><button class="btn primary">Применить</button><button class="btn dark">Назначить</button><button class="btn outline">Отмена</button><button class="btn ghost">Подробнее</button><button class="btn danger">Отклонить</button></div>
        <div class="ds-row" style="margin-top:12px"><button class="btn primary lg">Крупная</button><button class="btn primary sm">Малая</button><button class="btn primary loading">Загрузка</button><button class="btn primary" disabled>Недоступна</button><button class="btn outline icon" aria-label="Обновить">${ic('refresh')}</button></div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Поля</div><div class="grid g2"><div class="field"><label>Табельный номер</label><input class="input" placeholder="1002"></div>
        <div class="field"><label>С ошибкой</label><input class="input" aria-invalid="true" value="99999"><span class="err">${ic('alert', 'sm')}Не найден</span></div>
        <div class="field"><label>Список</label><select class="select"><option>Пионерский лагерь</option></select></div><div class="field"><label>Отключено</label><input class="input" disabled value="Недоступно"></div></div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Навигация</div><div class="seg"><button aria-pressed="true">Все</button><button>Пионерский</button><button>Рудничный</button></div>
        <div class="tabs" style="margin-top:12px"><button aria-selected="true">Заезд<span class="cnt">137</span></button><button>Не размещены<span class="cnt danger">2</span></button><button>Выезд<span class="cnt">135</span></button></div>
        <div class="chips" style="margin-top:12px"><button class="chip" aria-pressed="true">Все<span class="cnt">250</span></button><button class="chip">Есть места<span class="cnt">62</span></button></div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Уведомления</div><div class="stack">
        <div class="banner danger">${ic('alert')}<div><b>Файл не принят.</b> Сохраните его как .xlsx.</div></div><div class="banner warning">${ic('info')}<div>Список раньше уже применённого.</div></div>
        <div class="toast success" style="animation:none">${ic('checkc')}<div><b>Вы записаны</b><span>Фитнес-зал, пт 11.12, 17:00</span></div></div></div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Комната на схеме</div><div class="tiles" style="--cols:4">
        ${[{ id: 'П2-201', shift: 'Дневная', status: 'work', occupied: 2, beds: 3, free: 1, requests: { open: 0 }, bed_list: [{ occupant: { kind: 'emp' }, assigned: [1] }, { occupant: { kind: 'emp' }, assigned: [1] }, { occupant: null, assigned: [1] }] },
      { id: 'П2-310', shift: 'Ночная', status: 'work', occupied: 0, beds: 2, free: 2, requests: { open: 1, critical: 1 }, bed_list: [{ occupant: null, assigned: [] }, { occupant: null, assigned: [] }] },
      { id: 'П2-308', status: 'repair', occupied: 0, beds: 2, free: 2, requests: { open: 0 }, bed_list: [{ occupant: null, assigned: [] }, { occupant: null, assigned: [] }] },
      { id: 'П4-101', status: 'work', occupied: 1, beds: 2, free: 1, requests: { open: 0 }, bed_list: [{ occupant: { kind: 'guest' }, assigned: [] }, { occupant: null, assigned: [] }] }].map(r => tile(r, null)).join('')}</div></div>
      <div class="card"><div class="caps muted" style="margin-bottom:12px">Заявка</div>${reqCard({ id: 14, status: 'in_progress', priority: 'critical', title: 'Нет горячей воды', room: 'П2-214', category: 'Сантехника', assignee_name: 'Абдыкадыров Айдар', due: '2026-12-10T18:00', created: '2026-12-10T14:00' })}</div>
    </div>

    <h2 style="margin:48px 0 16px">Состояния</h2>
    <div class="grid g3">
      <div class="card">${state('empty', 'Заявок нет', '', '<button class="btn primary sm">Создать</button>')}</div>
      <div class="card"><div class="stack">${skel(20, '60%')}${skel(14)}${skel(14, '80%')}${skel(120, '100%', 16)}</div></div>
      <div class="card">${state('error', 'Не удалось загрузить', '', '<button class="btn outline sm">Повторить</button>')}</div>
      <div class="card">${state('offline', 'Сервер недоступен')}</div>
      <div class="card">${state('denied', 'Нет доступа')}</div>
      <div class="card">${state('success', 'План применён')}</div>
    </div>

    <h2 style="margin:48px 0 16px">Движение</h2>
    <div class="card"><dl class="dl" style="grid-template-columns:200px 1fr"><dt>Цвет, наведение</dt><dd>150 мс</dd><dt>Панели, окна</dt><dd>220 мс</dd><dt>Полосы, цифры</dt><dd>500–1100 мс</dd><dt>Смена экрана</dt><dd>появление 240 мс, без декоративного движения</dd><dt>Нажатие</dt><dd>сжатие кнопки 1 px, плитки 3%</dd><dt>Уменьшение движения</dt><dd>анимации отключаются</dd></dl></div>
  </div>`;
  $('#root').innerHTML = html;
  document.title = 'Дизайн-система · Альянс Алтын';
  $('#root').onclick = null;
}

// ───────────────────────── старт ─────────────────────────
// ───────────────────────── Ремонты и неполадки ─────────────────────────
// Состояние объекта отделено от заявки: заявка про работу мастера, состояние про то, можно ли пользоваться.
const AV = {
  ok: ['Доступно', 'checkc'], attention: ['Требует внимания', 'info'], repair: ['Идёт ремонт', 'wrench'],
  closed: ['Недоступно', 'ban'], finished: ['Ремонт завершён', 'clock'],
};
const AV_HINT = {
  attention: 'Пользоваться можно, неисправность устраняют', repair: 'Идут работы, заселение и запись закрыты',
  closed: 'Пользоваться запрещено', finished: 'Откроется после подтверждения коменданта', ok: 'Можно пользоваться',
};
const avBadge = (code, lg) => { const [l, i] = AV[code] || AV.ok; return `<span class="av ${code}${lg ? ' lg' : ''}">${ic(i, 'sm')}${l}</span>`; };
const etaText = (eta, pre = 'до ') => eta ? `${pre}${fmtDL(eta)}` : 'Срок завершения не определён';
const blocking = code => ['repair', 'closed', 'finished'].includes(code);
const ISS_EV = { created: 'created', start: 'start', finish: 'done', resolved: 'confirm', cancel: 'reject', resume: 'reopen', comment: 'comment' };

function issueCard(i) {
  const overdue = i.overdue ? `<span class="t-bad">${ic('clock', 'sm')} срок прошёл ${fmtDL(i.eta)}</span>` : '';
  return `<button class="iss-card ${i.avail || 'gone'}${i.critical && i.avail ? ' crit' : ''}" data-issue="${i.id}">
    <div class="row wrap">${i.avail ? avBadge(i.avail) : `<span class="badge outline">${i.state === 'cancelled' ? 'Отменён' : 'Устранено'}</span>`}${i.critical && i.avail ? '<span class="crit-tag">Критично</span>' : ''}<span class="spacer"></span><span class="muted small">${esc(campShort(i.camp))}</span></div>
    <div class="iss-obj">${ic(i.obj_kind === 'room' ? 'door' : 'dumbbell', 'sm')}<span>${esc(i.obj_name || i.obj_id)}</span></div>
    <h3>${esc(i.title)}</h3>
    <div class="meta">${i.avail && i.avail !== 'attention' && i.state !== 'finished' ? `<span class="${i.eta ? '' : 'muted'}">${ic('cal', 'sm')} ${etaText(i.eta)}</span>` : ''}${overdue}
      ${i.owner_name ? `<span>${ic('user', 'sm')} ${esc(short(i.owner_name))}</span>` : ''}${i.request_id ? `<span>Заявка #${i.request_id}</span>` : ''}<span class="muted">обновлено ${fmtDT(i.updated)}</span></div>
  </button>`;
}

async function pRepairs(el, q, v) {
  const role = S.user.role, staff = ['commandant', 'manager', 'master'].includes(role), canWrite = ['commandant', 'master'].includes(role);
  const st = S.cache.rep || (S.cache.rep = { f: 'active', camp: '' });
  if (q.f) st.f = q.f;
  if (q.camp !== undefined && [CAMP_P, CAMP_L, ''].includes(q.camp)) st.camp = q.camp;
  el.innerHTML = skelPage();
  const [active, closed] = await Promise.all([api('issues'), st.f === 'closed' ? api('issues?scope=closed') : Promise.resolve(null)]);
  if (!alive(v)) return;
  const F = {
    active: ['Все активные', i => true], blocked: ['Недоступно', i => blocking(i.avail)], attention: ['Требует внимания', i => i.avail === 'attention'],
    finished: ['Ждут подтверждения', i => i.state === 'finished'], critical: ['Критичные', i => i.critical], overdue: ['Срок прошёл', i => i.overdue],
  };
  const draw = () => {
    const base = active.filter(i => !st.camp || i.camp === st.camp);
    const list = st.f === 'closed' ? (closed || []).filter(i => !st.camp || i.camp === st.camp) : base.filter(F[st.f][1]);
    const camp = !staff ? (active[0]?.camp || S.user.camp) : null;
    el.innerHTML = `
      ${!staff ? `<p class="muted small" style="margin:-4px 0 16px">${camp ? esc(campName(camp)) + '. ' : ''}Помещения и объекты, где сейчас идут работы или есть ограничения.</p>` : ''}
      <div class="toolbar"><div class="chips">${Object.entries(F).map(([k, [l, fn]]) => { const n = base.filter(fn).length; if (!n && !['active', st.f].includes(k)) return ''; return `<button class="chip" data-f="${k}" aria-pressed="${st.f === k}">${l}<span class="cnt">${n}</span></button>`; }).join('')}
        ${staff ? `<button class="chip" data-f="closed" aria-pressed="${st.f === 'closed'}">Завершённые</button>` : ''}</div>
        <span class="spacer"></span>${canWrite ? `<button class="btn primary" data-new>${ic('plus')}Отметить неисправность</button>` : ''}</div>
      ${staff ? `<div class="toolbar"><div class="seg">${[['', 'Оба лагеря'], [CAMP_P, campShort(CAMP_P)], [CAMP_L, campShort(CAMP_L)]].map(([c, l]) => `<button data-camp="${c}" aria-pressed="${st.camp === c}">${l}</button>`).join('')}</div></div>` : ''}
      ${list.length ? `<div class="grid g2 iss-grid">${list.map(issueCard).join('')}</div>`
        : `<div class="card">${st.f === 'active' ? state('success', 'Ремонтов нет', 'Все помещения и объекты доступны.') : state('search', 'Нет записей по фильтру')}</div>`}`;
  };
  draw();
  el.onclick = async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.f) { const need = t.dataset.f === 'closed' && !closed; st.f = t.dataset.f; return need ? pRepairs(el, {}, v) : draw(); }
    if (t.dataset.camp !== undefined) { st.camp = t.dataset.camp; return draw(); }
    if (t.dataset.issue) return openIssue(+t.dataset.issue, () => pRepairs(el, {}, v));
    if (t.hasAttribute('data-new')) return issueForm({ reload: () => pRepairs(el, {}, v) });
  };
}

function techBlock(issues, { title = 'Техническое состояние' } = {}) {
  const act = issues.filter(i => i.avail);
  return `<section class="tech"><div class="caps muted" style="margin-bottom:8px">${title}</div>
    ${!act.length ? `<div class="tech-ok">${ic('checkc', 'sm')}<span><b>Доступно.</b> Неисправностей не отмечено</span></div>`
      : act.map(i => `<button class="tech-i ${i.avail}" data-issue="${i.id}">
        <div class="row wrap">${avBadge(i.avail, true)}${i.critical ? '<span class="crit-tag">Критично</span>' : ''}<span class="spacer"></span><span class="tech-more">Подробнее${ic('chevron', 'sm')}</span></div>
        <b class="tech-t">${esc(i.title)}</b><span class="tech-h">${AV_HINT[i.avail]}</span>
        <dl class="dl tech-dl"><dt>Начало ремонта</dt><dd>${i.started ? fmtD(i.started) : '<span class="muted">Не указано</span>'}</dd>
          <dt>Завершение</dt><dd>${i.state === 'finished' ? 'Работы завершены' : i.eta ? `${fmtD(i.eta)}${i.overdue ? ' <span class="t-bad">срок прошёл</span>' : ''}` : '<span class="muted">Срок завершения не определён</span>'}</dd>
          <dt>Ответственный</dt><dd>${i.owner_name ? esc(i.owner_name) : '<span class="muted">Не назначен</span>'}</dd>
          <dt>Обновлено</dt><dd class="num">${fmtDT(i.updated)}</dd></dl></button>`).join('')}</section>`;
}

async function openIssue(id, reload) {
  openDrawer(`${drawerHead('Ремонт')}<div class="drawer-b">${skel(80)}${skel(200)}</div>`);
  let i;
  try { i = await api('issues/' + id); } catch (e) { return setDrawer(`${drawerHead('Ремонт')}<div class="drawer-b">${errorState(e)}</div>`); }
  const role = S.user.role, me = S.user.tab;
  const mine = role === 'master' && (!i.owner_tab || i.owner_tab === me);
  const A = new Set();
  if (role === 'master' && i.state === 'open') A.add('start');
  if ((mine || role === 'commandant') && ['open', 'works', 'finished'].includes(i.state)) A.add('update');
  if (mine && ['open', 'works'].includes(i.state)) A.add('finish');
  if (role === 'commandant' && i.state === 'finished') { A.add('confirm'); A.add('resume'); }
  if ((mine || role === 'commandant') && ['open', 'works', 'finished'].includes(i.state)) A.add('cancel');
  const canComment = ['master', 'commandant'].includes(role);
  const banner = i.avail === 'finished' ? `<div class="banner warning">${ic('clock')}<div><b>Работы завершены.</b> Объект откроется после того, как комендант подтвердит доступность.</div></div>`
    : i.avail === 'closed' ? `<div class="banner danger">${ic('ban')}<div><b>Пользоваться запрещено.</b> Объект временно недоступен.</div></div>`
      : i.avail === 'repair' ? `<div class="banner repair">${ic('wrench')}<div><b>Идёт ремонт.</b> Заселение${i.obj_kind === 'facility' ? ' и запись на занятия закрыты' : ' закрыто'}.</div></div>` : '';
  setDrawer(`${drawerHead(esc(i.title), `${esc(i.obj_name || i.obj_id)} · ${esc(campName(i.camp))}`, i.avail ? avBadge(i.avail) : `<span class="badge outline">${esc(S.meta.issue_state[i.state])}</span>`)}
    <div class="drawer-b">
      ${banner}
      <dl class="dl"><dt>Состояние работ</dt><dd>${esc(S.meta.issue_state[i.state])}${i.critical ? ' <span class="crit-tag">Критично</span>' : ''}</dd>
        <dt>Пользование</dt><dd>${esc(S.meta.issue_impact[i.impact])}</dd>
        ${i.descr ? `<dt>Описание</dt><dd>${esc(i.descr)}</dd>` : ''}
        <dt>Начало ремонта</dt><dd>${i.started ? fmtD(i.started) : '<span class="muted">Не указано</span>'}</dd>
        <dt>Планируемое завершение</dt><dd>${i.eta ? fmtD(i.eta) + (i.overdue ? ' <span class="t-bad">срок прошёл</span>' : '') : '<span class="muted">Срок завершения не определён</span>'}</dd>
        <dt>Ответственный</dt><dd>${i.owner_name ? esc(i.owner_name) : '<span class="muted">Не назначен</span>'}</dd>
        <dt>Отметил</dt><dd>${esc(i.author)} <span class="muted small">${fmtDT(i.created)}</span></dd>
        ${i.request ? `<dt>Заявка</dt><dd><button class="linkbtn" data-req="${i.request.id}">#${i.request.id} ${esc(i.request.title)}</button> ${reqBadge(i.request.status)}</dd>` : ''}</dl>
      ${A.has('update') ? `<details class="iss-edit"><summary>Изменить срок или ограничения</summary>
        <div class="field"><label for="ie-eta">Планируемое завершение</label><input type="date" class="input" id="ie-eta" value="${i.eta || ''}" min="${S.meta.today}"><span class="muted small">Пусто, если срок неизвестен</span></div>
        <div class="field"><label for="ie-imp">Можно ли пользоваться</label><select class="select" id="ie-imp">${Object.entries(S.meta.issue_impact).map(([k, l]) => `<option value="${k}" ${k === i.impact ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <label class="check"><input type="checkbox" id="ie-crit" ${i.critical ? 'checked' : ''}>Критичная неисправность</label>
        <div><button class="btn dark sm" data-a="update">Сохранить</button></div></details>` : ''}
      <section><div class="caps muted" style="margin-bottom:12px">История</div><div class="timeline">${i.events.map(e => `<div class="tl ${ISS_EV[e.kind] || ''}"><div>${esc(e.text)}</div><div class="m">${fmtDT(e.ts)} · ${esc(e.actor)}</div></div>`).join('')}</div></section>
      ${canComment ? `<div class="field"><label for="ie-cm">Комментарий</label><textarea class="textarea" id="ie-cm" rows="2"></textarea><div><button class="btn sm outline" data-a="comment">Добавить</button></div></div>` : ''}
    </div>
    ${[...A].filter(a => a !== 'update').length ? `<div class="drawer-f">
      ${A.has('cancel') ? '<button class="btn danger-outline" data-a="cancel">Отменить ремонт</button>' : ''}
      ${A.has('resume') ? '<button class="btn outline" data-a="resume">Вернуть в работу</button>' : ''}
      ${A.has('start') ? `<button class="btn primary" data-a="start">${ic('wrench')}Начать ремонт</button>` : ''}
      ${A.has('finish') ? `<button class="btn primary" data-a="finish">${ic('check')}${i.impact === 'attention' ? 'Неисправность устранена' : 'Завершить ремонт'}</button>` : ''}
      ${A.has('confirm') ? `<button class="btn primary" data-a="confirm">${ic('checkc')}Подтвердить доступность</button>` : ''}</div>` : ''}`);
  drawerEl.onclick = async e => {
    if (e.target.closest('[data-close]')) return closeDrawer();
    const rq = e.target.closest('[data-req]');
    if (rq) return openRequest(+rq.dataset.req, reload);
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    const body = { action: a };
    if (a === 'comment') { body.comment = $('#ie-cm').value.trim(); if (!body.comment) return $('#ie-cm').focus(); }
    if (a === 'update') Object.assign(body, { eta: $('#ie-eta').value, impact: $('#ie-imp').value, critical: $('#ie-crit').checked });
    if (['finish', 'cancel'].includes(a)) {
      const c = await dialog({
        title: a === 'finish' ? 'Завершить ремонт' : 'Отменить ремонт', danger: a === 'cancel',
        body: a === 'finish' ? (i.impact === 'attention' ? 'Что сделано?' : 'Что сделано? Объект откроется после подтверждения коменданта.') : 'Почему ремонт отменяется?',
        ok: a === 'finish' ? 'Завершить' : 'Отменить ремонт', cancel: 'Назад', input: { label: 'Комментарий', required: true },
      });
      if (c === null) return;
      body.comment = c;
    }
    if (a === 'confirm') {
      const ok = await dialog({ title: 'Подтвердить доступность?', body: `${esc(i.obj_name)} снова станет доступен${i.obj_kind === 'room' ? ' для заселения' : ' для записи'}${i.obj_kind === 'room' ? ', если в комнате нет других незавершённых работ' : ''}.`, ok: 'Подтвердить' });
      if (!ok) return;
    }
    b.classList.add('loading');
    try {
      await api(`issues/${id}/action`, { method: 'POST', body });
    } catch (err) {
      b.classList.remove('loading');
      if (err.code === 'ROOM_OCCUPIED' && a === 'update') {
        const ok = await dialog({ title: 'В комнате есть проживающие', danger: true, ok: 'Всё равно закрыть', body: `Их нужно будет переселить:<br><br>${err.details.residents.map(x => `• ${esc(x.fio)} (№ ${esc(x.pid)})`).join('<br>')}` });
        if (!ok) return;
        try { await api(`issues/${id}/action`, { method: 'POST', body: { ...body, confirm: true } }); } catch (e2) { return toast('error', 'Не сохранено', e2.message); }
      } else { toast('error', 'Не выполнено', err.message, 6000); if (err.code === 'BAD_STATE') openIssue(id, reload); return; }
    }
    toast('success', { start: 'Ремонт начат', update: 'Изменения сохранены', finish: i.impact === 'attention' ? 'Неисправность устранена' : 'Ремонт завершён', confirm: 'Объект снова доступен', resume: 'Работы возобновлены', cancel: 'Ремонт отменён', comment: 'Комментарий добавлен' }[a],
      a === 'finish' && i.impact !== 'attention' ? 'Ждёт подтверждения коменданта' : '');
    pollNotices();
    reload && reload();
    openIssue(id, reload);
  };
}

async function issueForm({ kind = 'room', obj = '', request_id = null, impact = 'repair', title = '', reload } = {}) {
  const role = S.user.role;
  let rooms = [], fac = [];
  try { [rooms, fac] = await Promise.all([api('rooms').then(d => d.rooms.map(r => r.id)), api('sport/facilities')]); } catch { /* ввод вручную */ }
  const f = { kind, impact };
  const IMP = {
    attention: ['Пользоваться можно', 'Неисправность есть, но объект работает. Например, не греет одна батарея'],
    repair: ['Идёт ремонт', 'Комната закрыта для заселения, спортобъект для записи'],
    closed: ['Пользоваться запрещено', 'Опасно или невозможно: нет воды, света, авария'],
  };
  openDrawer(`${drawerHead('Отметить неисправность', request_id ? `По заявке #${request_id}` : 'Состояние сразу увидят все, кто откроет объект')}
    <form class="drawer-b" id="if">
      ${request_id ? '' : `<div class="seg" role="group" aria-label="Объект"><button type="button" data-kind="room" aria-pressed="${kind === 'room'}">${ic('door', 'sm')}Комната</button><button type="button" data-kind="facility" aria-pressed="${kind === 'facility'}">${ic('dumbbell', 'sm')}Спортобъект</button></div>`}
      <div class="field" data-for="room" ${kind === 'room' ? '' : 'hidden'}><label for="if-room">Комната</label><input class="input" id="if-room" list="if-rooms" value="${esc(kind === 'room' ? obj : '')}" placeholder="П2-308" ${request_id ? 'readonly' : ''}><datalist id="if-rooms">${rooms.map(r => `<option value="${r}">`).join('')}</datalist></div>
      <div class="field" data-for="facility" ${kind === 'facility' ? '' : 'hidden'}><label for="if-fac">Спортобъект</label><select class="select" id="if-fac">${fac.map(x => `<option value="${x.id}" ${String(x.id) === String(obj) ? 'selected' : ''}>${esc(x.name)} · ${esc(campShort(x.camp))}</option>`).join('')}</select></div>
      <div class="field"><label for="if-title">Что неисправно</label><input class="input" id="if-title" maxlength="120" value="${esc(title)}" placeholder="Течь в санузле"></div>
      <div class="field"><label for="if-descr">Подробности</label><textarea class="textarea" id="if-descr" rows="2"></textarea></div>
      <div class="field"><span class="label">Можно ли пользоваться</span><div class="prio-pick">${Object.entries(IMP).map(([k, [l, h]]) => `<label><input type="radio" name="imp" value="${k}" ${k === impact ? 'checked' : ''}><div><b>${l}</b><span>${h}</span></div></label>`).join('')}</div></div>
      <div class="field"><label for="if-eta">Планируемое завершение</label><input type="date" class="input" id="if-eta" min="${S.meta.today}"><span class="muted small">Оставьте пустым, если срок неизвестен. Система так и напишет.</span></div>
      <label class="check"><input type="checkbox" id="if-crit">Критичная неисправность</label>
      ${role === 'master' ? '<label class="check"><input type="checkbox" id="if-start" checked>Я начинаю ремонт сейчас</label>' : ''}
      <div class="err" id="if-err" hidden></div>
    </form>
    <div class="drawer-f"><button class="btn outline" data-close>Отмена</button><button class="btn primary" data-send>Сохранить</button></div>`, {
    onClick: async e => {
      const k = e.target.closest('[data-kind]');
      if (k) { f.kind = k.dataset.kind; $$('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b === k ? 'true' : 'false')); $$('[data-for]').forEach(x => x.hidden = x.dataset.for !== f.kind); return; }
      const s = e.target.closest('[data-send]');
      if (!s) return;
      const body = {
        obj_kind: f.kind, obj_id: f.kind === 'room' ? $('#if-room').value.trim() : $('#if-fac').value, title: $('#if-title').value.trim(),
        descr: $('#if-descr').value, impact: $('input[name=imp]:checked').value, eta: $('#if-eta').value, critical: $('#if-crit').checked,
        start: !!$('#if-start')?.checked, request_id,
      };
      const showErr = m => { const re = $('#if-err'); re.hidden = false; re.innerHTML = `${ic('alert', 'sm')}<span>${esc(m)}</span>`; };
      if (!body.obj_id) return showErr('Укажите объект');
      if (body.title.length < 3) return showErr('Опишите, что неисправно');
      s.classList.add('loading');
      const send = async extra => api('issues', { method: 'POST', body: { ...body, ...extra } });
      let r;
      try { r = await send(); } catch (er) {
        s.classList.remove('loading');
        if (er.code !== 'ROOM_OCCUPIED') return showErr(er.message);
        const ok = await dialog({ title: 'В комнате есть проживающие', danger: true, ok: 'Всё равно закрыть', body: `Комната закроется для заселения. Жильцов нужно будет переселить:<br><br>${er.details.residents.map(x => `• ${esc(x.fio)} (№ ${esc(x.pid)}), ${fmtDs(x.start)}–${fmtDs(x.end)}`).join('<br>')}` });
        if (!ok) return;
        try { r = await send({ confirm: true }); } catch (e2) { return showErr(e2.message); }
      }
      closeDrawer();
      toast('success', 'Неисправность отмечена', `${r.obj_name}: ${AV[r.avail][0].toLowerCase()}`);
      pollNotices();
      reload ? reload() : (location.hash.startsWith('#/repairs') ? route() : go('repairs'));
    },
  });
}

// ── Уведомления: внутри приложения, без внешних сервисов. Опрос сервера раз в 30 секунд ──
const NOTICE_TEXT = { created: 'Отмечена неисправность', start: 'Начат ремонт', impact: 'Изменилась доступность', eta: 'Изменился срок', finish: 'Ремонт завершён', resolved: 'Объект снова доступен', cancel: 'Ремонт отменён', resume: 'Работы возобновлены' };
async function pollNotices(first) {
  if (!S.token || !$('[data-bell]')) return;
  let n;
  try { n = await api('notices', { retries: 0 }); } catch { return; }
  S.notices = n;
  const b = $('[data-bell]');
  b.classList.toggle('has', n.unread > 0);
  $('.bell-n', b).textContent = n.unread > 99 ? '99+' : n.unread || '';
  b.setAttribute('aria-label', n.unread ? `Уведомления: ${n.unread} новых` : 'Уведомления');
  const prev = S.noticeMax ?? n.max_id;
  S.noticeMax = n.max_id;
  if (first || n.max_id <= prev) return;
  const fresh = n.items.filter(x => x.id > prev && x.actor !== S.user.name);
  if (!fresh.length) return;
  const x = fresh[0];
  toast(['finish', 'resolved'].includes(x.kind) ? 'success' : 'warning', `${NOTICE_TEXT[x.kind] || 'Ремонт'}: ${x.obj_name || ''}`, x.text.slice(0, 120));
  const { page } = parseHash();
  if (['rooms', 'overview', 'repairs', 'home', 'sport'].includes(page) && !drawerEl && !$('.modal')) route();
}
function openNotices() {
  const n = S.notices || { items: [], unread: 0 };
  openDrawer(`${drawerHead('Уведомления', 'Ремонты и доступность помещений')}
    <div class="drawer-b">${n.items.length ? `<div class="ntc-list">${n.items.map(x => `<button class="ntc ${x.new ? 'new' : ''} k-${x.kind}" data-issue="${x.issue_id}">
      <span class="ntc-k">${NOTICE_TEXT[x.kind] || 'Ремонт'}</span><b>${esc(x.obj_name || '')}</b><span class="ntc-t">${esc(x.text)}</span><span class="m">${fmtDT(x.ts)} · ${esc(x.actor)}</span></button>`).join('')}</div>`
      : state('empty', 'Уведомлений нет', 'Здесь появятся начало и завершение ремонтов.')}</div>
    <div class="drawer-f"><a class="btn outline" href="#/repairs" data-close>Все ремонты</a></div>`, {
    onClick: e => { const it = e.target.closest('[data-issue]'); if (it) openIssue(+it.dataset.issue, () => { const { page } = parseHash(); if (page === 'repairs') route(); }); },
  });
  if (n.max_id && n.unread) api('notices', { method: 'POST', body: { last_id: n.max_id } }).then(() => pollNotices(true)).catch(() => {});
}

route();
