'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3001);
const DB_FILE = process.env.DATABASE_PATH || path.join(ROOT, 'data', 'long-haul.sqlite');
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const ONLINE_MS = 45 * 1000;
const MAX_BODY = 12 * 1024;
const PASSWORD_BYTES = 64;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 };

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS drivers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    earned INTEGER NOT NULL DEFAULT 0 CHECK(earned >= 0),
    deliveries INTEGER NOT NULL DEFAULT 0 CHECK(deliveries >= 0),
    status TEXT NOT NULL DEFAULT 'offline' CHECK(status IN ('online','offline')),
    created_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_driver_idx ON sessions(driver_id);
  CREATE INDEX IF NOT EXISTS drivers_leaderboard_idx ON drivers(earned DESC, deliveries DESC, username COLLATE NOCASE ASC);
`);
const clients = new Set();
const server = http.createServer((req, res) => { route(req, res).catch(error => { if (!res.headersSent) json(res, error.statusCode || 500, { error: error.statusCode ? error.message : 'Something went wrong. Please try again.' }); else res.end(); }); });

function json(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); }
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function hashPassword(password) { const salt = crypto.randomBytes(16).toString('hex'); const hash = crypto.scryptSync(password, salt, PASSWORD_BYTES, SCRYPT).toString('hex'); return `scrypt$${salt}$${hash}`; }
function verifyPassword(password, encoded) { const [, salt, expectedHex] = String(encoded).split('$'); if (!salt || !/^[a-f0-9]{128}$/i.test(expectedHex || '')) return false; const actual = crypto.scryptSync(password, salt, PASSWORD_BYTES, SCRYPT); const expected = Buffer.from(expectedHex, 'hex'); return crypto.timingSafeEqual(actual, expected); }
function playerView(row) { return row ? { id: Number(row.id), username: row.username, earned: Number(row.earned), deliveries: Number(row.deliveries), status: row.status } : null; }
function leaderboard() { db.prepare("UPDATE drivers SET status='offline' WHERE status='online' AND last_seen < ?").run(Date.now() - ONLINE_MS); return db.prepare('SELECT id, username, earned, deliveries, status FROM drivers ORDER BY earned DESC, deliveries DESC, username COLLATE NOCASE ASC').all().map(playerView); }
function publish() { const data = `event: leaderboard\ndata: ${JSON.stringify({ players: leaderboard(), updatedAt: new Date().toISOString() })}\n\n`; for (const res of clients) { try { res.write(data); } catch (_) { clients.delete(res); } } }
function tokenFor(req) { const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || ''); return match ? match[1].trim() : ''; }
function getDriver(req) {
  const token = tokenFor(req); if (!token) return null; const hash = hashToken(token); const now = Date.now();
  const row = db.prepare('SELECT d.* FROM sessions s JOIN drivers d ON d.id=s.driver_id WHERE s.token_hash=? AND s.expires_at>?').get(hash, now);
  if (!row) return null;
  db.prepare('UPDATE sessions SET last_seen=?, expires_at=? WHERE token_hash=?').run(now, now + SESSION_MS, hash);
  db.prepare("UPDATE drivers SET status='online', last_seen=? WHERE id=?").run(now, row.id);
  return db.prepare('SELECT * FROM drivers WHERE id=?').get(row.id);
}
function requireDriver(req) { const row = getDriver(req); if (!row) throw Object.assign(new Error('Sign in to your driver account first.'), { statusCode: 401 }); return row; }
function issueSession(id) { const token = crypto.randomBytes(32).toString('hex'); const now = Date.now(); db.prepare('INSERT INTO sessions(driver_id,token_hash,expires_at,last_seen) VALUES(?,?,?,?)').run(id, hashToken(token), now + SESSION_MS, now); db.prepare("UPDATE drivers SET status='online',last_seen=? WHERE id=?").run(now,id); return token; }
function readJson(req) { return new Promise((resolve,reject)=>{ let body='';let size=0;req.setEncoding('utf8');req.on('data',chunk=>{size+=Buffer.byteLength(chunk);if(size>MAX_BODY){reject(Object.assign(new Error('Request body is too large.'),{statusCode:413}));req.destroy();return;}body+=chunk;});req.on('end',()=>{try{resolve(body?JSON.parse(body):{});}catch(_){reject(Object.assign(new Error('Request body must be valid JSON.'),{statusCode:400}));}});req.on('error',reject);}); }
function validateCredentials(body) { const username=String(body.username||'').trim();const password=String(body.password||'');if(!/^[A-Za-z0-9_]{3,20}$/.test(username))throw Object.assign(new Error('Driver name must be 3–20 letters, numbers, or underscores.'),{statusCode:400});if(password.length<8||password.length>128)throw Object.assign(new Error('Password must be 8–128 characters.'),{statusCode:400});return {username,password}; }
async function route(req,res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'GET' && url.pathname === '/api/health') { db.prepare('SELECT 1').get(); return json(res,200,{ok:true}); }
  if (req.method === 'GET' && url.pathname === '/api/leaderboard') return json(res,200,{players:leaderboard()});
  if (req.method === 'GET' && url.pathname === '/api/leaderboard/stream') { res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive','X-Accel-Buffering':'no'});clients.add(res);res.write(`event: leaderboard\ndata: ${JSON.stringify({players:leaderboard(),updatedAt:new Date().toISOString()})}\n\n`);req.on('close',()=>clients.delete(res));return; }
  if (req.method === 'POST' && (url.pathname === '/api/auth/register'||url.pathname === '/api/auth/login')) {
    const {username,password}=validateCredentials(await readJson(req));let driver;
    if(url.pathname.endsWith('/register')){try{const now=Date.now();const insert=db.prepare('INSERT INTO drivers(username,password_hash,created_at,last_seen) VALUES(?,?,?,?)').run(username,hashPassword(password),now,now);driver=db.prepare('SELECT * FROM drivers WHERE id=?').get(insert.lastInsertRowid);}catch(error){if(String(error.message).includes('UNIQUE'))throw Object.assign(new Error('That driver name is already taken.'),{statusCode:409});throw error;}}
    else {driver=db.prepare('SELECT * FROM drivers WHERE username=?').get(username);if(!driver||!verifyPassword(password,driver.password_hash))throw Object.assign(new Error('Driver name or password is incorrect.'),{statusCode:401});}
    const token=issueSession(driver.id);publish();return json(res,200,{token,player:playerView(db.prepare('SELECT * FROM drivers WHERE id=?').get(driver.id))});
  }
  if (req.method === 'GET' && url.pathname === '/api/me') { const driver=requireDriver(req);return json(res,200,{player:playerView(driver)}); }
  if (req.method === 'POST' && url.pathname === '/api/heartbeat') { const driver=requireDriver(req);publish();return json(res,200,{player:playerView(driver)}); }
  if (req.method === 'POST' && url.pathname === '/api/auth/logout') { const token=tokenFor(req);if(token){const row=db.prepare('SELECT driver_id FROM sessions WHERE token_hash=?').get(hashToken(token));db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));if(row){const active=db.prepare('SELECT 1 FROM sessions WHERE driver_id=? AND expires_at>? LIMIT 1').get(row.driver_id,Date.now());if(!active)db.prepare("UPDATE drivers SET status='offline' WHERE id=?").run(row.driver_id);publish();}}return json(res,200,{ok:true}); }
  if (req.method === 'POST' && url.pathname === '/api/score') { const driver=requireDriver(req);const body=await readJson(req);const earned=Number(body.earned);const deliveries=Number(body.deliveries);if(!Number.isSafeInteger(earned)||earned<0||earned>1000000||!Number.isSafeInteger(deliveries)||deliveries<0||deliveries>100)throw Object.assign(new Error('Invalid delivery record.'),{statusCode:400});db.prepare('UPDATE drivers SET earned=earned+?, deliveries=deliveries+?, status=\'online\', last_seen=? WHERE id=?').run(earned,deliveries,Date.now(),driver.id);const updated=db.prepare('SELECT * FROM drivers WHERE id=?').get(driver.id);publish();return json(res,200,{player:playerView(updated)}); }
  if (req.method === 'DELETE' && url.pathname === '/api/account') {const driver=requireDriver(req);db.prepare('DELETE FROM drivers WHERE id=?').run(driver.id);publish();return json(res,200,{ok:true});}
  if (req.method !== 'GET' || url.pathname.startsWith('/api/')) return json(res,404,{error:'Not found.'});
  const decoded=decodeURIComponent(url.pathname);const requested=decoded==='/'?'/index.html':decoded;const file=path.resolve(ROOT,`.${requested}`);if(!file.startsWith(`${ROOT}${path.sep}`))return json(res,403,{error:'Forbidden.'});
  let content;try{content=await fs.promises.readFile(file);}catch(_){return json(res,404,{error:'File not found.'});}
  const type={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.glb':'model/gltf-binary','.woff2':'font/woff2'}[path.extname(file)]||'application/octet-stream';res.writeHead(200,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'});res.end(content);
}
server.listen(PORT,'0.0.0.0',()=>console.log(`Long Haul is ready at http://localhost:${PORT}`));
setInterval(()=>{const staleBefore=Date.now()-ONLINE_MS;const changed=db.prepare("UPDATE drivers SET status='offline' WHERE status='online' AND last_seen<?").run(staleBefore);if(Number(changed.changes))publish();},15000).unref();
function shutdown(){for(const client of clients)client.end();db.close();server.close(()=>process.exit(0));}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
