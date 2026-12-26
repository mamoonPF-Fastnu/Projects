<h1>HIGHWAY RIDER GAME</h1>
<em><b>An inspiration from a typical browser game brought to reality.</b></em>

## Run the game with accounts and the live leaderboard

The game now includes a SQLite-backed Node.js server. It stores each player's username, a one-way scrypt password hash, best score, and online/offline presence.

1. Install Node.js 22.13 or newer.
2. From this folder, run `npm start`.
3. Open <http://localhost:3000> in the browser.

When this repository is opened in VS Code, the `Highway Rider: start backend` task runs automatically on folder open. If VS Code asks whether to allow automatic tasks, choose **Allow**. You can still run `npm start` manually from the `Highway Rider Game` folder.

Opening `http://localhost:3000` is recommended. The HTML also detects `file://` and VS Code Live Server pages and routes their API requests to the backend on port 3000, as long as `npm start` is already running. The SQLite database is created automatically at `data/highway-rider.sqlite` and is ignored by Git.

### Included API

- `POST /api/auth/register` and `POST /api/auth/login` create a session and mark the player online.
- `POST /api/heartbeat` keeps an active player online; players without a heartbeat for 45 seconds become offline.
- `POST /api/auth/logout` ends the session and marks the player offline when no other session remains.
- `DELETE /api/account` permanently deletes the signed-in player's account, sessions, and leaderboard score.
- `POST /api/score` stores the highest score submitted by the signed-in player.
- `GET /api/leaderboard` returns every player ordered by score.
- `GET /api/leaderboard/stream` sends real-time leaderboard and presence changes using Server-Sent Events.

Run the backend checks with `npm test`.
