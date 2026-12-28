# Long Haul — Truck Simulator

A full-screen 3D truck-driving game built from the Highway Rider project you shared, with that game's vehicle rendering, garage, graphics panel, traffic, route maps, weather, and driving modes adapted for trucks.

## Run locally

1. Install Node.js 22.13 or newer.
2. From PowerShell in this folder, run:

   ```powershell
   npm.cmd install
   npm.cmd start
   ```

   Or launch `start.cmd` (it installs the dependency on first use).
3. Open <http://localhost:3001>.

The game ships with its vehicle, environment, texture, and font assets; it does not need a runtime asset CDN. Driver profiles and leaderboard data live in `data/long-haul.sqlite`.

## Features

- Two selectable truck rigs: a box hauler and an 8x4 tipper, with tuned truck physics, garage upgrades, paint, and progression.
- Three maps, day/sunset/night, clear/rain/fog, traffic, cockpit/chase cameras, automatic/manual transmission, and graphics presets from Low through Ultra.
- Delivery career, endless haul, time trial, and free-roam modes.
- Driver registration, login, logout, account deletion, and a live leaderboard shared by players connected to the same server.

The copied 3D models, textures, skies, and fonts are credited in [assets/credits.txt](./assets/credits.txt).

## Render

The root `render.yaml` includes this app as a separate Render web service with persistent SQLite storage. That configuration uses paid compute and a 1 GB disk; deploying it creates recurring charges. It is not live until the repository Blueprint is connected and applied.

This is still a prototype rather than a complete commercial simulator: its truck models are the available box and tipper rigs, and the reference engine's route challenges are adapted as freight-haul career missions.
