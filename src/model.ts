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
		track.haystack = fold(`${track.title} ${track.artist} ${track.album} ${track.playlists.join(" ")}`);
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
		sources: [...sources].sort(collator.compare),
		kinds: [...kinds].sort(collator.compare),
	};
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
