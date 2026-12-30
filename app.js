'use strict';
const CC = 'AF93 AL355 DZ213 AS1684 AD376 AO244 AI1264 AG1268 AR54 AM374 AW297 AU61 AT43 AZ994 BS1242 BH973 BD880 BB1246 BY375 BE32 BZ501 BJ229 BM1441 BT975 BO591 BA387 BW267 BR55 VG1284 BN673 BG359 BF226 BI257 KH855 CM237 CA1 CV238 KY1345 CF236 TD235 CL56 CN86 CO57 KM269 CG242 CD243 CK682 CR506 CI225 HR385 CU53 CW599 CY357 CZ420 DK45 DJ253 DM1767 DO1809 EC593 EG20 SV503 GQ240 ER291 EE372 SZ268 ET251 FK500 FO298 FJ679 FI358 FR33 GF594 PF689 GA241 GM220 GE995 DE49 GH233 GI350 GR30 GL299 GD1473 GP590 GU1671 GT502 GN224 GW245 GY592 HT509 HN504 HK852 HU36 IS354 IN91 ID62 IR98 IQ964 IE353 IL972 IT39 JM1876 JP81 JO962 KZ7 KE254 KI686 XK383 KW965 KG996 LA856 LV371 LB961 LS266 LR231 LY218 LI423 LT370 LU352 MO853 MG261 MW265 MY60 MV960 ML223 MT356 MH692 MQ596 MR222 MU230 MX52 FM691 MD373 MC377 MN976 ME382 MS1664 MA212 MZ258 MM95 NA264 NR674 NP977 NL31 NC687 NZ64 NI505 NE227 NG234 NU683 KP850 MK389 MP1670 NO47 OM968 PK92 PW680 PS970 PA507 PG675 PY595 PE51 PH63 PL48 PT351 PR1787 QA974 RE262 RO40 RU7 RW250 KN1869 LC1758 VC1784 WS685 SM378 ST239 SA966 SN221 RS381 SC248 SL232 SG65 SX1721 SK421 SI386 SB677 SO252 ZA27 KR82 SS211 ES34 LK94 SD249 SR597 SE46 CH41 SY963 TW886 TJ992 TZ255 TH66 TL670 TG228 TK690 TO676 TT1868 TN216 TR90 TM993 TC1649 TV688 VI1340 UG256 UA380 AE971 GB44 US1 UY598 UZ998 VU678 VA379 VE58 VN84 WF681 YE967 ZM260 ZW263';
const $ = s => document.querySelector(s);
const app = $('#app'), sheet = $('#sheet');
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) if (v != null) k.startsWith('on') ? e[k] = v : k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
document.body.classList.toggle('dark', store.get('dark') === '1' || (store.get('dark') === null && matchMedia('(prefers-color-scheme:dark)').matches));
let me, chats = [], current = null, messages = [], events, replyTo = null, editing = null, typingTimer, lastTyping = 0, recorder = null, pending = null;

let toastTimer;
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => e.hidden = true, 3500); }
async function api(name, data = {}) {
  let r;
  try { r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); }
  catch { throw Error('Нет соединения с сервером'); }
  const j = await r.json().catch(() => ({ error: 'Сервер недоступен, повторите через минуту' }));
  if (r.status === 401) { events?.close(); current = null; loginScreen(); }
  if (!r.ok) throw Error(j.error);
  return j;
}
const safe = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };
const time = t => new Date(t).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
const day = t => new Date(t).toLocaleDateString('ru', { day: 'numeric', month: 'long' });
function avatar(name, id, media) {
  const colors = ['#e0654f', '#e59a3c', '#7a56db', '#3fa66a', '#38a3bd', '#4b82d8', '#d0568c'];
  return h('div', { className: 'ava', style: 'background:' + colors[id % colors.length] }, media ? h('img', { src: '/media/' + media, alt: '' }) : [...(name || '?')][0].toUpperCase());
}
// CSP запрещает style в атрибутах, поэтому цвет задаём через CSSOM
const rawH = h;
h = (tag, props, ...kids) => { const { style, ...p } = props || {}; const e = rawH(tag, p, ...kids); if (style) e.style.cssText = style; return e; };

/* ---------- вход ---------- */
function form(...kids) { app.replaceChildren(h('form', { className: 'form', onsubmit: e => e.preventDefault() }, h('img', { src: '/icon-192.png', alt: '' }), ...kids)); }
function loginScreen() {
  const names = new Intl.DisplayNames(['ru'], { type: 'region' });
  const list = CC.split(' ').map(x => ({ iso: x.slice(0, 2), code: x.slice(2) }))
    .map(c => ({ ...c, name: c.iso === 'XK' ? 'Косово' : names.of(c.iso) })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const flag = iso => String.fromCodePoint(...[...iso].map(c => 127397 + c.charCodeAt(0)));
  const sel = h('select', { onchange: () => code.value = '+' + sel.selectedOptions[0].dataset.code },
    list.map(c => h('option', { value: c.iso, 'data-code': c.code }, `${flag(c.iso)} ${c.name} +${c.code}`)));
  sel.value = 'KZ';
  const code = h('input', { value: '+7', inputMode: 'tel', style: 'width:100px' });
  const num = h('input', { type: 'tel', placeholder: 'Номер телефона', autocomplete: 'tel-national' });
  form(h('h2', null, 'Kotigram'), h('p', { className: 'mut' }, 'Выберите страну и введите номер телефона'), sel,
    h('div', { style: 'display:flex;gap:8px' }, code, num),
    h('button', { className: 'primary', onclick: safe(async () => {
      const phone = code.value + num.value;
      codeScreen(phone, await api('sendCode', { phone }));
    }) }, 'Продолжить'));
}
function codeScreen(phone, sent) {
  const where = { app: 'Код отправлен в чат «Kotigram» на вашем другом устройстве.', telegram: 'Код отправлен вам в Telegram (чат Verification Codes).', admin: 'Попросите код у администратора сервера (он виден в журнале сервера).' }[sent.via];
  const input = h('input', { inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 5, placeholder: 'Код из 5 цифр', style: 'text-align:center;font-size:22px' });
  const name = h('input', { placeholder: 'Ваше имя', maxLength: 64, hidden: true });
  const submit = safe(async () => {
    const r = await api('signIn', { hash: sent.hash, code: input.value, name: name.value });
    if (r.needName) { name.hidden = false; input.hidden = true; name.focus(); return; }
    await start();
  });
  input.oninput = () => input.value.length === 5 && submit();
  form(h('h2', null, phone), h('p', { className: 'mut' }, where), input, name,
    h('button', { className: 'primary', onclick: submit }, 'Войти'),
    sent.via === 'app' && h('button', { type: 'button', onclick: safe(async () => codeScreen(phone, await api('sendCode', { phone, external: true }))) }, 'Нет доступа к другому устройству'),
    h('button', { type: 'button', onclick: loginScreen }, 'Изменить номер'));
  input.focus();
}

/* ---------- список чатов ---------- */
function preview(c) {
  const m = c.last;
  if (!m) return 'Нет сообщений';
  const t = m.text || (m.mime?.startsWith('audio') ? '🎤 Голосовое сообщение' : '🖼 Фото');
  return (c.type === 'group' ? m.name + ': ' : '') + t;
}
const chatAvatar = c => c.saved ? h('div', { className: 'ava', style: 'background:#4b82d8' }, '🔖') : avatar(c.title, c.peer?.id ?? c.id, c.peer?.avatar);
function chatRow(c) {
  return h('button', { className: 'row', onclick: safe(() => openChat(c.id)) }, chatAvatar(c),
    h('div', { className: 'grow' }, h('b', null, (c.type === 'channel' ? '📢 ' : c.type === 'group' ? '👥 ' : '') + c.title), h('span', { className: 'sub' }, preview(c))),
    h('div', { className: 'meta' }, c.last ? time(c.last.at) : '', h('br'), c.unread ? h('span', { className: 'badge' }, String(c.unread)) : ''));
}
let listEl, searchEl;
function listScreen() {
  current = null; replyTo = editing = null;
  searchEl = h('input', { placeholder: 'Поиск: @username или +номер', hidden: true, oninput: debounce(safe(drawList), 350), style: 'border-radius:0' });
  listEl = h('div', { className: 'scroll' });
  app.replaceChildren(
    h('header', null, h('button', { onclick: menu, 'aria-label': 'Меню' }, '☰'), h('b', { className: 'grow', id: 'status' }, 'Kotigram'),
      h('button', { 'aria-label': 'Поиск', onclick: () => { searchEl.hidden = !searchEl.hidden; searchEl.value = ''; searchEl.focus(); drawList(); } }, '🔍')),
    searchEl, listEl,
    h('button', { className: 'fab', 'aria-label': 'Создать', onclick: newChat }, '✏️'));
  drawList();
}
async function drawList() {
  if (current || !listEl) return;
  const q = searchEl.value.trim();
  if (!q) return listEl.replaceChildren(...chats.map(chatRow));
  const { users } = await api('search', { q });
  if (searchEl.value.trim() !== q) return;
  const local = chats.filter(c => c.title.toLowerCase().includes(q.toLowerCase())).map(chatRow);
  listEl.replaceChildren(...local, ...users.map(u => h('button', { className: 'row', onclick: safe(async () => {
    const { chat } = await api('open', { user: u.id });
    await refresh(); await openChat(chat.id);
  }) }, avatar(u.name, u.id, u.avatar), h('div', { className: 'grow' }, h('b', null, u.name), h('span', { className: 'sub' }, u.username ? '@' + u.username : u.phone)))));
  if (!local.length && !users.length) listEl.append(h('p', { className: 'mut', style: 'padding:20px;text-align:center' }, 'Ничего не найдено'));
}
function debounce(fn, ms) { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }

/* ---------- меню и окна ---------- */
function showSheet(...kids) { sheet.replaceChildren(h('div', null, ...kids, h('button', { className: 'item', onclick: closeSheet }, 'Закрыть'))); sheet.hidden = false; }
const closeSheet = () => sheet.hidden = true;
sheet.onclick = e => e.target === sheet && closeSheet();
const item = (label, fn) => h('button', { className: 'item', onclick: safe(async () => { closeSheet(); await fn(); }) }, label);
function menu() {
  showSheet(h('b', null, me.name), h('span', { className: 'mut' }, me.phone + (me.username ? ' · @' + me.username : '')),
    item('👤 Мой профиль', profile),
    item('🔖 Избранное', () => openChat(chats.find(c => c.saved).id)),
    item('💎 Фрагмент', fragment),
    item('🌙 Тёмная / светлая тема', () => store.set('dark', document.body.classList.toggle('dark') ? '1' : '0')),
    item('🔔 Включить уведомления', async () => toast(window.Notification && await Notification.requestPermission() === 'granted' ? 'Уведомления включены' : 'Уведомления запрещены в браузере')),
    item('🔐 Завершить другие сеансы', async () => { await api('logoutOthers'); toast('Готово'); }),
    item('🚪 Выйти', async () => { if (!confirm('Выйти из аккаунта?')) return; await api('logout'); events.close(); loginScreen(); }));
}
function profile() {
  const name = h('input', { value: me.name, maxLength: 64, placeholder: 'Имя' });
  const user = h('input', { value: me.username || '', maxLength: 32, placeholder: 'username' });
  const bio = h('input', { value: me.bio || '', maxLength: 140, placeholder: 'О себе' });
  const file = h('input', { type: 'file', accept: 'image/*' });
  showSheet(h('b', null, 'Профиль'), name, user, bio, h('span', { className: 'mut' }, 'Фото профиля'), file,
    h('button', { className: 'primary', onclick: safe(async () => {
      const data = { name: name.value, username: user.value, bio: bio.value };
      if (file.files[0]) data.avatar = await shrink(file.files[0], 400);
      me = (await api('profile', data)).me; closeSheet(); toast('Сохранено');
    }) }, 'Сохранить'));
}
function fragment() {
  const input = h('input', { placeholder: 'Какое имя хотите? Например: koti_kz', maxLength: 32 });
  const out = h('div');
  showSheet(h('b', null, '💎 Фрагмент'), h('span', { className: 'mut' }, 'Проверьте, свободно ли красивое имя, и займите его бесплатно.'), input,
    h('button', { className: 'primary', onclick: safe(async () => {
      const r = await api('fragment', { username: input.value });
      out.replaceChildren(r.free ? h('button', { className: 'primary', onclick: safe(async () => {
        me = (await api('profile', { username: r.username })).me; closeSheet(); toast('Теперь ваше имя @' + r.username);
      }) }, `✅ @${r.username} свободно — занять`) : h('p', null, '❌ ' + r.reason));
    }) }, 'Проверить'), out);
}
function newChat() {
  const title = h('input', { placeholder: 'Название', maxLength: 64 });
  const make = type => h('button', { className: 'primary', onclick: safe(async () => {
    const { chat } = await api('create', { type, title: title.value });
    closeSheet(); await refresh(); await openChat(chat.id);
  }) }, type === 'group' ? '👥 Создать группу' : '📢 Создать канал');
  showSheet(h('b', null, 'Новый чат'), h('span', { className: 'mut' }, 'Для личного чата нажмите 🔍 и введите номер или @username'), title, make('group'), make('channel'));
}

/* ---------- чат ---------- */
let msgsEl, inputEl, subEl, noteEl;
const chatNow = () => chats.find(c => c.id === current);
function status(c) {
  if (c.saved) return 'ваши заметки';
  if (c.type !== 'private') return `${c.type === 'channel' ? 'подписчиков' : 'участников'}: ${c.count}`;
  if (c.peer.bot) return 'бот';
  return c.peer.online ? 'в сети' : c.peer.seen ? `был(а) ${day(c.peer.seen)} в ${time(c.peer.seen)}` : 'не в сети';
}
async function openChat(id) {
  if (current === null) history.pushState({}, '');
  current = id; messages = []; replyTo = editing = null;
  const c = chatNow();
  if (!c) return listScreen();
  msgsEl = h('div', { className: 'scroll msgs' });
  msgsEl.onscroll = safe(async () => { if (msgsEl.scrollTop < 40) await older(); });
  inputEl = h('textarea', { rows: 1, placeholder: 'Сообщение', maxLength: 4096, oninput: () => {
    inputEl.style.height = 'auto'; inputEl.style.height = inputEl.scrollHeight + 'px';
    if (Date.now() - lastTyping > 2500) { lastTyping = Date.now(); api('typing', { chat: current }).catch(() => {}); }
  } });
  subEl = h('small', null, status(c));
  noteEl = h('div', { className: 'note', hidden: true });
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: safe(async () => {
    if (file.files[0]) await send('', await shrink(file.files[0], 1280));
    file.value = '';
  }) });
  const readOnly = (c.type === 'channel' && c.owner !== me.id) || c.peer?.id === 2;
  app.replaceChildren(
    h('header', null, h('button', { onclick: () => history.back(), 'aria-label': 'Назад' }, '←'), chatAvatar(c),
      h('div', { className: 'grow', onclick: chatInfo }, h('b', null, c.title), subEl),
      h('button', { onclick: chatInfo, 'aria-label': 'О чате' }, '⋮')),
    msgsEl, noteEl,
    readOnly ? '' : h('div', { className: 'bar' }, h('button', { onclick: () => file.click(), 'aria-label': 'Фото' }, '📎'), file, inputEl,
      h('button', { onclick: safe(record), 'aria-label': 'Голосовое', id: 'mic' }, '🎤'),
      h('button', { onpointerdown: e => e.preventDefault(), onclick: safe(submit), 'aria-label': 'Отправить' }, '➤')));
  const r = await api('history', { chat: id });
  if (current !== id) return;
  messages = r.messages; draw(true); markRead();
}
let loading = false;
async function older() {
  if (loading || !messages.length) return;
  loading = true;
  try {
    const id = current, r = await api('history', { chat: id, before: messages[0].id });
    if (current === id && r.messages.length) { const from = msgsEl.scrollHeight; messages = r.messages.concat(messages); draw(); msgsEl.scrollTop = msgsEl.scrollHeight - from; }
  } finally { loading = false; }
}
function draw(bottom) {
  const c = chatNow(); if (!c) return;
  const stick = bottom || msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 80;
  const top = msgsEl.scrollTop;
  let last = '';
  const nodes = [];
  for (const m of messages) {
    const d = day(m.at);
    if (d !== last) nodes.push(h('div', { className: 'day' }, last = d));
    const mine = m.user === me.id, q = m.reply && messages.find(x => x.id === m.reply);
    nodes.push(h('div', { className: 'msg' + (mine ? ' me' : ''), onclick: e => e.target.tagName !== 'AUDIO' && actions(m) },
      c.type === 'group' && !mine && h('div', { className: 'who' }, m.name),
      m.reply && h('div', { className: 'quote' }, q ? q.text || 'Вложение' : 'Сообщение'),
      m.media && (m.mime?.startsWith('audio') ? h('audio', { controls: true, preload: 'none', src: '/media/' + m.media }) : h('img', { src: '/media/' + m.media, alt: 'Фото', onload: () => stick && (msgsEl.scrollTop = msgsEl.scrollHeight) })),
      m.text,
      h('time', null, `${m.edited ? 'изм. ' : ''}${time(m.at)}${mine && c.type !== 'channel' && !c.saved ? (c.peerRead >= m.id ? ' ✓✓' : ' ✓') : ''}`)));
  }
  msgsEl.replaceChildren(...nodes);
  msgsEl.scrollTop = stick ? msgsEl.scrollHeight : top;
}
function note(text) {
  noteEl.hidden = !text;
  noteEl.replaceChildren(h('span', null, text || ''), h('button', { onclick: () => { replyTo = null; if (editing) inputEl.value = ''; editing = null; note(); } }, '✕'));
}
function actions(m) {
  const c = chatNow(), mine = m.user === me.id, canWrite = !!inputEl.isConnected;
  showSheet(
    canWrite && item('↩️ Ответить', () => { replyTo = m.id; editing = null; note('Ответ: ' + (m.text || 'вложение').slice(0, 60)); inputEl.focus(); }),
    m.text && item('📋 Копировать', async () => { await navigator.clipboard.writeText(m.text); toast('Скопировано'); }),
    mine && m.text && canWrite && item('✏️ Изменить', () => { editing = m.id; replyTo = null; inputEl.value = m.text; note('Редактирование'); inputEl.focus(); }),
    (mine || c.owner === me.id) && item('🗑 Удалить у всех', () => api('remove', { id: m.id })));
}
async function send(text, media) {
  const key = current + '|' + text + '|' + (media?.length || 0);
  if (pending?.key !== key) pending = { key, cid: Date.now() + '-' + Math.random().toString(36).slice(2) };
  const r = await api('send', { chat: current, text, media, reply: replyTo, cid: pending.cid });
  pending = null; replyTo = null; if (current) note();
  onMessage(r.message);
}
let sending = false;
async function submit() {
  const text = inputEl.value.trim();
  if (!text || sending) return;
  sending = true;
  try {
    if (editing) { await api('edit', { id: editing, text }); editing = null; note(); }
    else await send(text);
    inputEl.value = ''; inputEl.style.height = 'auto'; inputEl.focus();
  } finally { sending = false; }
}
function chatInfo() {
  const c = chatNow(), p = c.peer;
  const who = h('input', { placeholder: '@username или +номер' });
  showSheet(h('b', null, c.title), h('span', { className: 'mut' }, status(c)),
    p && !c.saved && h('p', null, [p.username && '@' + p.username, p.bio].filter(Boolean).join('\n')),
    c.type !== 'private' && c.owner === me.id && [who, h('button', { className: 'primary', onclick: safe(async () => { await api('invite', { chat: c.id, who: who.value }); closeSheet(); toast('Добавлено'); await refresh(); }) }, 'Добавить участника')],
    p && !p.bot && !c.saved && item(c.blocked ? '✅ Разблокировать' : '⛔ Заблокировать', async () => { await api('block', { user: p.id, on: !c.blocked }); await refresh(); toast('Готово'); }),
    c.type !== 'private' && item('🚪 Покинуть', async () => { if (confirm('Покинуть чат?')) { await api('leave', { chat: c.id }); } }));
}
function markRead() {
  const m = messages.at(-1), c = chatNow();
  if (m && c && !document.hidden) { c.unread = 0; api('read', { chat: current, id: m.id }).catch(() => {}); }
}

/* ---------- фото и голос ---------- */
function shrink(file, max) {
  return new Promise((ok, fail) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = h('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url); ok(cv.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => fail(Error('Не удалось открыть изображение'));
    img.src = url;
  });
}
async function record() {
  if (recorder) return recorder.stop();
  const chat = current;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { throw Error('Разрешите доступ к микрофону'); }
  const parts = [], button = $('#mic');
  recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
  recorder.ondataavailable = e => parts.push(e.data);
  const stopLater = setTimeout(() => recorder?.stop(), 120000);
  recorder.onstop = () => {
    clearTimeout(stopLater); stream.getTracks().forEach(t => t.stop());
    const type = recorder.mimeType.split(';')[0]; recorder = null; button.textContent = '🎤';
    if (current !== chat) return;
    const fr = new FileReader();
    fr.onload = safe(() => send('', fr.result));
    fr.readAsDataURL(new Blob(parts, { type }));
  };
  recorder.start(); button.textContent = '⏹'; toast('Идёт запись. Нажмите ⏹, чтобы отправить');
}

/* ---------- реальное время ---------- */
async function refresh() {
  const s = await api('state'); me = s.me; chats = s.chats;
  if (current === null) drawList();
  else if (chatNow()) subEl.textContent = status(chatNow());
  else history.back();
}
function onMessage(m) {
  let c = chats.find(x => x.id === m.chat);
  if (!c) return refresh();
  const isNew = !c.last || m.id > c.last.id;
  if (isNew) { c.last = m; chats = [c, ...chats.filter(x => x !== c)]; }
  if (current === m.chat) {
    if (!messages.some(x => x.id === m.id)) { messages.push(m); messages.sort((a, b) => a.id - b.id); draw(m.user === me.id); markRead(); }
  } else {
    if (isNew && m.user !== me.id) c.unread++;
    if (current === null) drawList();
  }
  if (isNew && m.user !== me.id && document.hidden && window.Notification?.permission === 'granted')
    navigator.serviceWorker?.ready.then(r => r.showNotification(c.title, { body: m.text || 'Вложение', icon: '/icon-192.png', tag: 'chat' + m.chat }));
}
function connect() {
  events?.close();
  events = new EventSource('/events');
  events.onopen = safe(async () => {
    await refresh(); // догружаем пропущенное после обрыва связи
    if (current !== null) { const id = current, r = await api('history', { chat: id }); if (current === id) { messages = r.messages; draw(); markRead(); } }
    const s = $('#status'); if (s) s.textContent = 'Kotigram';
  });
  events.onerror = () => {
    const s = $('#status'); if (s) s.textContent = 'Соединение…';
    if (events.readyState === 2) setTimeout(safe(async () => { await api('state'); connect(); }), 5000);
  };
  events.onmessage = safe(async e => {
    const d = JSON.parse(e.data), c = chats.find(x => x.id === d.chat);
    if (d.t === 'message') await onMessage(d.message);
    else if (d.t === 'edit' || d.t === 'remove') {
      if (current === (d.message?.chat ?? d.chat)) {
        messages = d.t === 'edit' ? messages.map(m => m.id === d.message.id ? d.message : m) : messages.filter(m => m.id !== d.id);
        draw();
      }
      await refresh();
    } else if (d.t === 'read' && c) {
      if (d.user !== me.id) { c.peerRead = Math.max(c.peerRead, d.id); if (current === d.chat) draw(); }
      else await refresh();
    } else if (d.t === 'typing' && current === d.chat) {
      subEl.textContent = (chatNow().type === 'group' ? d.name + ' ' : '') + 'печатает…';
      clearTimeout(typingTimer); typingTimer = setTimeout(() => chatNow() && (subEl.textContent = status(chatNow())), 3500);
    } else if (d.t === 'presence') {
      chats.forEach(x => { if (x.peer?.id === d.user) { x.peer.online = d.online; x.peer.seen = d.seen; } });
      if (current !== null && chatNow()) subEl.textContent = status(chatNow());
    } else if (d.t === 'refresh') await refresh();
  });
}
addEventListener('popstate', () => { closeSheet(); recorder?.stop(); if (me && current !== null) { listScreen(); refresh().catch(() => {}); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && current !== null) markRead(); });
async function start() {
  const s = await api('state'); me = s.me; chats = s.chats;
  listScreen(); connect();
}
navigator.serviceWorker?.register('/sw.js').catch(() => {});
start().catch(e => { if (e.message === 'Нужно войти') return; app.replaceChildren(h('div', { className: 'form' }, h('p', null, e.message), h('button', { className: 'primary', onclick: () => location.reload() }, 'Повторить'))); });
