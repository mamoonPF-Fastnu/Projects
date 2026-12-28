const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let token = localStorage.getItem('longhaul-token') || '';
let player = null;
let authMode = 'login';
let leaderboardStream = null;
let hr = null;
let previousCash = null;
let previousCareer = null;

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, { ...options, headers });
  let data = {};
  try { data = await response.json(); } catch (_) {}
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function show(panel) {
  $('#accountPanel').hidden = panel !== 'account';
  $('#leaderboardPanel').hidden = panel !== 'leaderboard';
  if (panel === 'leaderboard') loadLeaderboard();
}
function updateAccount() {
  const signedIn = !!player;
  $('#accountSignedOut').hidden = signedIn;
  $('#accountSignedIn').hidden = !signedIn;
  $('#profileBtn').textContent = signedIn ? `Driver: ${player.username}` : 'Driver profile';
  if (signedIn) {
    $('#accountName').textContent = player.username;
    $('#accountDeliveries').textContent = Number(player.deliveries || 0).toLocaleString();
    $('#accountEarned').textContent = `$${Number(player.earned || 0).toLocaleString()}`;
  }
}
async function loadProfile() {
  if (!token) return updateAccount();
  try { player = (await api('/api/me')).player; updateAccount(); }
  catch (_) { token = ''; player = null; localStorage.removeItem('longhaul-token'); updateAccount(); }
}
function renderRows(rows) {
  const target = $('#leaderboardRows');
  target.replaceChildren();
  if (!rows.length) { target.textContent = 'No drivers on the board yet. Create an account and complete a delivery.'; return; }
  for (const [index, row] of rows.entries()) {
    const line = document.createElement('div'); line.className = 'account-leader-row';
    const rank = document.createElement('b'); rank.textContent = String(index + 1).padStart(2, '0');
    const name = document.createElement('span'); name.textContent = row.username;
    const status = document.createElement('span'); status.className = row.status === 'online' ? 'account-online' : ''; status.textContent = row.status === 'online' ? 'ON ROAD' : 'OFFLINE';
    const deliveries = document.createElement('span'); deliveries.textContent = `${Number(row.deliveries || 0)} deliveries`;
    const earned = document.createElement('strong'); earned.textContent = `$${Number(row.earned || 0).toLocaleString()}`;
    line.append(rank, name, status, deliveries, earned); target.append(line);
  }
}
async function loadLeaderboard() {
  try {
    const result = await api('/api/leaderboard'); renderRows(result.players || []);
    $('#leaderboardStatus').textContent = 'LIVE · SAME GAME SERVER';
    if (!leaderboardStream) {
      leaderboardStream = new EventSource('/api/leaderboard/stream');
      leaderboardStream.addEventListener('leaderboard', event => {
        try { renderRows(JSON.parse(event.data).players || []); $('#leaderboardStatus').textContent = 'LIVE · SAME GAME SERVER'; } catch (_) {}
      });
      leaderboardStream.onerror = () => { $('#leaderboardStatus').textContent = 'RECONNECTING…'; };
    }
  } catch (_) {
    $('#leaderboardStatus').textContent = 'SERVER OFFLINE';
    $('#leaderboardRows').textContent = 'Start the game server to connect to the live board.';
  }
}

$('#profileBtn').addEventListener('click', () => show('account'));
$('#leaderboardBtn').addEventListener('click', () => show('leaderboard'));
$$('[data-close-account]').forEach(button => button.addEventListener('click', () => show('')));
$$('[data-close-leaderboard]').forEach(button => button.addEventListener('click', () => show('')));
$$('[data-auth-tab]').forEach(button => button.addEventListener('click', () => {
  authMode = button.dataset.authTab;
  $$('[data-auth-tab]').forEach(tab => tab.classList.toggle('on', tab === button));
  $('#authSubmit').textContent = authMode === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT';
  $('#authMessage').textContent = '';
}));
$('#authForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  $('#authMessage').textContent = authMode === 'login' ? 'Signing in…' : 'Creating profile…';
  try {
    const result = await api(`/api/auth/${authMode}`, { method: 'POST', body: JSON.stringify({ username: form.get('username'), password: form.get('password') }) });
    token = result.token; player = result.player; localStorage.setItem('longhaul-token', token); updateAccount();
    if (hr?.save) { previousCash = Number(hr.save.cash || 0); previousCareer = Number(hr.save.career || 0); }
    $('#authMessage').textContent = '';
    loadLeaderboard();
  } catch (error) { $('#authMessage').textContent = error.message; }
});
$('#signOutBtn').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch (_) {}
  token = ''; player = null; localStorage.removeItem('longhaul-token'); updateAccount();
});
$('#deleteAccountBtn').addEventListener('click', async () => {
  if (!confirm('Permanently delete your account and leaderboard record? This cannot be undone.')) return;
  try { await api('/api/account', { method: 'DELETE' }); token = ''; player = null; localStorage.removeItem('longhaul-token'); updateAccount(); loadLeaderboard(); }
  catch (error) { $('#accountName').textContent = error.message; }
});

loadProfile();
const waitForGame = () => { if (window.HR) { hr = window.HR; previousCash = Number(hr.save?.cash || 0); previousCareer = Number(hr.save?.career || 0); return; } setTimeout(waitForGame, 100); };
waitForGame();
setInterval(() => {
  if (token) api('/api/heartbeat', { method: 'POST', body: '{}' }).catch(() => {});
}, 20000);
setInterval(async () => {
  if (!hr || !player || !hr.save) return;
  const cash = Number(hr.save.cash || 0), career = Number(hr.save.career || 0);
  if (previousCash === null || previousCareer === null) { previousCash = cash; previousCareer = career; return; }
  const earned = Math.max(0, Math.floor(cash - previousCash));
  const deliveries = Math.max(0, Math.floor(career - previousCareer));
  previousCash = cash; previousCareer = career;
  if (earned || deliveries) {
    try { player = (await api('/api/score', { method: 'POST', body: JSON.stringify({ earned, deliveries }) })).player; updateAccount(); }
    catch (_) {}
  }
}, 2500);
