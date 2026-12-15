import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { csvLine, parseCsv } from "../src/csv.ts";
import {
	albums,
	appendVerdict,
	applyVerdicts,
	coverKey,
	coverUrl,
	spotifyEmbedUrl,
	spotifySearchUri,
	summarize,
	youtubeSearchUrl,
	facets,
	filterTracks,
	formatDuration,
	isoDate,
	NO_FILTER,
	periodRank,
	readCatalog,
	readVerdicts,
	sortTracks,
	spotifyUriList,
	spotifyUrl,
	VERDICT_HEADER,
} from "../src/model.ts";

// Made-up tracks only.
const CATALOG = [
	"id,Track URI,Track Name,Album Name,Artist Name(s),Release Date,Duration (ms),kind,sources,playlists,period,functional",
	'spotify:track:aaa111,spotify:track:aaa111,"Glass, Harbour",Tidewater,Mara Voss;The Lanterns,2019-04-02,201000,track,spotify,Liked Songs;Morning,2019,',
	"legacy:0f0f0f,,Paper Comet,,Ion Vale,2011,245000,track,legacy-mp3,,before 2016,",
	"legacy:1a1a1a,,Night Drive Mix,,,,3600000,mix,legacy-mp3,,before 2016,",
	"spotify:track:bbb222,spotify:track:bbb222,Soft Static,Sleep Sounds,Quiet Room,2021,600000,track,spotify,White Noise,2024,yes",
	"spotify:track:aaa111,spotify:track:aaa111,Glass Harbour,Tidewater,Mara Voss,2019,201000,track,legacy-mp3,Evening,2019,",
].join("\n");

test("csv: quotes, commas, line breaks and a byte order mark", () => {
	assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n"two\nlines",\n'), [
		["a", "b"],
		["x, y", 'say "hi"'],
		["two\nlines", ""],
	]);
	assert.deepEqual(parseCsv("a,b\r1,2\r"), [
		["a", "b"],
		["1", "2"],
	]);
	assert.equal(csvLine(["2026-01-02", "id", "", 'good, "really"']), '2026-01-02,id,,"good, ""really"""');
	assert.deepEqual(parseCsv(csvLine(["a,b", 'c"d', "e\nf"])), [["a,b", 'c"d', "e\nf"]]);
});

test("catalog: columns of a Spotify export, own columns and repeated ids", () => {
	const tracks = readCatalog(CATALOG);
	assert.equal(tracks.length, 4);
	const [first, second, mix, noise] = tracks;
	assert.equal(first.title, "Glass, Harbour");
	assert.equal(first.artist, "Mara Voss, The Lanterns");
	assert.equal(first.year, "2019");
	assert.equal(first.uri, "spotify:track:aaa111");
	assert.deepEqual(first.playlists, ["Liked Songs", "Morning", "Evening"]);
	assert.deepEqual(first.sources, ["spotify", "legacy-mp3"]);
	assert.equal(second.uri, "");
	assert.equal(second.period, "before 2016");
	assert.equal(mix.kind, "mix");
	assert.equal(noise.functional, true);
});

test("catalog: a plain Spotify export works without own columns", () => {
	const tracks = readCatalog(
		"Track URI,Track Name,Album Name,Artist Name(s),Release Date,Duration (ms),Added At\n" +
			"spotify:track:ccc333,Low Tide,Shore,Ada Reef,2020-01-01,180000,2022-05-06T10:00:00Z\n" +
			"spotify:track:ddd444,Old Chart,Shore,Ada Reef,2020-01-01,180000,1970-01-01T00:00:00Z\n" +
			",No Key,,,,,\n",
	);
	assert.equal(tracks.length, 2);
	assert.equal(tracks[0].id, "spotify:track:ccc333");
	assert.equal(tracks[0].period, "2022");
	assert.equal(tracks[0].kind, "track");
	assert.equal(tracks[1].period, "");
});

test("verdicts: the last line per track counts and the file only grows", () => {
	let file = appendVerdict("", { date: "2026-01-01", id: "legacy:0f0f0f", rating: 3, note: "" });
	assert.equal(file, `${VERDICT_HEADER}\n2026-01-01,legacy:0f0f0f,3,\n`);
	assert.ok(file !== null);
	file = appendVerdict(file, { date: "2026-01-02", id: "legacy:0f0f0f", rating: 5, note: 'loud, "big" chorus' });
	assert.ok(file !== null);
	file = appendVerdict(file.trimEnd(), { date: "2026-01-03", id: "spotify:track:aaa111", rating: 0, note: "skip" });
	assert.ok(file !== null);
	assert.equal(file.split("\n").length, 5);

	const verdicts = readVerdicts(file);
	assert.equal(verdicts.get("legacy:0f0f0f")!.rating, 5);
	assert.equal(verdicts.get("legacy:0f0f0f")!.note, 'loud, "big" chorus');
	assert.equal(verdicts.get("spotify:track:aaa111")!.rating, 0);

	const tracks = readCatalog(CATALOG);
	applyVerdicts(tracks, verdicts);
	assert.equal(tracks[1].rating, 5);
	assert.equal(tracks[1].ratedOn, "2026-01-02");
	assert.equal(tracks[0].note, "skip");
	assert.equal(tracks[2].rating, 0);
	assert.equal(readVerdicts("date,id,rating,note\n2026-01-01,x,9,\n2026-01-01,y,abc,\n").get("x")!.rating, 5);
});

test("verdicts: a line follows the file's own columns; a file that is not a verdict file is refused", () => {
	const verdict = { date: "2026-02-01", id: "legacy:0f0f0f", rating: 4, note: "again" };
	const own = appendVerdict("id,rating,mood,note,date\nlegacy:1a1a1a,2,calm,,2026-01-01\n", verdict);
	assert.equal(own, "id,rating,mood,note,date\nlegacy:1a1a1a,2,calm,,2026-01-01\nlegacy:0f0f0f,4,,again,2026-02-01\n");
	assert.equal(readVerdicts(own ?? "").get("legacy:0f0f0f")!.rating, 4);
	assert.equal(appendVerdict(CATALOG.replace(/^id,/, "key,"), verdict), null);
	assert.equal(appendVerdict("Track URI,Track Name\nspotify:track:aaa111,Glass\n", verdict), null);
});

test("filter: background sound hidden, text without accents, rating and facets", () => {
	const tracks = readCatalog(CATALOG);
	applyVerdicts(tracks, readVerdicts("date,id,rating,note\n2026-01-01,legacy:0f0f0f,4,\n"));
	assert.equal(filterTracks(tracks, NO_FILTER).length, 3);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, showFunctional: true }).length, 4);
	assert.deepEqual(
		filterTracks(tracks, { ...NO_FILTER, text: "  VOSS glass" }).map((track) => track.id),
		["spotify:track:aaa111"],
	);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, text: "evening" }).length, 1);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, period: "before 2016" }).length, 2);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, source: "legacy-mp3" }).length, 3);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, kind: "mix" }).length, 1);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, rating: "rated" }).length, 1);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, rating: "unrated" }).length, 2);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, rating: 4 }).length, 1);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, rating: 5 }).length, 0);
	assert.deepEqual(facets(tracks), {
		periods: ["before 2016", "2019", "2024"],
		sources: ["legacy-mp3", "spotify"],
		kinds: ["mix", "track"],
	});
});

test("sort: empty values last in both directions, ties by artist and title", () => {
	const tracks = readCatalog(CATALOG);
	applyVerdicts(tracks, readVerdicts("date,id,rating,note\n2026-01-01,legacy:0f0f0f,4,\n"));
	const titles = (key: Parameters<typeof sortTracks>[1]["key"], descending: boolean): string[] =>
		sortTracks(tracks, { key, descending }).map((track) => track.title);
	assert.deepEqual(titles("artist", false), ["Paper Comet", "Glass, Harbour", "Soft Static", "Night Drive Mix"]);
	assert.deepEqual(titles("artist", true), ["Soft Static", "Glass, Harbour", "Paper Comet", "Night Drive Mix"]);
	assert.equal(titles("rating", true)[0], "Paper Comet");
	assert.equal(titles("rating", false)[0], "Paper Comet");
	assert.deepEqual(titles("period", false).slice(0, 2), ["Paper Comet", "Night Drive Mix"]);
	assert.equal(titles("duration", true)[0], "Night Drive Mix");
	assert.ok(periodRank("before 2016") < periodRank("2016"));
	assert.ok(periodRank("2016") < periodRank("2017"));
	assert.equal(tracks[0].title, "Glass, Harbour", "sorting leaves the catalog order alone");
});

test("spotify links and durations", () => {
	assert.equal(spotifyUrl("spotify:track:aaa111"), "https://open.spotify.com/track/aaa111");
	assert.equal(spotifyUrl("legacy:0f0f0f"), "");
	assert.equal(spotifyUriList(readCatalog(CATALOG)), "spotify:track:aaa111\nspotify:track:bbb222");
	assert.equal(formatDuration(201000), "3:21");
	assert.equal(formatDuration(3600000), "1:00:00");
	assert.equal(formatDuration(0), "");
});

test("the date of a rating is the local day, zero-padded", () => {
	assert.equal(isoDate(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
	assert.equal(isoDate(new Date(2026, 11, 15, 0, 0)), "2026-12-15");
});

test("the made-up catalog of the screenshots reads as a library", () => {
	const read = (name: string): string => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
	const tracks = readCatalog(read("demo-catalog.csv"));
	applyVerdicts(tracks, readVerdicts(read("demo-ratings.csv")));
	assert.equal(tracks.length, 17);
	assert.equal(filterTracks(tracks, NO_FILTER).length, 16);
	assert.equal(tracks.filter((track) => track.rating > 0).length, 13);
	assert.equal(tracks.find((track) => track.title === "Tin Roof Telegram")?.rating, 4);
});

test("play: the player address, and searches for a track without a Spotify link", () => {
	const [first, second] = readCatalog(CATALOG);
	assert.equal(spotifyEmbedUrl(first.uri), "https://open.spotify.com/embed/track/aaa111");
	assert.equal(spotifyEmbedUrl(second.uri), "");
	assert.equal(youtubeSearchUrl(second), "https://www.youtube.com/results?search_query=Ion%20Vale%20Paper%20Comet");
	assert.equal(spotifySearchUri(second), "spotify:search:Ion%20Vale%20Paper%20Comet");
});

test("covers: tracks of an album share one, and the address at another size", () => {
	const tracks = readCatalog(
		"Track URI,Track Name,Album Name,Artist Name(s)\n" +
			"spotify:track:a1,One,Tidewater,Mara Voss;The Lanterns\n" +
			"spotify:track:a2,Two,Tidewater,Mara Voss\n" +
			"spotify:track:a3,Three,Tidewater,Ion Vale\n" +
			"spotify:track:a4,Loose,,Ion Vale\n",
	);
	assert.equal(coverKey(tracks[0]), coverKey(tracks[1]));
	assert.notEqual(coverKey(tracks[0]), coverKey(tracks[2]));
	assert.equal(coverKey(tracks[3]), "spotify:track:a4");
	const url = "https://image-cdn.example/image/ab67616d00001e02255e131abc1410833be95a2c";
	assert.equal(coverUrl(url, 64), "https://image-cdn.example/image/ab67616d00004851255e131abc1410833be95a2c");
	assert.equal(coverUrl(url, 640), "https://image-cdn.example/image/ab67616d0000b273255e131abc1410833be95a2c");
	assert.equal(coverUrl("https://other.example/x.jpg", 64), "https://other.example/x.jpg");

	tracks[0].rating = 4;
	tracks[1].rating = 5;
	const grouped = albums(tracks);
	assert.deepEqual(
		grouped.map((album) => [album.title, album.artist, album.tracks.length, album.rating]),
		[
			["Tidewater", "Mara Voss", 2, 4.5],
			["Tidewater", "Ion Vale", 1, 0],
			["Loose", "Ion Vale", 1, 0],
		],
	);
});

test("overview: figures and bar lists of a list of tracks", () => {
	const tracks = readCatalog(
		"Track URI,Track Name,Artist Name(s),Release Date,Duration (ms),Genres,period\n" +
			'spotify:track:a1,One,Mara Voss;Ion Vale,1998-01-01,1800000,"deep house,ambient",before 2016\n' +
			"spotify:track:a2,Two,Mara Voss,2004,1800000,ambient,2019\n" +
			"spotify:track:a3,Three,Ion Vale,2006,3600000,,2019\n" +
			"spotify:track:a4,Four,Mara Voss,,0,,2017\n",
	);
	tracks[0].rating = 5;
	tracks[1].rating = 2;
	const summary = summarize(tracks);
	assert.equal(summary.tracks, 4);
	assert.equal(summary.artists, 2);
	assert.equal(summary.hours, 2);
	assert.equal(summary.rated, 2);
	assert.equal(summary.averageRating, 3.5);
	assert.deepEqual(summary.topArtists, [
		{ label: "Mara Voss", value: 3 },
		{ label: "Ion Vale", value: 2 },
	]);
	assert.deepEqual(summary.topGenres, [
		{ label: "ambient", value: 2 },
		{ label: "deep house", value: 1 },
	]);
	assert.deepEqual(summary.periods, [
		{ label: "before 2016", value: 1 },
		{ label: "2017", value: 1 },
		{ label: "2019", value: 2 },
	]);
	assert.deepEqual(summary.decades, [
		{ label: "1990s", value: 1 },
		{ label: "2000s", value: 2 },
	]);
	assert.deepEqual(
		summary.ratings.map((bar) => bar.value),
		[1, 0, 0, 1, 0, 2],
	);
	assert.equal(filterTracks(tracks, { ...NO_FILTER, text: "deep house" }).length, 1);
	assert.equal(summarize([]).averageRating, 0);
});
