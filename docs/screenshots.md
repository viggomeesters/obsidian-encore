# Screenshots

The images in `docs/images/` are captures of the running plugin in a test vault, never of a personal vault. The tracks come from `test/fixtures/demo-catalog.csv` and `test/fixtures/demo-ratings.csv`: made-up artists, titles and ratings.

| Image | Shows |
| --- | --- |
| `library-light.png` | The library in the light theme: search and filters, the list sorted by artist, ratings and notes (1200 px wide) |

## Make them again

1. Build the plugin, copy `main.js`, `manifest.json` and `styles.css` into the test vault's `.obsidian/plugins/encore/` and enable it there.
2. Copy the two fixtures into the vault as `fixtures/encore/demo/catalog.csv` and `fixtures/encore/demo/ratings.csv`.
3. Start Obsidian on that vault with a debugging port, for example `obsidian --remote-debugging-port=9373` (add `--ozone-platform=wayland` when it is started from a shell without `DISPLAY`).
4. Run:

```bash
node scripts/screenshots.mjs 9373
```

The script points the running plugin at the made-up catalog (in memory, the settings file is not written), opens the library with both sidebars closed, captures the view alone in the light theme and puts everything back. It writes nothing to the vault. Look at the image before committing it.
