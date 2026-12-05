# Lazer

A desktop browser laser-tag game set in the Switchyard arena for **2–8 players**, plus solo practice. Rust/Wasm handles the fixed-step movement, collision, hit detection, team assignment and scoring. Three.js submits instanced geometry to WebGPU or WebGL 2. The HUD shows which backend is active; append `?webgl` to force WebGL 2 for comparison.

## Try it locally

Requirements: Rust with `rustup`, `wasm-pack`, and Node.js/npm.

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run serve
```

Open <http://127.0.0.1:8080/> and click **Dojo** for solo practice. The first target is directly ahead. **WASD** walks, **Shift + W** sprints forward, **Space** jumps, **left mouse** tags, and hold **right mouse** to raise the tagger and look through its 2× optic, then release to lower it. Scoping slows movement and overrides sprint. **Enter** opens or sends chat; **Esc** releases the mouse and opens the return-to-lobby menu. If you switch tabs or windows, click the arena to resume. Chat is match-wide, team-colored, and disappears after a few seconds unless reopened.

Each shot makes a laser sound and starts a 500 ms cooldown. The bottom-center bar fills from gray to white when the tagger is ready again.

The bright helmet and chest armor are the scoring zones. Legs do not score, friendly fire is disabled, and the top-right radar shows only you and your teammates. Multiplayer matches are first to ten. Switchyard is a 160×104-unit map with sheltered spawns, staggered cover, an elevated gantry, and a low tunnel. The Dojo stays compact. When tagged, players respawn at their original team spawn position. The Blue and Red point tallies are at the top center. The lobby requires a display name. The live K/D table below the minimap ranks players by kills (most first), then deaths (fewest first). The host shuffles teams before each match and flips a coin for the extra player in an odd-sized match.

## Play with friends

Choose **New Game**, enter your name, then share the invite link or its 8-character code. Friends can open the link or enter the code under **Join Game**. The link fills in the code and prompts guests to enter or confirm their name before joining. Names must be unique within the lobby, ignoring capitalization and spacing differences. The host can **Start Game** at any time. Only already-connected players are included, and late joiners see **Invalid code**. Guests click the arena to aim.

Localhost links only work on your own machine. For friends on other devices, publish the game to an HTTPS site.

Keep the host tab visible while playing; its browser runs the match. Leaving ends the match for everyone. There is no database or TURN relay. The signaling service only holds active lobbies in memory and relays WebRTC setup messages. Some NAT/firewall combinations won't connect with STUN alone. Share links and codes privately.

## Publish on GitHub Pages

Push this directory as the root of a repository on `main` and set **Settings → Pages → Source** to **GitHub Actions**. The included workflow builds and deploys `dist/`. To embed it in an existing site instead, copy the contents of `dist/` into a subdirectory served by that site. No CDN assets are required at runtime.

For multiplayer on Pages, deploy `serve.mjs` separately as a Node service behind HTTPS with WebSocket upgrades enabled. For example, run it with `HOST=0.0.0.0` and `LAZER_ALLOWED_ORIGINS=https://YOUR-USER.github.io` (origin only, no repository path or trailing slash). Set the Pages repository Actions variable `LAZER_SIGNAL_URL` to `wss://YOUR-SIGNAL-HOST/signal` and redeploy. The WebSocket service does not need the built assets when Pages hosts them. Without a signaling service, the static site still runs the Dojo, but multiplayer is unavailable.

`cargo test --locked` checks team balancing, arena stairs, cover, hit zones, and friendly fire.
