// The library: tracks from a catalog CSV and the user's verdicts from a second
// CSV that only grows. Free of Obsidian, so it is tested with node --test.
import { csvLine, parseCsv, parseCsvObjects } from "./csv.ts";

export interface Track {
	/** Stable key: the catalog's `id`, or else its `Track URI`. */
	id: string;
	/** Spotify URI (`spotify:track:…`) when the catalog knows it. */
	uri: string;
	title: string;
	artist: string;
	album: string;
	year: string;
	durationMs: number;
	/** `track`, or what the catalog calls it (`mix`, `clip`). */
	kind: string;
	sources: string[];
	playlists: string[];
	genres: string[];
	/** When you listened to it: a year or free text such as "before 2016". */
	period: string;
	/** Background sound (white noise, sleep music): hidden unless asked for. */
	functional: boolean;
	rating: number;
	note: string;
	ratedOn: string;
	/** Lower-case text the search box matches against. */
	haystack: string;
}

export interface Verdict {
	date: string;
	id: string;
	rating: number;
	note: string;
}

export const VERDICT_HEADER = "date,id,rating,note";

const TRUE_WORDS = new Set(["yes", "true", "1", "ja", "y", "x"]);

function list(value: string | undefined): string[] {
	return (value ?? "")
		.split(";")
		.map((part) => part.trim())
		.filter((part) => part !== "");
}

function pick(record: Record<string, string>, ...keys: string[]): string {
	for (const key of keys) {
		const value = record[key];
		if (value !== undefined && value.trim() !== "") return value.trim();
	}
	return "";
}

/**
 * Reads a catalog: the columns of a Spotify playlist export (Exportify), plus
 * optional `id`, `kind`, `sources`, `playlists`, `period` and `functional`.
 * A row without an id and without a Track URI is skipped; a repeated id keeps
 * its first row and gathers the playlists and sources of the others.
 */
export function readCatalog(text: string): Track[] {
	const byId = new Map<string, Track>();
	for (const record of parseCsvObjects(text)) {
		const uri = pick(record, "Track URI", "Spotify URI", "uri");
		const id = pick(record, "id") || uri;
		if (id === "") continue;
		const sources = list(record["sources"]);
		const playlists = list(record["playlists"]);
		const known = byId.get(id);
		if (known) {
			for (const source of sources) if (!known.sources.includes(source)) known.sources.push(source);
			for (const playlist of playlists) if (!known.playlists.includes(playlist)) known.playlists.push(playlist);
			continue;
		}
		const added = pick(record, "first_added", "Added At");
		const title = pick(record, "Track Name", "title");
		const artist = list(pick(record, "Artist Name(s)", "artist")).join(", ");
		const album = pick(record, "Album Name", "album");
		byId.set(id, {
			id,
			uri: uri.startsWith("spotify:") ? uri : "",
			title,
			artist,
			album,
			year: pick(record, "Release Date", "year").slice(0, 4),
			durationMs: Number(pick(record, "Duration (ms)", "duration_ms")) || 0,
			kind: pick(record, "kind") || "track",
			sources,
			playlists,
			genres: pick(record, "Genres", "genres")
				.split(/[,;]/)
				.map((genre) => genre.trim())
				.filter((genre) => genre !== ""),
			period: pick(record, "period") || (added.startsWith("1970") ? "" : added.slice(0, 4)),
			functional: TRUE_WORDS.has(pick(record, "functional").toLowerCase()),
			rating: 0,
			note: "",
			ratedOn: "",
			haystack: "",
		});
	}
	const tracks = [...byId.values()];
	for (const track of tracks) {
		track.haystack = fold(`${track.title} ${track.artist} ${track.album} ${track.playlists.join(" ")} ${track.genres.join(" ")}`);
	}
	return tracks;
}

/** Lower case without accents, so "beyonce" finds "Beyoncé". */
export function fold(text: string): string {
	return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** The verdict file: every line is a full verdict; the last one per id counts. */
export function readVerdicts(text: string): Map<string, Verdict> {
	const verdicts = new Map<string, Verdict>();
	for (const record of parseCsvObjects(text)) {
		const id = (record["id"] ?? "").trim();
		if (id === "") continue;
		const rating = Number(record["rating"]);
		verdicts.set(id, {
			date: (record["date"] ?? "").trim(),
			id,
			rating: Number.isFinite(rating) ? Math.max(0, Math.min(5, Math.round(rating))) : 0,
			note: record["note"] ?? "",
		});
	}
	return verdicts;
}

export function applyVerdicts(tracks: Track[], verdicts: Map<string, Verdict>): void {
	for (const track of tracks) {
		const verdict = verdicts.get(track.id);
		track.rating = verdict?.rating ?? 0;
		track.note = verdict?.note ?? "";
		track.ratedOn = verdict?.date ?? "";
	}
}

const VERDICT_COLUMNS = VERDICT_HEADER.split(",");

/**
 * The verdict file with one more line; makes the header when it is new. The
 * line follows the column order of the file's own header. Returns null when
 * the file is not a verdict file (a header without `id` and `rating`), so a
 * wrong path never gets lines added.
 */
export function appendVerdict(existing: string, verdict: Verdict): string | null {
	let text = existing.trim() === "" ? VERDICT_HEADER : existing;
	const header = (parseCsv(text)[0] ?? []).map((key) => key.trim());
	if (!header.includes("id") || !header.includes("rating")) return null;
	const cells: Record<string, string> = {
		date: verdict.date,
		id: verdict.id,
		rating: verdict.rating > 0 ? String(verdict.rating) : "",
		note: verdict.note,
	};
	const line = csvLine(header.map((key) => (VERDICT_COLUMNS.includes(key) ? (cells[key] ?? "") : "")));
	if (!text.endsWith("\n")) text += "\n";
	return `${text}${line}\n`;
}

export type RatingFilter = "all" | "rated" | "unrated" | 1 | 2 | 3 | 4 | 5;

export interface Filter {
	text: string;
	period: string;
	source: string;
	kind: string;
	rating: RatingFilter;
	showFunctional: boolean;
}

export const NO_FILTER: Filter = {
	text: "",
	period: "",
	source: "",
	kind: "",
	rating: "all",
	showFunctional: false,
};

export function filterTracks(tracks: Track[], filter: Filter): Track[] {
	const words = fold(filter.text).split(/\s+/).filter((word) => word !== "");
	return tracks.filter((track) => {
		if (track.functional && !filter.showFunctional) return false;
		if (filter.period !== "" && track.period !== filter.period) return false;
		if (filter.source !== "" && !track.sources.includes(filter.source)) return false;
		if (filter.kind !== "" && track.kind !== filter.kind) return false;
		if (filter.rating === "rated" && track.rating === 0) return false;
		if (filter.rating === "unrated" && track.rating !== 0) return false;
		if (typeof filter.rating === "number" && track.rating < filter.rating) return false;
		return words.every((word) => track.haystack.includes(word));
	});
}

export type SortKey = "title" | "artist" | "album" | "year" | "period" | "duration" | "rating";

export interface Sort {
	key: SortKey;
	descending: boolean;
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

function sortValue(track: Track, key: SortKey): string | number {
	switch (key) {
		case "title":
			return track.title;
		case "artist":
			return track.artist;
		case "album":
			return track.album;
		case "year":
			return track.year;
		case "period":
			return periodRank(track.period);
		case "duration":
			return track.durationMs;
		case "rating":
			return track.rating;
	}
}

/** Years sort as years; free text such as "before 2016" by the year it names. */
export function periodRank(period: string): number {
	const year = /\d{4}/.exec(period)?.[0];
	if (!year) return period === "" ? 0 : 1;
	return Number(year) * 2 + (period.trim() === year ? 1 : 0);
}

function emptyLast(x: string, y: string): number {
	if ((x === "") !== (y === "")) return x === "" ? 1 : -1;
	return collator.compare(x, y);
}

/** A sorted copy. Empty values go last in either direction; ties by artist, then title. */
export function sortTracks(tracks: Track[], sort: Sort): Track[] {
	const sign = sort.descending ? -1 : 1;
	return [...tracks].sort((a, b) => {
		const x = sortValue(a, sort.key);
		const y = sortValue(b, sort.key);
		const emptyX = x === "" || x === 0;
		const emptyY = y === "" || y === 0;
		if (emptyX !== emptyY) return emptyX ? 1 : -1;
		const order =
			typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
		if (order !== 0) return order * sign;
		return emptyLast(a.artist, b.artist) || collator.compare(a.title, b.title);
	});
}

export interface Facets {
	periods: string[];
	sources: string[];
	kinds: string[];
}

/** The values the filter menus offer, taken from the tracks themselves. */
export function facets(tracks: Track[]): Facets {
	const periods = new Set<string>();
	const sources = new Set<string>();
	const kinds = new Set<string>();
	for (const track of tracks) {
		if (track.period !== "") periods.add(track.period);
		for (const source of track.sources) sources.add(source);
		kinds.add(track.kind);
	}
	return {
		periods: [...periods].sort((a, b) => periodRank(a) - periodRank(b) || collator.compare(a, b)),
		sources: [...sources].sort((a, b) => collator.compare(a, b)),
		kinds: [...kinds].sort((a, b) => collator.compare(a, b)),
	};
}

/** The day in local time as YYYY-MM-DD, in Latin digits whatever the language of the app. */
export function isoDate(date: Date): string {
	const year = String(date.getFullYear()).padStart(4, "0");
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

export function formatDuration(ms: number): string {
	if (ms <= 0) return "";
	const seconds = Math.round(ms / 1000);
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const rest = String(seconds % 60).padStart(2, "0");
	return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/** `spotify:track:abc` as a web link that opens the app. */
export function spotifyUrl(uri: string): string {
	const match = /^spotify:(track|album|artist|episode):([A-Za-z0-9]+)$/.exec(uri);
	return match ? `https://open.spotify.com/${match[1]}/${match[2]}` : "";
}

/** The Spotify URIs of a list, one per line: paste them into a playlist in the Spotify app. */
export function spotifyUriList(tracks: Track[]): string {
	return tracks
		.map((track) => track.uri)
		.filter((uri) => uri !== "")
		.join("\n");
}

/** The address of Spotify's own player for one track, for an iframe. */
export function spotifyEmbedUrl(uri: string): string {
	const match = /^spotify:track:([A-Za-z0-9]+)$/.exec(uri);
	return match ? `https://open.spotify.com/embed/track/${match[1]}` : "";
}

function searchWords(track: Track): string {
	return [track.artist, track.title].filter((part) => part !== "").join(" ");
}

/** For a track that only exists as an old file: find it on YouTube. */
export function youtubeSearchUrl(track: Track): string {
	return `https://www.youtube.com/results?search_query=${encodeURIComponent(searchWords(track))}`;
}

/** Opens the search of the Spotify app. */
export function spotifySearchUri(track: Track): string {
	return `spotify:search:${encodeURIComponent(searchWords(track))}`;
}

/**
 * What tracks share a cover: the album with its first artist, or the track
 * itself when the catalog names no album.
 */
export function coverKey(track: Track): string {
	if (track.album === "") return track.id;
	return fold(`${track.album}|${track.artist.split(",")[0] ?? ""}`);
}

/** A Spotify cover address at another size: 64, 300 or 640 pixels. */
export function coverUrl(url: string, size: 64 | 300 | 640): string {
	const code = size === 64 ? "00004851" : size === 300 ? "00001e02" : "0000b273";
	return url.replace(/(\/image\/ab67616d)[0-9a-f]{8}/, `$1${code}`);
}

export interface Album {
	key: string;
	/** The album, or the title of a track without one. */
	title: string;
	artist: string;
	tracks: Track[];
	/** Average of the rated tracks; 0 when none is rated. */
	rating: number;
}

/** The tracks grouped by cover, in the order their first track has in the list. */
export function albums(tracks: Track[]): Album[] {
	const byKey = new Map<string, Album>();
	for (const track of tracks) {
		const key = coverKey(track);
		const album = byKey.get(key);
		if (album) album.tracks.push(track);
		else {
			byKey.set(key, {
				key,
				title: track.album || track.title,
				artist: track.album === "" ? track.artist : (track.artist.split(",")[0] ?? "").trim(),
				tracks: [track],
				rating: 0,
			});
		}
	}
	const result = [...byKey.values()];
	for (const album of result) {
		const rated = album.tracks.filter((track) => track.rating > 0);
		album.rating = rated.length === 0 ? 0 : rated.reduce((sum, track) => sum + track.rating, 0) / rated.length;
	}
	return result;
}

export interface Bar {
	label: string;
	value: number;
}

export interface Summary {
	tracks: number;
	artists: number;
	hours: number;
	rated: number;
	/** Average of the rated tracks; 0 when none is rated. */
	averageRating: number;
	topArtists: Bar[];
	topGenres: Bar[];
	/** In time order. */
	periods: Bar[];
	/** Release decades in time order, such as "1990s". */
	decades: Bar[];
	/** Five stars first, "Not rated" last. */
	ratings: Bar[];
}

function top(counts: Map<string, number>, limit: number): Bar[] {
	return [...counts.entries()]
		.map(([label, value]) => ({ label, value }))
		.sort((a, b) => b.value - a.value || collator.compare(a.label, b.label))
		.slice(0, limit);
}

function bump(counts: Map<string, number>, key: string): void {
	counts.set(key, (counts.get(key) ?? 0) + 1);
}

/** The figures of the overview, for the tracks given (the filtered list). */
export function summarize(tracks: Track[]): Summary {
	const artists = new Map<string, number>();
	const genres = new Map<string, number>();
	const periods = new Map<string, number>();
	const decades = new Map<string, number>();
	const stars = [0, 0, 0, 0, 0, 0];
	let ms = 0;
	let ratingSum = 0;
	for (const track of tracks) {
		for (const artist of track.artist.split(",")) {
			if (artist.trim() !== "") bump(artists, artist.trim());
		}
		for (const genre of track.genres) bump(genres, genre);
		if (track.period !== "") bump(periods, track.period);
		if (/^\d{4}$/.test(track.year)) bump(decades, `${track.year.slice(0, 3)}0s`);
		stars[track.rating] = (stars[track.rating] ?? 0) + 1;
		ratingSum += track.rating;
		ms += track.durationMs;
	}
	const rated = tracks.length - (stars[0] ?? 0);
	return {
		tracks: tracks.length,
		artists: artists.size,
		hours: ms / 3600000,
		rated,
		averageRating: rated === 0 ? 0 : ratingSum / rated,
		topArtists: top(artists, 12),
		topGenres: top(genres, 12),
		periods: [...periods.entries()]
			.map(([label, value]) => ({ label, value }))
			.sort((a, b) => periodRank(a.label) - periodRank(b.label) || collator.compare(a.label, b.label)),
		decades: [...decades.entries()]
			.map(([label, value]) => ({ label, value }))
			.sort((a, b) => collator.compare(a.label, b.label)),
		ratings: [5, 4, 3, 2, 1].map((star) => ({ label: "★".repeat(star), value: stars[star] ?? 0 })).concat([
			{ label: "Not rated", value: stars[0] ?? 0 },
		]),
	};
}
