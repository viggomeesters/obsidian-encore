# Encore

A music library for Obsidian. Every track you like in one fast list, with your own ratings and notes, read from plain CSV files you own. No audio, no account, no network.

> Version 0.1.0, not released yet. Tested on desktop (Linux).

![The library: a list of tracks with search, filters and star ratings](docs/images/library-light.png)

## What it does

- **One list of tracks.** Title, artist, album, year, when you listened to it, length and your rating. Sort by any column.
- **Fast at any size.** Only the rows on screen are drawn, so four thousand tracks scroll like forty.
- **Search and filter.** Type a few words to search title, artist, album and playlist, without minding accents. Filter by the time you listened, the source, the kind (track, mix, clip) and your rating.
- **Rate with one click.** Click a star; click the same star again to clear it. Right-click a track to add a note.
- **Your ratings are yours.** They go into a second CSV that only ever grows: one line per rating, with its date. The catalog is never written, so a fresh export cannot overwrite what you think of a song.
- **Back into Spotify.** Copy the Spotify links of the list on screen and paste them into a playlist in the Spotify desktop app. Or open a single track in Spotify from its menu.
- **Background sound stays out of the way.** Rows the catalog marks as functional (white noise, sleep music) are hidden unless you turn them on in the settings.

## Use

Click the music note in the ribbon, or run **Encore: Open library**.

Encore reads two files, set under **Settings → Encore**:

| File | Default | What it is |
| --- | --- | --- |
| Catalog | `Encore/catalog.csv` | Your tracks. Encore only reads it. |
| Ratings | `Encore/ratings.csv` | Your ratings and notes. Encore makes it on your first rating and only adds lines. |

### The catalog

A playlist export from [Exportify](https://exportify.net) works as it is: put the CSV in your vault and point Encore at it. These columns are read:

| Column | Meaning |
| --- | --- |
| `Track URI` | The Spotify URI, `spotify:track:…`. Also the key of the track when there is no `id`. |
| `Track Name`, `Artist Name(s)`, `Album Name` | Several artists are separated by `;`. |
| `Release Date` | The first four characters are shown as the year. |
| `Duration (ms)` | Length in milliseconds. |
| `Added At` | Its year is shown as when you listened, unless `period` says otherwise. |

Add these columns when you build the catalog yourself, for instance from several sources:

| Column | Meaning |
| --- | --- |
| `id` | A key of your own, for a track that is not on Spotify. It must stay the same: your ratings hang on it. |
| `period` | When you listened: a year, or words with a year in them such as `before 2016`. |
| `kind` | `track` (the default), or your own word such as `mix` or `clip`. |
| `sources` | Where the row comes from, separated by `;`. |
| `playlists` | The playlists it is on, separated by `;`. Searchable. |
| `functional` | `yes` for background sound. |

A track that appears more than once (the same `id`) is shown once, with the playlists and sources of all its rows.

### The ratings file

```csv
date,id,rating,note
2026-11-21,spotify:track:4uLU6hMCjMI75M1A2tKUQC,5,
2026-11-23,spotify:track:4uLU6hMCjMI75M1A2tKUQC,4,"Wears off, still good"
```

Every line is a full verdict; the last line for a track counts. An empty rating means no stars. Because the file only grows, two devices that rate at the same time lose nothing that a text merge cannot put back.

## Privacy and access

Encore makes no network requests and collects nothing. It reads the two files you point it at and writes only the ratings file. *Open in Spotify* hands a link to your system, which opens it in the Spotify app or your browser.

## Install

Not in the community catalog yet. To try it: build it (`npm ci && npm run build`) and copy `main.js`, `manifest.json` and `styles.css` to `.obsidian/plugins/encore/` in your vault.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). One command checks everything: `./scripts/check.sh`.

## License

[MIT](LICENSE)
