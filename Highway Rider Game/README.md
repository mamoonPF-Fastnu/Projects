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

## Separate cloud hosting (Render)

`../render.yaml` describes two independent services: a static game site and an API-only Node.js backend. The static build writes the backend's public URL into `dist/config.js`, and the API stores SQLite at `/var/data/highway-rider.sqlite` on a persistent disk.

To deploy, connect the parent `CODES---PYTHON` Git repository to Render and create a Blueprint from its `render.yaml`. The API is configured on a paid, always-on compute plan with a 1 GB persistent disk; Render's free web services cannot attach persistent disks and spin down when idle. Review Render's current pricing before creating the Blueprint. If Render assigns the frontend a different URL than `https://highway-rider-game.onrender.com`, update the API's `CORS_ORIGIN` to that exact frontend origin and redeploy the API.

The cloud database starts empty. Accounts stored in the local `data/highway-rider.sqlite` file are not copied automatically; create/register the account on the hosted game unless you separately migrate that database.
