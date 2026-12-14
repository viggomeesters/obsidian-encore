# Agent notes

- Obsidian plugin in TypeScript, bundled with esbuild into `main.js` (not tracked). No runtime dependencies: the Obsidian API, plain DOM and CSS.
- The one check: `./scripts/check.sh` (shared `check-obsidian.sh`: manifest, versions, build, `node --test`, official lint). The pre-push hook runs it too.
- Domain rules live in `src/csv.ts`, `src/model.ts` and `src/config.ts`, free of Obsidian, and are tested in `test/`.
- Two files, two owners. The catalog CSV is read-only for the plugin: never write it. The ratings CSV is the user's: only append a line, never rewrite or reorder it.
- A track's `id` is the key ratings hang on. Do not change how it is derived (`id` column, else `Track URI`).
- The list draws only the rows in view (`paint` in `src/view.ts`). Keep per-row work small and do not render the whole list anywhere.
- No telemetry. The network is used only behind two settings that are off by default: the embedded Spotify player (`playInside`) and the cover lookup (`covers`, `src/covers.ts`). Anything new that touches the network needs its own setting and a line in the README's privacy section.
- Never commit real listening history: tests, fixtures and screenshots use made-up artists and titles.
- UI text in English, sentence case.
- Work goes Issue → branch → pull request → merge. GitHub Actions is not used for now: merge on a green local `./scripts/check.sh` and say so in the pull request. Releases follow `RELEASING.md`.
