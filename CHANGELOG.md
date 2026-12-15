# Changelog

Notable changes per version. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.1.1] - 2026-12-15

### Changed

- The README gives the community catalog as the way to install; installing by hand stays as the alternative.

### Fixed

- The warnings of the community review: the date of a rating no longer goes through `moment`, and the sort of the filter values calls the collator on its object. Nothing changes in use.

## [0.1.0] - 2026-12-14

### Added

- A play button per row: opens the Spotify app, or plays in a Spotify player inside the library with the setting *Play in Encore*; a track without a Spotify link opens a YouTube search.
- A wall of album covers and covers in the list, with the setting *Album covers* (looked up at Spotify, off by default).
- An overview of the list on screen: figures and bar lists for artists, time listened, ratings, release decades and genres; an artist, period or genre bar narrows the list.
- Genres are read from the catalog and found by the search.
- The library: one list of every track in a catalog CSV, drawn only where it is on screen.
- Sorting by column, search without accents and filters on time listened, source, kind and rating.
- Ratings of one to five stars and a note per track, saved as lines in a ratings CSV that only grows.
- Copy the Spotify links of the list on screen; open a track in Spotify.
- Rows marked functional are hidden unless the setting *Show background sound* is on.
