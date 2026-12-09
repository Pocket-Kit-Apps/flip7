# Flip Seven Scorekeeper

An offline scorekeeper for the card game Flip 7, including the With a Vengeance mode. It is built for a phone at the table: large buttons, a card picker, a typed total, and a scoreboard that survives a reload.

This project is provided as-is, without warranty, and is not maintained. Issues and pull requests are not monitored. You are welcome to fork it and make your own changes under the MIT license.

## What it does

- Seat players, set a target score (200 by default), and rotate the dealer.
- Score each round with a card picker or by typing a total. Bust is one tap.
- Classic mode uses number cards 0–12, ×2, plus cards, and the Flip 7 bonus.
- With a Vengeance uses number cards 0–13, ÷2, minus cards, special number cards, and take-that line edits. Brutal mode is optional.
- Keep a scoreboard, edit or undo past rounds, and see a winner when someone reaches the target.
- Remember finished games and simple stats, filterable by mode.
- Install it as a PWA. The screen can stay awake during a game.

## Your data stays on this device

Scores, names, and settings are stored in IndexedDB in a database named `flip7`. Nothing is sent to a server. There is no account and no tracking.

## Build and run locally

```bash
npm ci
npm test
npm run dev
```

Open http://127.0.0.1:4317/flip7/ . The dev server uses the Vite `base` in `vite.config.ts`.

```bash
npm run build
npm run preview
```

`npm run preview` serves the production build at http://127.0.0.1:4391/flip7/ .

## Deploy your own copy on GitHub Pages

This copy is set up for a project site whose path is `/flip7/`:

- Vite `base` is `/flip7/`
- The web app manifest `scope`, `start_url`, and `id` are `/flip7/`
- The service worker is registered at `/flip7/sw.js` with scope `/flip7/`

Publish the contents of `dist/` (including `index.html`, `sw.js`, the Workbox file, `manifest.json`, icons, and `.nojekyll`) as the GitHub Pages files for a repository named `flip7`. That serves the app at `https://<your-username>.github.io/flip7/`.

If your repository has a different name, change those four path settings together so they all use `/your-repo-name/`, then run `npm run build` again. The IndexedDB name `flip7` can stay as it is, including when several apps share one GitHub Pages origin.

## License

MIT. See [LICENSE](LICENSE).
