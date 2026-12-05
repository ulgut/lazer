<h1 align="center">Lazer</h1>

<p align="center">
  <img src="docs/lazer.png" alt="First-person view of the Lazer Dojo with the tagger, scoreboard, and minimap" width="880">
</p>

Lazer is a 3D browser laser-tag game built with Rust and WebAssembly. Practice against configurable bots in the Dojo (one by default) or play a first-to-ten team match in Switchyard. The host can add up to eight bots per team; bots are optional and don’t count as connected players. Multiplayer uses peer-to-peer WebRTC: send a friend an invite link, then open their reply in the same browser profile as your open lobby tab.

# Install

Requires Rust, `wasm-pack`, and Node.js.

```sh
git clone https://github.com/ulgut/lazer.git
cd lazer
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run serve
```

Open [localhost:8080](http://127.0.0.1:8080/). Use **Controls** to customize movement, shooting, and scoping. Bindings and mouse sensitivity are saved in your browser.

# Development

Run `cargo test --locked` to test the Rust simulation. After changing Rust or browser code, run `npm run build` and refresh the page. Add `?webgl` to test the WebGL 2 fallback.

Run `npx playwright install chromium` once, then `npm run test:e2e` to verify that the host and two guests can move and fire over WebRTC. Build first with `npm run build`. For manual testing, open the invite in a separate browser profile and open the reply back in the host profile.
