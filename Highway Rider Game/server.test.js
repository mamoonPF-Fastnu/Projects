'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createServer } = require('./server');

let app;
let baseUrl;
let tempDir;
let firstToken;
let scoreToken;

function requestJson(url, options) {
    return fetch(`${baseUrl}${url}`, options).then(async response => ({
        status: response.status,
        body: await response.json()
    }));
}

test.before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'highway-rider-test-'));
    app = createServer({ dbFile: path.join(tempDir, 'players.sqlite') });
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${app.server.address().port}`;
});

test.after(async () => {
    await new Promise(resolve => app.server.close(resolve));
    app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('registers a player with a hashed password and an online status', async () => {
    const response = await requestJson('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'RiderOne', password: 'safe-password-1' })
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.player.username, 'RiderOne');
    assert.equal(response.body.player.status, 'online');
    assert.equal(typeof response.body.token, 'string');
    firstToken = response.body.token;
    assert.equal(Object.hasOwn(response.body.player, 'password_hash'), false);
    assert.equal(app.db.prepare('SELECT password_hash FROM players WHERE username = ?').get('RiderOne').password_hash.startsWith('scrypt$'), true);
});

test('rejects duplicate usernames and invalid credentials', async () => {
    const duplicate = await requestJson('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'riderone', password: 'another-safe-password' })
    });
    assert.equal(duplicate.status, 409);

    const invalid = await requestJson('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'RiderOne', password: 'wrong-password' })
    });
    assert.equal(invalid.status, 401);
});

test('updates the leaderboard with the best submitted score', async () => {
    const login = await requestJson('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'RiderOne', password: 'safe-password-1' })
    });
    scoreToken = login.body.token;
    const auth = { Authorization: `Bearer ${login.body.token}`, 'Content-Type': 'application/json' };

    const score = await requestJson('/api/score', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ score: 4200 })
    });
    assert.equal(score.status, 200);
    assert.equal(score.body.player.score, 4200);

    const lowerScore = await requestJson('/api/score', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ score: 100 })
    });
    assert.equal(lowerScore.body.player.score, 4200);

    const leaderboard = await requestJson('/api/leaderboard');
    assert.equal(leaderboard.status, 200);
    assert.deepEqual(leaderboard.body.players.map(player => [player.rank, player.username, player.score]), [[1, 'RiderOne', 4200]]);
});

test('streams leaderboard changes to connected clients', async () => {
    const stream = await fetch(`${baseUrl}/api/leaderboard/stream`);
    assert.equal(stream.status, 200);
    assert.equal(stream.headers.get('content-type').startsWith('text/event-stream'), true);
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    await reader.read();

    await requestJson('/api/score', {
        method: 'POST',
        headers: { Authorization: `Bearer ${scoreToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ score: 4300 })
    });

    let received = '';
    for (let attempt = 0; attempt < 4 && !received.includes('"score":4300'); attempt++) {
        const chunk = await reader.read();
        if (chunk.done) break;
        received += decoder.decode(chunk.value, { stream: true });
    }
    await reader.cancel();
    assert.match(received, /"score":4300/);
});

test('logout marks a player offline', async () => {
    const login = await requestJson('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'RiderOne', password: 'safe-password-1' })
    });
    const logout = await requestJson('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${login.body.token}` }
    });
    assert.equal(logout.status, 200);

    await requestJson('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${firstToken}` }
    });
    await requestJson('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${scoreToken}` }
    });

    const leaderboard = await requestJson('/api/leaderboard');
    assert.equal(leaderboard.body.players[0].status, 'offline');
});
