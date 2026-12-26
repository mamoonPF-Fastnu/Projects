'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = __dirname;
const GAME_FILE = path.join(ROOT_DIR, 'Source Code', 'Highway_Rider.html');
const DEFAULT_DB_FILE = process.env.DATABASE_PATH || path.join(ROOT_DIR, 'data', 'highway-rider.sqlite');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ONLINE_WINDOW_MS = 45 * 1000;
const MAX_BODY_BYTES = 64 * 1024;
const PASSWORD_KEY_BYTES = 64;
const PASSWORD_SCRYPT = { N: 16_384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 };

function createServer({ dbFile = DEFAULT_DB_FILE, gameFile = GAME_FILE, serveGame = process.env.SERVE_GAME !== 'false' } = {}) {
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
    const db = new DatabaseSync(dbFile);
    db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL COLLATE NOCASE UNIQUE,
            password_hash TEXT NOT NULL,
            score INTEGER NOT NULL DEFAULT 0 CHECK (score >= 0),
            status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('offline', 'online')),
            created_at INTEGER NOT NULL,
            last_seen INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL UNIQUE,
            expires_at INTEGER NOT NULL,
            last_seen INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS sessions_player_id_idx ON sessions(player_id);
        CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
        CREATE INDEX IF NOT EXISTS players_leaderboard_idx ON players(score DESC, username COLLATE NOCASE ASC);
    `);

    const sseClients = new Set();

    function now() {
        return Date.now();
    }

    function playerView(player) {
        if (!player) return null;
        return {
            id: Number(player.id),
            username: player.username,
            score: Number(player.score),
            status: player.status,
            createdAt: new Date(Number(player.created_at)).toISOString(),
            lastSeen: new Date(Number(player.last_seen)).toISOString()
        };
    }

    function leaderboardRows() {
        return db.prepare(`
            SELECT id, username, score, status, created_at, last_seen
            FROM players
            ORDER BY score DESC, username COLLATE NOCASE ASC
        `).all().map((player, index) => ({
            rank: index + 1,
            ...playerView(player)
        }));
    }

    function sendSse(event, data) {
        const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        for (const client of sseClients) {
            try {
                client.write(message);
            } catch (_) {
                sseClients.delete(client);
            }
        }
    }

    function publishLeaderboard() {
        sendSse('leaderboard', {
            players: leaderboardRows(),
            updatedAt: new Date(now()).toISOString()
        });
    }

    function syncStalePresence() {
        const cutoff = now() - ONLINE_WINDOW_MS;
        const result = db.prepare(`
            UPDATE players
            SET status = 'offline'
            WHERE status = 'online' AND last_seen <= ?
        `).run(cutoff);
        return Number(result.changes) > 0;
    }

    function publishIfPresenceChanged() {
        if (syncStalePresence()) publishLeaderboard();
    }

    function touchPlayer(playerId) {
        const timestamp = now();
        const player = db.prepare('SELECT status FROM players WHERE id = ?').get(playerId);
        if (!player) return null;
        const becameOnline = player.status !== 'online';
        db.prepare(`
            UPDATE players
            SET status = 'online', last_seen = ?
            WHERE id = ?
        `).run(timestamp, playerId);
        if (becameOnline) publishLeaderboard();
        return db.prepare('SELECT * FROM players WHERE id = ?').get(playerId);
    }

    function hashToken(token) {
        return crypto.createHash('sha256').update(token).digest('hex');
    }

    function createPasswordHash(password) {
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = crypto.scryptSync(password, salt, PASSWORD_KEY_BYTES, PASSWORD_SCRYPT).toString('hex');
        return `scrypt$${PASSWORD_SCRYPT.N}$${PASSWORD_SCRYPT.r}$${PASSWORD_SCRYPT.p}$${salt}$${hash}`;
    }

    function verifyPassword(password, encoded) {
        const parts = String(encoded).split('$');
        if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
        const [, n, r, p, salt, expectedHex] = parts;
        if (!/^\d+$/.test(n) || !/^\d+$/.test(r) || !/^\d+$/.test(p) || !/^[a-f0-9]+$/i.test(expectedHex)) return false;
        try {
            const actual = crypto.scryptSync(password, salt, expectedHex.length / 2, {
                N: Number(n),
                r: Number(r),
                p: Number(p),
                maxmem: 32 * 1024 * 1024
            });
            const expected = Buffer.from(expectedHex, 'hex');
            return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
        } catch (_) {
            return false;
        }
    }

    function issueSession(playerId) {
        const token = crypto.randomBytes(32).toString('hex');
        const timestamp = now();
        db.prepare(`
            INSERT INTO sessions (player_id, token_hash, expires_at, last_seen)
            VALUES (?, ?, ?, ?)
        `).run(playerId, hashToken(token), timestamp + SESSION_TTL_MS, timestamp);
        touchPlayer(playerId);
        return token;
    }

    function tokenFromRequest(req) {
        const header = req.headers.authorization || '';
        const match = /^Bearer\s+(.+)$/i.exec(header);
        return match ? match[1].trim() : '';
    }

    function authenticatedPlayer(req) {
        const token = tokenFromRequest(req);
        if (!token) return null;
        const timestamp = now();
        const session = db.prepare(`
            SELECT p.*
            FROM sessions s
            JOIN players p ON p.id = s.player_id
            WHERE s.token_hash = ? AND s.expires_at > ?
        `).get(hashToken(token), timestamp);
        if (!session) return null;
        db.prepare(`
            UPDATE sessions
            SET last_seen = ?, expires_at = ?
            WHERE token_hash = ?
        `).run(timestamp, timestamp + SESSION_TTL_MS, hashToken(token));
        return touchPlayer(session.id);
    }

    function markOfflineIfNoLiveSessions(playerId) {
        const timestamp = now();
        db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(timestamp);
        const activeSession = db.prepare(`
            SELECT 1 FROM sessions WHERE player_id = ? AND expires_at > ? LIMIT 1
        `).get(playerId, timestamp);
        if (!activeSession) {
            const changed = db.prepare(`
                UPDATE players SET status = 'offline', last_seen = ?
                WHERE id = ? AND status <> 'offline'
            `).run(timestamp, playerId);
            if (Number(changed.changes) > 0) publishLeaderboard();
        }
    }

    function readJson(req) {
        return new Promise((resolve, reject) => {
            let body = '';
            let size = 0;
            req.setEncoding('utf8');
            req.on('data', chunk => {
                size += Buffer.byteLength(chunk);
                if (size > MAX_BODY_BYTES) {
                    reject(Object.assign(new Error('Request body is too large'), { statusCode: 413 }));
                    req.destroy();
                    return;
                }
                body += chunk;
            });
            req.on('end', () => {
                if (!body) return resolve({});
                try {
                    resolve(JSON.parse(body));
                } catch (_) {
                    reject(Object.assign(new Error('Request body must be valid JSON'), { statusCode: 400 }));
                }
            });
            req.on('error', reject);
        });
    }

    function writeJson(res, statusCode, payload) {
        res.writeHead(statusCode, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
        });
        res.end(JSON.stringify(payload));
    }

    function writeError(res, statusCode, message) {
        writeJson(res, statusCode, { error: message });
    }

    function setCorsHeaders(req, res) {
        const origin = req.headers.origin;
        const defaultOrigins = [
            'http://localhost:3000', 'http://127.0.0.1:3000',
            'http://localhost:5500', 'http://127.0.0.1:5500',
            'http://localhost:8080', 'http://127.0.0.1:8080'
        ];
        const allowedOrigins = (process.env.CORS_ORIGIN || defaultOrigins.join(','))
            .split(',').map(value => value.trim()).filter(Boolean);
        if (origin && allowedOrigins.includes(origin)) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Vary', 'Origin');
        }
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    }

    async function handleApi(req, res, url) {
        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return true;
        }

        if (url.pathname === '/api/health' && req.method === 'GET') {
            writeJson(res, 200, { ok: true });
            return true;
        }

        if (url.pathname === '/api/auth/register' && req.method === 'POST') {
            const payload = await readJson(req);
            const username = typeof payload.username === 'string' ? payload.username.trim() : '';
            const password = typeof payload.password === 'string' ? payload.password : '';
            if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
                writeError(res, 400, 'Username must be 3-20 letters, numbers, or underscores.');
                return true;
            }
            if (password.length < 8 || password.length > 128) {
                writeError(res, 400, 'Password must be 8-128 characters.');
                return true;
            }
            const timestamp = now();
            try {
                const result = db.prepare(`
                    INSERT INTO players (username, password_hash, score, status, created_at, last_seen)
                    VALUES (?, ?, 0, 'online', ?, ?)
                `).run(username, createPasswordHash(password), timestamp, timestamp);
                const playerId = Number(result.lastInsertRowid);
                const token = issueSession(playerId);
                publishLeaderboard();
                writeJson(res, 201, {
                    player: playerView(db.prepare('SELECT * FROM players WHERE id = ?').get(playerId)),
                    token
                });
            } catch (error) {
                if (String(error.message).includes('UNIQUE')) {
                    writeError(res, 409, 'That username is already registered.');
                } else {
                    throw error;
                }
            }
            return true;
        }

        if (url.pathname === '/api/auth/login' && req.method === 'POST') {
            const payload = await readJson(req);
            const username = typeof payload.username === 'string' ? payload.username.trim() : '';
            const password = typeof payload.password === 'string' ? payload.password : '';
            const player = db.prepare('SELECT * FROM players WHERE username = ?').get(username);
            if (!player || !verifyPassword(password, player.password_hash)) {
                writeError(res, 401, 'Invalid username or password.');
                return true;
            }
            const token = issueSession(player.id);
            publishLeaderboard();
            writeJson(res, 200, {
                player: playerView(db.prepare('SELECT * FROM players WHERE id = ?').get(player.id)),
                token
            });
            return true;
        }

        if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
            const token = tokenFromRequest(req);
            const session = token ? db.prepare('SELECT player_id FROM sessions WHERE token_hash = ?').get(hashToken(token)) : null;
            if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
            if (session) markOfflineIfNoLiveSessions(session.player_id);
            writeJson(res, 200, { ok: true });
            return true;
        }

        if (url.pathname === '/api/account' && req.method === 'DELETE') {
            const player = authenticatedPlayer(req);
            if (!player) {
                writeError(res, 401, 'Sign in required.');
                return true;
            }
            const result = db.prepare('DELETE FROM players WHERE id = ?').run(player.id);
            if (Number(result.changes) > 0) publishLeaderboard();
            writeJson(res, 200, { ok: true });
            return true;
        }

        if (url.pathname === '/api/me' && req.method === 'GET') {
            const player = authenticatedPlayer(req);
            if (!player) {
                writeError(res, 401, 'Sign in required.');
                return true;
            }
            writeJson(res, 200, { player: playerView(player) });
            return true;
        }

        if (url.pathname === '/api/heartbeat' && req.method === 'POST') {
            const player = authenticatedPlayer(req);
            if (!player) {
                writeError(res, 401, 'Sign in required.');
                return true;
            }
            writeJson(res, 200, { player: playerView(player) });
            return true;
        }

        if (url.pathname === '/api/score' && req.method === 'POST') {
            const player = authenticatedPlayer(req);
            if (!player) {
                writeError(res, 401, 'Sign in required.');
                return true;
            }
            const payload = await readJson(req);
            const score = Number(payload.score);
            if (!Number.isSafeInteger(score) || score < 0 || score > 2_000_000_000) {
                writeError(res, 400, 'Score must be a whole number between 0 and 2,000,000,000.');
                return true;
            }
            const result = db.prepare(`
                UPDATE players SET score = MAX(score, ?), last_seen = ?, status = 'online'
                WHERE id = ?
            `).run(score, now(), player.id);
            if (Number(result.changes) > 0) publishLeaderboard();
            writeJson(res, 200, {
                player: playerView(db.prepare('SELECT * FROM players WHERE id = ?').get(player.id))
            });
            return true;
        }

        if (url.pathname === '/api/leaderboard' && req.method === 'GET') {
            publishIfPresenceChanged();
            writeJson(res, 200, {
                players: leaderboardRows(),
                updatedAt: new Date(now()).toISOString()
            });
            return true;
        }

        if (url.pathname === '/api/leaderboard/stream' && req.method === 'GET') {
            publishIfPresenceChanged();
            res.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-store',
                'Connection': 'keep-alive',
                'X-Accel-Buffering': 'no'
            });
            sseClients.add(res);
            res.write(': connected\n\n');
            res.write(`event: leaderboard\ndata: ${JSON.stringify({ players: leaderboardRows(), updatedAt: new Date(now()).toISOString() })}\n\n`);
            req.on('close', () => sseClients.delete(res));
            return true;
        }

        return false;
    }

    const server = http.createServer(async (req, res) => {
        setCorsHeaders(req, res);
        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        try {
            if (url.pathname.startsWith('/api/')) {
                const handled = await handleApi(req, res, url);
                if (!handled) writeError(res, 404, 'API route not found.');
                return;
            }

            if (req.method !== 'GET' && req.method !== 'HEAD') {
                writeError(res, 405, 'Method not allowed.');
                return;
            }
            if (!serveGame) {
                writeError(res, 404, 'The game frontend is hosted separately.');
                return;
            }
            if (url.pathname !== '/') {
                writeError(res, 404, 'Not found.');
                return;
            }
            const html = fs.readFileSync(gameFile);
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-cache'
            });
            if (req.method === 'GET') res.end(html);
            else res.end();
        } catch (error) {
            if (!res.headersSent) writeError(res, error.statusCode || 500, error.statusCode ? error.message : 'Internal server error.');
            else res.destroy();
        }
    });

    const presenceTimer = setInterval(() => publishIfPresenceChanged(), 10_000);
    presenceTimer.unref();
    const keepAliveTimer = setInterval(() => {
        for (const client of sseClients) {
            try { client.write(`: keepalive ${now()}\n\n`); } catch (_) { sseClients.delete(client); }
        }
    }, 25_000);
    keepAliveTimer.unref();

    function close() {
        clearInterval(presenceTimer);
        clearInterval(keepAliveTimer);
        for (const client of sseClients) client.end();
        sseClients.clear();
        db.close();
    }

    return { server, db, close };
}

if (require.main === module) {
    const port = Number(process.env.PORT) || 3000;
    const app = createServer();
    app.server.listen(port, '0.0.0.0', () => {
        console.log(`Highway Rider server listening on http://localhost:${port}`);
        console.log('SQLite database:', DEFAULT_DB_FILE);
    });
    process.on('SIGINT', () => { app.close(); process.exit(0); });
    process.on('SIGTERM', () => { app.close(); process.exit(0); });
}

module.exports = { createServer };
