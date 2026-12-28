# Long Haul — Truck Simulator

A standalone browser-game prototype in its own folder. It uses a procedurally built Three.js scene for the road and truck, with a custom garage, driving HUD, accounts, and a live leaderboard service.

## Run locally

1. Install Node.js 22.13 or newer (the account service uses Node's built-in SQLite module).
2. Open a terminal in this folder and run (PowerShell users can use `npm.cmd` to avoid the blocked `npm.ps1` shim):

   ```powershell
   npm.cmd install
   npm.cmd start
   ```

   Or double-click `start.cmd` / run `.\start.cmd` from PowerShell; it installs the game dependency on first launch.

3. Visit <http://localhost:3001>.

Three.js, fonts, HDR skies, texture maps, vehicle models, and map thumbnails are served locally from this project. The first `npm.cmd install` needs internet access to fetch Three.js. Driver profiles and leaderboard data are stored in `data/long-haul.sqlite`; that folder is ignored by Git. The leaderboard is live between players connected to the same running server, not a public worldwide service.

## Render cloud service

The repository-root `render.yaml` now defines this app as a second Render web service, separate from Highway Rider. It serves both the game page and API, uses `/api/health` for deployment checks, and mounts a persistent disk at `/var/data` for SQLite. Render's persistent disks require paid compute; the configured `0.5c-512mb` web service starts at $7/month and a 1 GB SSD adds $0.25/month at current listed rates. Render applies Blueprint changes only after the repository's Blueprint is connected and synced/deployed. Do not deploy the Blueprint unless that recurring charge is acceptable.

## Play

- **W / ↑** accelerate; **S / ↓** brake; **A / D** or **← / →** steer.
- Start/stop the engine with the on-screen ignition control.
- **C** switches between chase and in-cab views.
- Stop the truck, then press **E** to step out. Walk with **WASD**, and press **E** near the truck to get back in.
- Accept a delivery in **Jobs**. Keep the load moving toward its destination to earn the listed cash.
- Set **Dawn / Day / Dusk / Night**, choose among three regions, or switch to **Rain / Fog** in Settings. The same screen has graphics quality, **Free Roam / Delivery / Time Trial**, cabin view, and driving assists.
- Create an account from the driver profile to save delivery totals and show up on the live board. Account deletion removes its profile and leaderboard record from the local database.

The garage includes a detailed custom long-haul tractor, two loaded truck models (box hauler and tipper), paint colors, headlight packages, cab choices, tyre packages, cleaning, and paid truck unlocks. The 3D reference assets are credited in [assets/credits.txt](./assets/credits.txt). The game also includes three scenic regions, textured asphalt and ground, HDRI skies, real traffic models, clear/rain/fog weather, graphics quality presets, free roam, delivery, and time-trial modes.

## Prototype scope

This is a playable browser simulator prototype rather than a full commercial-scale simulator. Roads remain long procedural corridors, and physics, pedestrians, multiplayer convoys, and public worldwide accounts/leaderboards are not included. Local account data stays on its game server; the Render service config can host that same service for a shared leaderboard.
