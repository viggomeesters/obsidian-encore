import { ItemView, Menu, Modal, Notice, Setting, setIcon, type App, type WorkspaceLeaf } from "obsidian";
import type Encore from "./main.ts";
import {
	albums,
	coverUrl,
	facets,
	filterTracks,
	formatDuration,
	NO_FILTER,
	sortTracks,
	spotifyEmbedUrl,
	spotifySearchUri,
	spotifyUrl,
	summarize,
	youtubeSearchUrl,
	type Album,
	type Bar,
	type Filter,
	type RatingFilter,
	type Sort,
	type SortKey,
	type Track,
} from "./model.ts";

export const LIBRARY_VIEW = "encore-library";

/** Rows drawn above and below what is on screen. */
const BUFFER = 12;
const FALLBACK_ROW_HEIGHT = 40;

const COLUMNS: { key: SortKey; label: string; cls: string }[] = [
	{ key: "title", label: "Title", cls: "encore-c-title" },
	{ key: "artist", label: "Artist", cls: "encore-c-artist" },
	{ key: "album", label: "Album", cls: "encore-c-album" },
	{ key: "year", label: "Year", cls: "encore-c-year" },
	{ key: "period", label: "Listened", cls: "encore-c-period" },
	{ key: "duration", label: "Time", cls: "encore-c-length" },
	{ key: "rating", label: "Rating", cls: "encore-c-rating" },
];

type Mode = "list" | "covers" | "overview";

const MODES: { mode: Mode; label: string; icon: string }[] = [
	{ mode: "list", label: "List", icon: "list" },
	{ mode: "covers", label: "Covers", icon: "layout-grid" },
	{ mode: "overview", label: "Overview", icon: "bar-chart-3" },
];

/** The cover wall: narrowest tile, room between tiles and height of the text under a cover, in pixels. */
const TILE_MIN = 150;
const TILE_GAP = 16;
const TILE_TEXT = 58;

const RATING_OPTIONS: { value: string; label: string }[] = [
	{ value: "all", label: "Any rating" },
	{ value: "rated", label: "Rated" },
	{ value: "unrated", label: "Not rated" },
	{ value: "5", label: "★★★★★" },
	{ value: "4", label: "★★★★ and up" },
	{ value: "3", label: "★★★ and up" },
	{ value: "2", label: "★★ and up" },
];

function toRatingFilter(value: string): RatingFilter {
	if (value === "rated" || value === "unrated") return value;
	const stars = Number(value);
	return stars === 1 || stars === 2 || stars === 3 || stars === 4 || stars === 5 ? stars : "all";
}

export class LibraryView extends ItemView {
	private readonly plugin: Encore;
	private filter: Filter;
	private sort: Sort = { key: "artist", descending: false };
	private shown: Track[] = [];
	private rowHeight = FALLBACK_ROW_HEIGHT;
	private drawnFirst = -1;
	private drawnLast = -1;
	private observer: ResizeObserver | null = null;
	private mode: Mode = "list";
	/** The albums of the list on screen; made when the wall needs them. */
	private albumList: Album[] | null = null;
	private wallColumns = 0;
	private wallRowHeight = 0;
	private wallFirst = -1;
	private wallLast = -1;
	private playingId = "";
	private toTop = false;
	private lastPlay = { id: "", at: 0 };

	private searchEl!: HTMLInputElement;
	private modesEl!: HTMLElement;
	private hintEl!: HTMLElement;
	private wallEl!: HTMLElement;
	private wallSizerEl!: HTMLElement;
	private wallRowsEl!: HTMLElement;
	private overviewEl!: HTMLElement;
	private playerEl!: HTMLElement;

	private countEl!: HTMLElement;
	private periodEl!: HTMLSelectElement;
	private sourceEl!: HTMLSelectElement;
	private kindEl!: HTMLSelectElement;
	private headEl!: HTMLElement;
	private scrollerEl!: HTMLElement;
	private sizerEl!: HTMLElement;
	private rowsEl!: HTMLElement;
	private emptyEl!: HTMLElement;

	constructor(leaf: WorkspaceLeaf, plugin: Encore) {
		super(leaf);
		this.plugin = plugin;
		this.filter = { ...NO_FILTER, showFunctional: plugin.settings.showFunctional };
	}

	getViewType(): string {
		return LIBRARY_VIEW;
	}

	getDisplayText(): string {
		return "Encore";
	}

	getIcon(): string {
		return "music";
	}

	/**
	 * Draws the rows again without filtering or sorting, so a track you just
	 * rated stays under the pointer; the list is put in order on the next change.
	 */
	repaint(): void {
		if (!this.scrollerEl) return;
		const focused = this.rowsEl.querySelector<HTMLElement>(".encore-star:focus");
		const index = focused?.closest<HTMLElement>(".encore-row")?.dataset.index;
		const star = focused?.dataset.star;
		this.count();
		this.albumList = null;
		if (this.mode === "covers") this.paintWall(true);
		else if (this.mode === "overview") this.renderOverview();
		else this.paint(true);
		if (index !== undefined && star !== undefined) {
			this.rowsEl
				.querySelector<HTMLElement>(`.encore-row[data-index="${index}"] .encore-star[data-star="${star}"]`)
				?.focus();
		}
	}

	private count(): void {
		const { tracks } = this.plugin;
		const rated = tracks.reduce((count, track) => count + (track.rating > 0 ? 1 : 0), 0);
		const number = new Intl.NumberFormat();
		this.countEl.setText(
			`${number.format(this.shown.length)} of ${number.format(tracks.length)} tracks · ${number.format(rated)} rated`,
		);
	}

	/** The list as filtered and sorted on screen. */
	visibleTracks(): Track[] {
		return this.shown;
	}

	async onOpen(): Promise<void> {
		this.build();
		this.refresh();
		await Promise.resolve();
	}

	async onClose(): Promise<void> {
		this.observer?.disconnect();
		this.observer = null;
		this.plugin.covers.forgetWaiting();
		await Promise.resolve();
	}

	private build(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass("encore");

		const bar = root.createDiv({ cls: "encore-bar" });
		this.modesEl = bar.createDiv({ cls: "encore-modes" });
		for (const { mode, label, icon } of MODES) {
			const button = this.modesEl.createEl("button", {
				cls: "clickable-icon encore-mode",
				attr: { "aria-label": label },
			});
			button.dataset.mode = mode;
			setIcon(button, icon);
			button.addEventListener("click", () => this.setMode(mode));
		}
		const search = bar.createEl("input", {
			cls: "encore-search",
			type: "search",
			attr: { placeholder: "Search title, artist, album or playlist", "aria-label": "Search" },
		});
		this.searchEl = search;
		search.value = this.filter.text;
		search.addEventListener("input", () => {
			this.filter.text = search.value;
			this.apply(true);
		});

		this.periodEl = this.select(bar, "Listened", (value) => (this.filter.period = value));
		this.sourceEl = this.select(bar, "Source", (value) => (this.filter.source = value));
		this.kindEl = this.select(bar, "Kind", (value) => (this.filter.kind = value));
		const rating = this.select(bar, "Rating", (value) => (this.filter.rating = toRatingFilter(value)));
		for (const option of RATING_OPTIONS) rating.createEl("option", { value: option.value, text: option.label });

		const copy = bar.createEl("button", {
			cls: "clickable-icon encore-copy",
			attr: { "aria-label": "Copy Spotify links of this list" },
		});
		setIcon(copy, "clipboard-copy");
		copy.addEventListener("click", () => void this.plugin.copySpotifyLinks(this.shown));

		this.countEl = root.createDiv({ cls: "encore-count" });
		this.hintEl = root.createDiv({
			cls: "encore-count encore-hidden",
			text: "Album covers are off. Turn them on in the settings of Encore to see the covers here.",
		});

		// The header sits inside the scroller (sticky), so its columns line up
		// with the rows whether or not the scrollbar takes room.
		this.scrollerEl = root.createDiv({ cls: "encore-scroller" });
		this.headEl = this.scrollerEl.createDiv({ cls: "encore-row encore-head" });
		this.headEl.createDiv({ cls: "encore-c-play" });
		for (const column of COLUMNS) {
			const cell = this.headEl.createDiv({ cls: `encore-cell ${column.cls}`, text: column.label });
			cell.dataset.key = column.key;
			cell.setAttribute("role", "button");
			cell.setAttribute("tabindex", "0");
			const sortBy = (): void => {
				this.sort =
					this.sort.key === column.key
						? { key: column.key, descending: !this.sort.descending }
						: { key: column.key, descending: column.key === "rating" };
				this.apply(true);
			};
			cell.addEventListener("click", sortBy);
			cell.addEventListener("keydown", (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					sortBy();
				}
			});
		}

		this.sizerEl = this.scrollerEl.createDiv({ cls: "encore-sizer" });
		this.rowsEl = this.sizerEl.createDiv({ cls: "encore-rows" });
		this.wallEl = root.createDiv({ cls: "encore-wall encore-hidden" });
		this.wallSizerEl = this.wallEl.createDiv({ cls: "encore-wall-sizer" });
		this.wallRowsEl = this.wallSizerEl.createDiv({ cls: "encore-wall-rows" });
		this.overviewEl = root.createDiv({ cls: "encore-overview encore-hidden" });
		this.emptyEl = root.createDiv({ cls: "encore-empty" });
		this.playerEl = root.createDiv({ cls: "encore-player encore-hidden" });

		this.wallEl.addEventListener("scroll", () => this.paintWall(false), { passive: true });
		this.wallRowsEl.addEventListener("click", (event) => {
			const tile = this.elementOf(event.target)?.closest<HTMLElement>(".encore-tile");
			const album = this.albumList?.[Number(tile?.dataset.index ?? "-1")];
			if (album) this.search(`${album.title} ${album.artist}`);
		});
		this.wallRowsEl.addEventListener("keydown", (event) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			const tile = this.elementOf(event.target)?.closest<HTMLElement>(".encore-tile");
			if (!tile) return;
			event.preventDefault();
			tile.click();
		});
		this.rowsEl.addEventListener("dblclick", (event) => {
			if (this.elementOf(event.target)?.closest(".encore-star, .encore-play")) return;
			const track = this.trackOf(event.target);
			if (track) this.play(track);
		});

		this.scrollerEl.addEventListener("scroll", () => this.paint(false), { passive: true });
		this.rowsEl.addEventListener("click", (event) => this.onRowClick(event));
		this.rowsEl.addEventListener("keydown", (event) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			if (!this.elementOf(event.target)?.closest(".encore-star, .encore-play")) return;
			event.preventDefault();
			this.onRowClick(event);
		});
		this.rowsEl.addEventListener("contextmenu", (event) => {
			const track = this.trackOf(event.target);
			if (!track) return;
			event.preventDefault();
			this.openMenu(track, event);
		});
		this.observer = new ResizeObserver(() => {
			if (this.mode === "covers") this.paintWall(true);
			else if (this.mode === "list") this.paint(true);
		});
		this.observer.observe(this.scrollerEl);
		this.observer.observe(this.wallEl);
	}

	private select(parent: HTMLElement, label: string, set: (value: string) => void): HTMLSelectElement {
		const el = parent.createEl("select", { cls: "dropdown encore-select", attr: { "aria-label": label } });
		el.addEventListener("change", () => {
			set(el.value);
			this.apply(true);
		});
		return el;
	}

	private fill(el: HTMLSelectElement, all: string, values: string[], current: string): string {
		el.empty();
		el.createEl("option", { value: "", text: all });
		for (const value of values) el.createEl("option", { value, text: value });
		const kept = values.includes(current) ? current : "";
		el.value = kept;
		return kept;
	}

	/** Called when the files or the settings changed: new menus, then the list. */
	refresh(): void {
		if (!this.scrollerEl) return;
		this.filter.showFunctional = this.plugin.settings.showFunctional;
		if (!this.plugin.settings.playInside) this.stop();
		const found = facets(this.plugin.tracks);
		this.filter.period = this.fill(this.periodEl, "Any time", found.periods, this.filter.period);
		this.filter.source = this.fill(this.sourceEl, "Any source", found.sources, this.filter.source);
		this.filter.kind = this.fill(this.kindEl, "Any kind", found.kinds, this.filter.kind);
		this.sourceEl.toggleClass("encore-hidden", found.sources.length < 2);
		this.kindEl.toggleClass("encore-hidden", found.kinds.length < 2);
		this.periodEl.toggleClass("encore-hidden", found.periods.length === 0);
		this.apply(false);
	}

	/** Filters and sorts again; `toTop` after the user changed what is shown. */
	private apply(toTop: boolean): void {
		const { tracks, hasCatalog, loaded } = this.plugin;
		this.shown = sortTracks(filterTracks(tracks, this.filter), this.sort);
		this.albumList = null;
		this.count();
		for (const cell of Array.from(this.headEl.querySelectorAll<HTMLElement>(".encore-cell"))) {
			const active = cell.dataset.key === this.sort.key;
			cell.toggleClass("is-sorted", active);
			cell.toggleClass("is-descending", active && this.sort.descending);
			if (active) cell.setAttribute("aria-sort", this.sort.descending ? "descending" : "ascending");
			else cell.removeAttribute("aria-sort");
		}
		this.emptyEl.setText(
			!loaded
				? ""
				: !hasCatalog
				? `No catalog at ${this.plugin.catalogPath()}. Put a track list there, or set another path in the settings of Encore.`
				: this.shown.length === 0
					? "No tracks match."
					: "",
		);
		this.sizerEl.setCssProps({ "--encore-total": String(this.shown.length) });
		if (toTop) this.toTop = true;
		this.show();
	}

	/** Shows the part of the view the mode asks for and draws it. */
	private show(): void {
		const some = this.shown.length > 0;
		const { mode } = this;
		this.emptyEl.toggleClass("encore-hidden", some);
		this.scrollerEl.toggleClass("encore-hidden", !some || mode !== "list");
		this.wallEl.toggleClass("encore-hidden", !some || mode !== "covers");
		this.overviewEl.toggleClass("encore-hidden", !some || mode !== "overview");
		this.hintEl.toggleClass("encore-hidden", !some || mode !== "covers" || this.plugin.settings.covers);
		for (const button of Array.from(this.modesEl.querySelectorAll<HTMLElement>(".encore-mode"))) {
			button.toggleClass("is-active", button.dataset.mode === mode);
			button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
		}
		if (this.toTop) {
			// Only now: a hidden element does not take a scroll position.
			this.toTop = false;
			this.scrollerEl.scrollTop = 0;
			this.wallEl.scrollTop = 0;
			this.overviewEl.scrollTop = 0;
		}
		if (!some || mode === "overview") this.plugin.covers.forgetWaiting();
		if (!some) return;
		if (mode === "covers") this.paintWall(true);
		else if (mode === "overview") this.renderOverview();
		else this.paint(true);
	}

	private setMode(mode: Mode): void {
		if (mode === this.mode) return;
		this.mode = mode;
		this.show();
	}

	/** Puts words in the search box and shows the list they give. */
	private search(text: string): void {
		this.searchEl.value = text;
		this.filter.text = text;
		this.mode = "list";
		this.apply(true);
	}

	private cover(track: Track): string {
		return this.plugin.settings.covers ? this.plugin.covers.get(track) : "";
	}

	/** The cover wall: one tile per album, only the rows of tiles in view. */
	private paintWall(force: boolean): void {
		const width = this.wallEl.clientWidth;
		if (width === 0) return;
		this.albumList ??= albums(this.shown);
		const list = this.albumList;
		if (force) {
			this.wallColumns = Math.max(2, Math.floor((width + TILE_GAP) / (TILE_MIN + TILE_GAP)));
			const tile = (width - TILE_GAP * (this.wallColumns - 1)) / this.wallColumns;
			this.wallRowHeight = tile + TILE_TEXT + TILE_GAP;
			this.wallSizerEl.setCssProps({
				"--encore-columns": String(this.wallColumns),
				"--encore-wall-row": `${this.wallRowHeight}px`,
				"--encore-wall-total": String(Math.ceil(list.length / this.wallColumns)),
			});
		}
		const visible = Math.ceil((this.wallEl.clientHeight || 600) / this.wallRowHeight);
		const first = Math.max(0, Math.floor(this.wallEl.scrollTop / this.wallRowHeight) - 2);
		const last = Math.min(Math.ceil(list.length / this.wallColumns), first + visible + 4);
		if (!force && first === this.wallFirst && last === this.wallLast) return;
		this.wallFirst = first;
		this.wallLast = last;
		this.plugin.covers.forgetWaiting();
		this.wallRowsEl.empty();
		this.wallRowsEl.setCssProps({ "--encore-wall-first": String(first) });
		const end = Math.min(list.length, last * this.wallColumns);
		for (let index = first * this.wallColumns; index < end; index++) this.tile(list[index], index);
	}

	private tile(album: Album, index: number): void {
		const tile = this.wallRowsEl.createDiv({
			cls: "encore-tile",
			attr: { role: "button", tabindex: "0", "aria-label": `${album.title}, ${album.artist}` },
		});
		tile.dataset.index = String(index);
		const frame = tile.createDiv({ cls: "encore-cover" });
		const url = this.cover(album.tracks.find((track) => track.uri !== "") ?? album.tracks[0]);
		if (url !== "") {
			frame.createEl("img", { attr: { src: coverUrl(url, 300), alt: "", loading: "lazy" } });
		} else setIcon(frame, "disc-3");
		tile.createDiv({ cls: "encore-tile-title", text: album.title || "Untitled" });
		const count = album.tracks.length === 1 ? "" : ` · ${album.tracks.length} tracks`;
		const rating = album.rating > 0 ? ` · ★ ${album.rating.toFixed(1)}` : "";
		tile.createDiv({ cls: "encore-tile-sub", text: `${album.artist}${count}${rating}` });
	}

	/** Figures and bar lists of the list on screen; a bar narrows the list. */
	private renderOverview(): void {
		const el = this.overviewEl;
		el.empty();
		const summary = summarize(this.shown);
		const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
		const tiles = el.createDiv({ cls: "encore-stats" });
		const stat = (label: string, value: string): void => {
			const box = tiles.createDiv({ cls: "encore-stat" });
			box.createDiv({ cls: "encore-stat-value", text: value });
			box.createDiv({ cls: "encore-stat-label", text: label });
		};
		stat("Tracks", number.format(summary.tracks));
		stat("Artists", number.format(summary.artists));
		stat("Hours", number.format(Math.round(summary.hours)));
		stat("Rated", number.format(summary.rated));
		stat("Average rating", summary.rated === 0 ? "–" : `★ ${number.format(summary.averageRating)}`);

		const charts = el.createDiv({ cls: "encore-charts" });
		this.chart(charts, "Artists with the most tracks", summary.topArtists, (bar) => this.search(bar.label));
		this.chart(charts, "When you listened", summary.periods, (bar) => {
			this.filter.period = bar.label;
			this.periodEl.value = bar.label;
			this.mode = "list";
			this.apply(true);
		});
		this.chart(charts, "Your ratings", summary.ratings);
		this.chart(charts, "Released", summary.decades);
		this.chart(charts, "Genres", summary.topGenres, (bar) => this.search(bar.label));
	}

	private chart(parent: HTMLElement, title: string, bars: Bar[], pick?: (bar: Bar) => void): void {
		if (bars.every((bar) => bar.value === 0)) return;
		const section = parent.createDiv({ cls: "encore-chart" });
		section.createEl("h4", { cls: "encore-chart-title", text: title });
		const most = Math.max(...bars.map((bar) => bar.value));
		const number = new Intl.NumberFormat();
		for (const bar of bars) {
			const row = section.createDiv({ cls: "encore-bar-row" });
			row.setAttribute("aria-label", `${bar.label}: ${number.format(bar.value)} tracks`);
			if (pick) {
				row.addClass("is-clickable");
				row.setAttribute("role", "button");
				row.setAttribute("tabindex", "0");
				row.addEventListener("click", () => pick(bar));
				row.addEventListener("keydown", (event) => {
					if (event.key === "Enter" || event.key === " ") {
						event.preventDefault();
						pick(bar);
					}
				});
			}
			row.createDiv({ cls: "encore-bar-label", text: bar.label });
			const track = row.createDiv({ cls: "encore-bar-track" });
			if (bar.value > 0) {
				track.createDiv({ cls: "encore-bar-fill" }).setCssProps({ "--encore-share": String(bar.value / most) });
			}
			row.createDiv({ cls: "encore-bar-value", text: number.format(bar.value) });
		}
	}

	/** Plays a track: in the Spotify app, in the player below, or as a search on YouTube. */
	private play(track: Track): void {
		// The second click of a double-click does not play again.
		const now = Date.now();
		if (this.lastPlay.id === track.id && now - this.lastPlay.at < 700) return;
		this.lastPlay = { id: track.id, at: now };
		if (track.uri === "") {
			window.open(youtubeSearchUrl(track));
			return;
		}
		// The player takes tracks only; an episode or a local file goes to the app.
		if (!this.plugin.settings.playInside || spotifyEmbedUrl(track.uri) === "") {
			window.open(track.uri);
			return;
		}
		this.playingId = track.id;
		this.playerEl.empty();
		this.playerEl.removeClass("encore-hidden");
		this.playerEl.createEl("iframe", {
			cls: "encore-frame",
			attr: {
				src: spotifyEmbedUrl(track.uri),
				title: `Spotify player: ${track.title}`,
				allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
			},
		});
		const close = this.playerEl.createEl("button", {
			cls: "clickable-icon encore-player-close",
			attr: { "aria-label": "Close player" },
		});
		setIcon(close, "x");
		close.addEventListener("click", () => this.stop());
		if (this.mode === "list") this.paint(true);
	}

	private stop(): void {
		if (this.playingId === "" && this.playerEl.hasClass("encore-hidden")) return;
		this.playingId = "";
		this.playerEl.empty();
		this.playerEl.addClass("encore-hidden");
		if (this.mode === "list") this.paint(true);
	}

	/** Draws only the rows in view; a list of any length costs the same. */
	private paint(force: boolean): void {
		if (force) {
			const height = parseFloat(getComputedStyle(this.scrollerEl).getPropertyValue("--encore-row"));
			this.rowHeight = height > 0 ? height : FALLBACK_ROW_HEIGHT;
		}
		const top = this.scrollerEl.scrollTop;
		const visible = Math.ceil((this.scrollerEl.clientHeight || 600) / this.rowHeight);
		const first = Math.max(0, Math.floor(top / this.rowHeight) - BUFFER);
		const last = Math.min(this.shown.length, first + visible + 2 * BUFFER);
		if (!force && first === this.drawnFirst && last === this.drawnLast) return;
		this.drawnFirst = first;
		this.drawnLast = last;
		this.plugin.covers.forgetWaiting();
		this.rowsEl.empty();
		this.rowsEl.setCssProps({ "--encore-first": String(first) });
		for (let index = first; index < last; index++) this.row(this.shown[index], index);
	}

	private row(track: Track, index: number): void {
		const row = this.rowsEl.createDiv({ cls: "encore-row" });
		row.dataset.index = String(index);
		row.toggleClass("is-functional", track.functional);
		row.toggleClass("is-playing", track.id === this.playingId);

		const play = row.createDiv({ cls: "encore-c-play" }).createSpan({
			cls: "encore-play",
			attr: {
				role: "button",
				tabindex: "0",
				"aria-label": track.uri === "" ? "Search on YouTube" : "Play",
			},
		});
		const cover = this.cover(track);
		if (cover !== "") {
			play.addClass("has-cover");
			play.createEl("img", { attr: { src: coverUrl(cover, 64), alt: "", loading: "lazy" } });
		}
		setIcon(play.createSpan({ cls: "encore-play-icon" }), track.uri === "" ? "search" : "play");

		const title = row.createDiv({ cls: "encore-cell encore-c-title" });
		const line = title.createDiv({ cls: "encore-title" });
		line.createSpan({ cls: "encore-title-text", text: track.title || "Untitled" });
		if (track.kind !== "track") line.createSpan({ cls: "encore-tag", text: track.kind });
		if (track.note !== "") {
			const note = line.createSpan({ cls: "encore-note", attr: { "aria-label": track.note } });
			setIcon(note, "message-square");
		}
		title.createDiv({ cls: "encore-sub", text: track.artist });

		row.createDiv({ cls: "encore-cell encore-c-artist", text: track.artist });
		row.createDiv({ cls: "encore-cell encore-c-album", text: track.album });
		row.createDiv({ cls: "encore-cell encore-c-year", text: track.year });
		row.createDiv({ cls: "encore-cell encore-c-period", text: track.period });
		row.createDiv({ cls: "encore-cell encore-c-length", text: formatDuration(track.durationMs) });

		const stars = row.createDiv({ cls: "encore-cell encore-c-rating encore-stars" });
		for (let star = 1; star <= 5; star++) {
			const el = stars.createSpan({
				cls: "encore-star",
				text: "★",
				attr: {
					role: "button",
					tabindex: "0",
					"aria-label": `Rate ${star} of 5`,
					"aria-pressed": String(star === track.rating),
				},
			});
			el.dataset.star = String(star);
			el.toggleClass("is-on", star <= track.rating);
		}
	}

	/** The element an event started on; events on the list always start on one. */
	private elementOf(target: EventTarget | null): Element | null {
		return target as Element | null;
	}

	private trackOf(target: EventTarget | null): Track | null {
		const row = this.elementOf(target)?.closest<HTMLElement>(".encore-row");
		const index = Number(row?.dataset.index ?? "-1");
		return this.shown[index] ?? null;
	}

	private onRowClick(event: Event): void {
		const track = this.trackOf(event.target);
		if (!track) return;
		if (this.elementOf(event.target)?.closest(".encore-play")) {
			this.play(track);
			return;
		}
		const star = Number(this.elementOf(event.target)?.closest<HTMLElement>(".encore-star")?.dataset.star ?? "0");
		if (star === 0) return;
		// Tapping the rating it already has clears it.
		void this.plugin.saveVerdict(track, track.rating === star ? 0 : star, track.note);
	}

	private openMenu(track: Track, event: MouseEvent): void {
		const menu = new Menu();
		const url = spotifyUrl(track.uri);
		menu.addItem((item) =>
			item
				.setTitle(track.uri === "" ? "Search on YouTube" : "Play")
				.setIcon(track.uri === "" ? "search" : "play")
				.onClick(() => this.play(track)),
		);
		if (url === "") {
			menu.addItem((item) =>
				item
					.setTitle("Search in Spotify")
					.setIcon("search")
					.onClick(() => window.open(spotifySearchUri(track))),
			);
		}
		if (url !== "") {
			menu.addItem((item) =>
				item
					.setTitle("Open in Spotify")
					.setIcon("external-link")
					.onClick(() => window.open(url)),
			);
			menu.addItem((item) =>
				item
					.setTitle("Copy Spotify web link")
					.setIcon("link")
					.onClick(() => {
						void navigator.clipboard.writeText(url);
						new Notice("Copied the Spotify link.");
					}),
			);
		}
		menu.addItem((item) =>
			item
				.setTitle("Copy artist and title")
				.setIcon("copy")
				.onClick(() => {
					void navigator.clipboard.writeText([track.artist, track.title].filter(Boolean).join(" - "));
				}),
		);
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(track.note === "" ? "Add note" : "Edit note")
				.setIcon("message-square")
				.onClick(() => new NoteModal(this.app, this.plugin, track).open()),
		);
		if (track.rating > 0) {
			menu.addItem((item) =>
				item
					.setTitle("Clear rating")
					.setIcon("star-off")
					.onClick(() => void this.plugin.saveVerdict(track, 0, track.note)),
			);
		}
		menu.showAtMouseEvent(event);
	}
}

/** Your own words about one track, saved with its rating. */
class NoteModal extends Modal {
	private readonly plugin: Encore;
	private readonly track: Track;

	constructor(app: App, plugin: Encore, track: Track) {
		super(app);
		this.plugin = plugin;
		this.track = track;
	}

	onOpen(): void {
		const { track } = this;
		this.setTitle([track.artist, track.title].filter(Boolean).join(" - "));
		const area = this.contentEl.createEl("textarea", {
			cls: "encore-note-input",
			attr: { rows: "4", "aria-label": "Note" },
		});
		area.value = track.note;
		const save = (): void => {
			void this.plugin.saveVerdict(track, track.rating, area.value.trim().replace(/\s*\n\s*/g, " "));
			this.close();
		};
		area.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
		});
		new Setting(this.contentEl).addButton((button) => button.setButtonText("Save").setCta().onClick(save));
		area.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
