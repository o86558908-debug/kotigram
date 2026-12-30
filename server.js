'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const GATEWAY = process.env.TELEGRAM_GATEWAY_TOKEN || '';
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'kotigram.db'));
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, phone TEXT UNIQUE, name TEXT NOT NULL, username TEXT UNIQUE, bio TEXT DEFAULT '', avatar INTEGER, seen INTEGER DEFAULT 0, bot INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user INTEGER, created INTEGER);
CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY, type TEXT, title TEXT, owner INTEGER, pair TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS members(chat INTEGER, user INTEGER, read INTEGER DEFAULT 0, PRIMARY KEY(chat,user));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, chat INTEGER, user INTEGER, text TEXT, media INTEGER, reply INTEGER, cid TEXT, at INTEGER, edited INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS mi ON messages(chat,id);
CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER, mime TEXT, data BLOB);
CREATE TABLE IF NOT EXISTS blocks(user INTEGER, blocked INTEGER, PRIMARY KEY(user,blocked));
`);
const get = (s, ...a) => db.prepare(s).get(...a);
const all = (s, ...a) => db.prepare(s).all(...a);
const run = (s, ...a) => db.prepare(s).run(...a);
const BOT = 1, SYSTEM = 2;
run("INSERT OR IGNORE INTO users(id,name,username,bot) VALUES(1,'KotiBot','kotibot',1)");
run("INSERT OR IGNORE INTO users(id,name,username,bot) VALUES(2,'Kotigram','kotigram',1)");

class Err extends Error { constructor(m, s = 400) { super(m); this.status = s; } }
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const str = (v, max) => String(v ?? '').trim().slice(0, max);

/* ---------- realtime (SSE) ---------- */
const clients = new Map(); // userId -> Map(res -> session token hash)
const online = id => clients.has(id);
function push(id, event) {
  for (const res of clients.get(id)?.keys() ?? []) res.write(`data: ${JSON.stringify(event)}\n\n`);
}
const memberIds = chat => all('SELECT user FROM members WHERE chat=?', chat).map(r => r.user);
const broadcast = (chat, event) => memberIds(chat).forEach(id => push(id, event));
function presence(id) {
  const ids = all('SELECT DISTINCT m2.user FROM members m1 JOIN members m2 ON m1.chat=m2.chat WHERE m1.user=? AND m2.user<>?', id, id);
  ids.forEach(r => push(r.user, { t: 'presence', user: id, online: online(id), seen: Date.now() }));
}

/* ---------- views ---------- */
function userView(id, showPhone) {
  const u = get('SELECT * FROM users WHERE id=?', id);
  if (!u) return null;
  return { id: u.id, name: u.name, username: u.username, bio: u.bio, avatar: u.avatar, bot: !!u.bot, online: !!u.bot || online(u.id), seen: u.seen, phone: showPhone ? u.phone : undefined };
}
function chatOf(chat, me) {
  const c = get('SELECT c.* FROM chats c JOIN members m ON m.chat=c.id WHERE c.id=? AND m.user=?', chat, me);
  if (!c) throw new Err('Чат не найден', 404);
  return c;
}
function chatView(id, me) {
  const c = chatOf(id, me), ids = memberIds(id);
  const peer = c.type === 'private' ? userView(ids.find(i => i !== me) ?? me) : null;
  const saved = c.type === 'private' && ids.length === 1;
  const last = get('SELECT * FROM messages WHERE chat=? ORDER BY id DESC LIMIT 1', id) || null;
  const read = get('SELECT read FROM members WHERE chat=? AND user=?', id, me).read;
  return {
    id, type: c.type, saved, owner: c.owner, count: ids.length,
    title: saved ? 'Избранное' : peer ? peer.name : c.title,
    peer, last: last && msgView(last),
    unread: get('SELECT COUNT(*) n FROM messages WHERE chat=? AND id>? AND user<>?', id, read, me).n,
    peerRead: get('SELECT MAX(read) r FROM members WHERE chat=? AND user<>?', id, me).r || 0,
    blocked: !!(peer && get('SELECT 1 x FROM blocks WHERE user=? AND blocked=?', me, peer.id)),
  };
}
function msgView(m) {
  const media = m.media ? get('SELECT mime FROM media WHERE id=?', m.media) : null;
  return { id: m.id, chat: m.chat, user: m.user, name: get('SELECT name FROM users WHERE id=?', m.user)?.name, text: m.text, media: m.media, mime: media?.mime, reply: m.reply, cid: m.cid, at: m.at, edited: !!m.edited };
}

/* ---------- chats & messages ---------- */
function privateChat(a, b) {
  const pair = a < b ? `${a}:${b}` : `${b}:${a}`;
  let c = get('SELECT id FROM chats WHERE pair=?', pair);
  if (!c) {
    const id = Number(run("INSERT INTO chats(type,pair) VALUES('private',?)", pair).lastInsertRowid);
    for (const u of new Set([a, b])) run('INSERT INTO members(chat,user) VALUES(?,?)', id, u);
    c = { id };
  }
  return c.id;
}
function addMessage(chat, user, text, { media = null, reply = null, cid = null } = {}) {
  const id = Number(run('INSERT INTO messages(chat,user,text,media,reply,cid,at) VALUES(?,?,?,?,?,?,?)', chat, user, text, media, reply, cid, Date.now()).lastInsertRowid);
  run('UPDATE members SET read=? WHERE chat=? AND user=?', id, chat, user);
  const msg = msgView(get('SELECT * FROM messages WHERE id=?', id));
  broadcast(chat, { t: 'message', message: msg });
  return msg;
}
const HELP = 'Команды:\n/start — приветствие\n/help — помощь\n/about — о приложении\n\n🔍 Найти друга: поиск по номеру (+7…) или @username\n✏️ Кнопка внизу — новая группа или канал\n☰ Меню — профиль и Фрагмент';
const welcome = name => `👋 Привет, ${name}! Добро пожаловать в Kotigram.\n\n${HELP}`;
function botReply(chat, me, text) {
  const cmd = text.split(/\s/)[0].toLowerCase();
  const answer = cmd === '/start' ? welcome(get('SELECT name FROM users WHERE id=?', me).name)
    : cmd === '/help' ? HELP
    : cmd === '/about' ? 'Kotigram — мессенджер для общения в реальном времени.'
    : 'Я бот-помощник. Напишите /help';
  setTimeout(() => addMessage(chat, BOT, answer), 400);
}

/* ---------- login ---------- */
const codes = new Map(); // hash -> {phone, code, expires, tries, ok}
const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now(), list = (hits.get(key) || []).filter(t => now - t < ms);
  if (list.length >= max) throw new Err('Слишком много попыток. Подождите и повторите.', 429);
  list.push(now); hits.set(key, list);
}
async function deliver(phone, code, forceExternal) {
  const user = get('SELECT id FROM users WHERE phone=?', phone);
  if (user && !forceExternal && get('SELECT 1 x FROM sessions WHERE user=?', user.id)) {
    addMessage(privateChat(user.id, SYSTEM), SYSTEM, `Код для входа: ${code}\n\nНикому не сообщайте этот код. Если это не вы — просто ничего не делайте.`);
    return 'app';
  }
  if (GATEWAY) {
    try {
      const r = await fetch('https://gatewayapi.telegram.org/sendVerificationMessage', {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${GATEWAY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone_number: phone, code, ttl: 300 }),
      });
      const j = await r.json();
      if (j.ok) return 'telegram';
      console.log('Gateway error:', j.error);
    } catch (e) { console.log('Gateway unreachable:', e.message); }
  }
  console.log(`>>> КОД ДЛЯ ${phone}: ${code}`);
  return 'admin';
}
const cookie = (req, value, age) => `kg=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;
function login(req, res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions VALUES(?,?,?)', sha(token), user, Date.now());
  res.setHeader('Set-Cookie', cookie(req, token, 31536000));
}
function session(req) {
  const t = /(?:^|; )kg=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  if (!t) return null;
  const s = get('SELECT user FROM sessions WHERE token=?', sha(t));
  return s ? { id: s.user, token: sha(t) } : null;
}
function checkUsername(name, me) {
  if (!/^[a-z][a-z0-9_]{4,31}$/.test(name)) throw new Err('Имя: 5–32 символа, латиница, цифры и _, начинается с буквы');
  if (['admin', 'support', 'kotigram', 'kotibot'].includes(name) || get('SELECT 1 x FROM users WHERE username=? AND id<>?', name, me)) throw new Err('Это имя занято');
}

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4', 'audio/ogg'];
function saveMedia(owner, m) {
  const match = /^data:([a-z]+\/[a-z0-9]+)(?:;codecs=[^;,]+)?;base64,([A-Za-z0-9+/=]+)$/.exec(m || '');
  if (!match || !TYPES.includes(match[1])) throw new Err('Этот формат не поддерживается');
  const data = Buffer.from(match[2], 'base64');
  if (data.length > 3e6) throw new Err('Файл больше 3 МБ');
  return Number(run('INSERT INTO media(owner,mime,data) VALUES(?,?,?)', owner, match[1], data).lastInsertRowid);
}

/* ---------- API ---------- */
const open = {
  async sendCode(b, req) {
    const phone = '+' + str(b.phone, 30).replace(/\D/g, '');
    if (!/^\+\d{7,15}$/.test(phone)) throw new Err('Неверный номер телефона');
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
    limit('ip:' + ip, 20, 3600e3);
    limit('ph:' + phone, 5, 3600e3);
    for (const [k, v] of codes) if (v.expires < Date.now()) codes.delete(k);
    const code = String(crypto.randomInt(10000, 100000)), hash = crypto.randomBytes(16).toString('hex');
    codes.set(hash, { phone, code, expires: Date.now() + 300e3, tries: 0 });
    return { hash, via: await deliver(phone, code, !!b.external) };
  },
  signIn(b, req, res) {
    const c = codes.get(str(b.hash, 64));
    if (!c || c.expires < Date.now()) throw new Err('Код устарел, запросите новый');
    if (!c.ok) {
      if (++c.tries > 5) { codes.delete(b.hash); throw new Err('Слишком много попыток, запросите новый код'); }
      if (str(b.code, 10) !== c.code) throw new Err('Неверный код');
      c.ok = true;
    }
    let u = get('SELECT id FROM users WHERE phone=?', c.phone);
    if (!u) {
      const name = str(b.name, 64);
      if (!name) return { needName: true };
      u = { id: Number(run('INSERT INTO users(phone,name) VALUES(?,?)', c.phone, name).lastInsertRowid) };
      addMessage(privateChat(u.id, BOT), BOT, welcome(name));
      privateChat(u.id, u.id);
    }
    codes.delete(b.hash);
    login(req, res, u.id);
    return { ok: true };
  },
};

const api = {
  state(b, me) {
    const chats = all('SELECT chat FROM members WHERE user=?', me.id).map(r => chatView(r.chat, me.id));
    chats.sort((a, c) => (c.last?.at || 0) - (a.last?.at || 0));
    return { me: userView(me.id, true), chats };
  },
  history(b, me) {
    chatOf(+b.chat, me.id);
    const rows = all('SELECT * FROM messages WHERE chat=? AND id<? ORDER BY id DESC LIMIT 50', +b.chat, +b.before || 1e15);
    return { messages: rows.reverse().map(msgView) };
  },
  send(b, me) {
    const c = chatOf(+b.chat, me.id);
    if (c.type === 'channel' && c.owner !== me.id) throw new Err('Писать может только владелец канала', 403);
    const others = memberIds(c.id).filter(i => i !== me.id);
    if (c.type === 'private' && others.length) {
      if (others[0] === SYSTEM) throw new Err('В этот чат писать нельзя', 403);
      if (get('SELECT 1 x FROM blocks WHERE (user=? AND blocked=?) OR (user=? AND blocked=?)', me.id, others[0], others[0], me.id)) throw new Err('Сообщение не доставлено: пользователь заблокирован', 403);
    }
    const text = str(b.text, 4096), cid = str(b.cid, 40) || null;
    if (!text && !b.media) throw new Err('Пустое сообщение');
    const dup = cid && get('SELECT * FROM messages WHERE chat=? AND user=? AND cid=?', c.id, me.id, cid);
    if (dup) return { message: msgView(dup) };
    limit('send:' + me.id, 30, 10e3);
    const reply = b.reply && get('SELECT id FROM messages WHERE id=? AND chat=?', +b.reply, c.id)?.id;
    const message = addMessage(c.id, me.id, text, { media: b.media ? saveMedia(me.id, b.media) : null, reply: reply || null, cid });
    if (others[0] === BOT && c.type === 'private') botReply(c.id, me.id, text);
    return { message };
  },
  edit(b, me) {
    const m = get('SELECT * FROM messages WHERE id=? AND user=?', +b.id, me.id);
    const text = str(b.text, 4096);
    if (!m || !text) throw new Err('Нельзя изменить');
    chatOf(m.chat, me.id);
    run('UPDATE messages SET text=?, edited=1 WHERE id=?', text, m.id);
    broadcast(m.chat, { t: 'edit', message: msgView(get('SELECT * FROM messages WHERE id=?', m.id)) });
    return { ok: true };
  },
  remove(b, me) {
    const m = get('SELECT * FROM messages WHERE id=?', +b.id);
    if (!m) throw new Err('Сообщение не найдено', 404);
    const c = chatOf(m.chat, me.id);
    if (m.user !== me.id && c.owner !== me.id) throw new Err('Можно удалять только свои сообщения', 403);
    run('DELETE FROM messages WHERE id=?', m.id);
    if (m.media) run('DELETE FROM media WHERE id=?', m.media);
    broadcast(c.id, { t: 'remove', chat: c.id, id: m.id });
    return { ok: true };
  },
  read(b, me) {
    chatOf(+b.chat, me.id);
    const last = get('SELECT MAX(id) m FROM messages WHERE chat=?', +b.chat).m || 0;
    const up = Math.min(+b.id || 0, last);
    const r = run('UPDATE members SET read=? WHERE chat=? AND user=? AND read<?', up, +b.chat, me.id, up);
    if (r.changes) broadcast(+b.chat, { t: 'read', chat: +b.chat, user: me.id, id: up });
    return { ok: true };
  },
  typing(b, me) {
    const c = chatOf(+b.chat, me.id);
    if (c.type !== 'channel') memberIds(c.id).filter(i => i !== me.id).forEach(i => push(i, { t: 'typing', chat: c.id, name: userView(me.id).name }));
    return { ok: true };
  },
  search(b, me) {
    limit('search:' + me.id, 30, 60e3);
    const q = str(b.q, 40).toLowerCase().replace(/^@/, '');
    if (/^\+[\d\s()-]{7,}$/.test(q)) {
      const u = get('SELECT id FROM users WHERE phone=?', '+' + q.replace(/\D/g, ''));
      return { users: u ? [userView(u.id, true)] : [] };
    }
    if (q.length < 3) return { users: [] };
    const like = q.replace(/[\\%_]/g, '\\$&') + '%';
    return { users: all("SELECT id FROM users WHERE username LIKE ? ESCAPE '\\' AND id NOT IN (?,?) LIMIT 20", like, me.id, SYSTEM).map(r => userView(r.id)) };
  },
  open(b, me) {
    const u = get('SELECT id FROM users WHERE id=?', +b.user);
    if (!u) throw new Err('Пользователь не найден', 404);
    return { chat: chatView(privateChat(me.id, u.id), me.id) };
  },
  create(b, me) {
    const title = str(b.title, 64), type = b.type === 'channel' ? 'channel' : 'group';
    if (!title) throw new Err('Введите название');
    limit('create:' + me.id, 10, 3600e3);
    const id = Number(run('INSERT INTO chats(type,title,owner) VALUES(?,?,?)', type, title, me.id).lastInsertRowid);
    run('INSERT INTO members(chat,user) VALUES(?,?)', id, me.id);
    addMessage(id, me.id, type === 'group' ? 'Группа создана' : 'Канал создан');
    return { chat: chatView(id, me.id) };
  },
  invite(b, me) {
    const c = chatOf(+b.chat, me.id);
    if (c.type === 'private' || c.owner !== me.id) throw new Err('Добавлять может только владелец', 403);
    const q = str(b.who, 40).toLowerCase();
    const u = q.startsWith('+') ? get('SELECT id,name FROM users WHERE phone=?', '+' + q.replace(/\D/g, '')) : get('SELECT id,name FROM users WHERE username=? AND bot=0', q.replace(/^@/, ''));
    if (!u) throw new Err('Пользователь не найден');
    if (get('SELECT 1 x FROM blocks WHERE user=? AND blocked=?', u.id, me.id)) throw new Err('Нельзя добавить этого пользователя', 403);
    if (run('INSERT OR IGNORE INTO members(chat,user) VALUES(?,?)', c.id, u.id).changes) addMessage(c.id, me.id, `Добавлен(а) ${u.name}`);
    return { ok: true };
  },
  leave(b, me) {
    const c = chatOf(+b.chat, me.id);
    if (c.type === 'private') throw new Err('Нельзя покинуть личный чат');
    run('DELETE FROM members WHERE chat=? AND user=?', c.id, me.id);
    const next = memberIds(c.id)[0];
    if (c.owner === me.id && next) run('UPDATE chats SET owner=? WHERE id=?', next, c.id);
    push(me.id, { t: 'refresh' });
    broadcast(c.id, { t: 'refresh' });
    return { ok: true };
  },
  block(b, me) {
    const id = +b.user;
    if (id === me.id || id <= SYSTEM) throw new Err('Нельзя заблокировать');
    if (b.on) run('INSERT OR IGNORE INTO blocks VALUES(?,?)', me.id, id);
    else run('DELETE FROM blocks WHERE user=? AND blocked=?', me.id, id);
    return { ok: true };
  },
  profile(b, me) {
    const u = get('SELECT * FROM users WHERE id=?', me.id);
    const name = b.name === undefined ? u.name : str(b.name, 64);
    if (!name) throw new Err('Введите имя');
    let username = u.username;
    if (b.username !== undefined) {
      username = str(b.username, 32).toLowerCase().replace(/^@/, '') || null;
      if (username) checkUsername(username, me.id);
    }
    const avatar = b.avatar ? saveMedia(me.id, b.avatar) : u.avatar;
    run('UPDATE users SET name=?,username=?,bio=?,avatar=? WHERE id=?', name, username, b.bio === undefined ? u.bio : str(b.bio, 140), avatar, me.id);
    return { me: userView(me.id, true) };
  },
  fragment(b, me) {
    const name = str(b.username, 32).toLowerCase().replace(/^@/, '');
    try { checkUsername(name, me.id); } catch (e) { return { free: false, reason: e.message }; }
    return { free: true, username: name };
  },
  logoutOthers(b, me) {
    run('DELETE FROM sessions WHERE user=? AND token<>?', me.id, me.token);
    for (const [res, t] of clients.get(me.id) ?? []) if (t !== me.token) res.end();
    return { ok: true };
  },
  logout(b, me, req, res) {
    run('DELETE FROM sessions WHERE token=?', me.token);
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    for (const [r, t] of clients.get(me.id) ?? []) if (t === me.token) r.end();
    return { ok: true };
  },
};

/* ---------- HTTP ---------- */
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'],
  '/sw.js': ['sw.js', 'text/javascript'], '/manifest.json': ['manifest.json', 'application/manifest+json'],
  '/icon-192.png': ['icon-192.png', 'image/png'], '/icon-512.png': ['icon-512.png', 'image/png'],
};
const reply = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
function body(req) {
  return new Promise((ok, fail) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 4.5e6) { fail(new Err('Слишком большой запрос', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(chunks).toString() || '{}') || {}); } catch { fail(new Err('Неверный запрос')); } });
    req.on('error', fail);
  });
}
const server = http.createServer(async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; frame-ancestors 'none'");
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      if (!String(req.headers['content-type']).startsWith('application/json')) throw new Err('Неверный запрос');
      const name = url.pathname.slice(5), b = await body(req);
      if (Object.hasOwn(open, name)) return reply(res, 200, await open[name](b, req, res));
      const me = session(req);
      if (!me) throw new Err('Нужно войти', 401);
      if (!Object.hasOwn(api, name)) throw new Err('Не найдено', 404);
      return reply(res, 200, await api[name](b, me, req, res));
    }
    if (url.pathname === '/events') {
      const me = session(req);
      if (!me) throw new Err('Нужно войти', 401);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
      res.write(': ok\n\n');
      if (!clients.has(me.id)) clients.set(me.id, new Map());
      clients.get(me.id).set(res, me.token);
      presence(me.id);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      res.on('close', () => {
        clearInterval(ping);
        clients.get(me.id)?.delete(res);
        if (!clients.get(me.id)?.size) { clients.delete(me.id); run('UPDATE users SET seen=? WHERE id=?', Date.now(), me.id); presence(me.id); }
      });
      return;
    }
    const media = /^\/media\/(\d+)$/.exec(url.pathname);
    if (media) {
      const me = session(req);
      if (!me) throw new Err('Нужно войти', 401);
      const id = +media[1];
      const m = get(`SELECT * FROM media WHERE id=? AND (owner=? OR id IN (SELECT avatar FROM users WHERE avatar IS NOT NULL)
        OR id IN (SELECT g.media FROM messages g JOIN members n ON n.chat=g.chat WHERE n.user=? AND g.media IS NOT NULL))`, id, me.id, me.id);
      if (!m) throw new Err('Не найдено', 404);
      res.writeHead(200, { 'Content-Type': m.mime, 'Cache-Control': 'private, max-age=86400' });
      return res.end(Buffer.from(m.data));
    }
    if (url.pathname === '/.well-known/assetlinks.json') return reply(res, 200, JSON.parse(process.env.ASSETLINKS || '[]'));
    const f = Object.hasOwn(FILES, url.pathname) && FILES[url.pathname];
    if (!f) throw new Err('Не найдено', 404);
    res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(path.join(__dirname, f[0])));
  } catch (e) {
    if (!(e instanceof Err)) console.error(e);
    if (!res.headersSent) reply(res, e.status || 500, { error: e instanceof Err ? e.message : 'Ошибка сервера' });
  }
});
server.listen(PORT, () => console.log(`Kotigram запущен на порту ${PORT}`));
