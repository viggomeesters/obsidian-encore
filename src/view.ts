import { ItemView, Menu, Modal, Notice, Setting, setIcon, type App, type WorkspaceLeaf } from "obsidian";
import type Encore from "./main.ts";
import {
	facets,
	filterTracks,
	formatDuration,
	NO_FILTER,
	sortTracks,
	spotifyUrl,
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
		this.paint(true);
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
		await Promise.resolve();
	}

	private build(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass("encore");

		const bar = root.createDiv({ cls: "encore-bar" });
		const search = bar.createEl("input", {
			cls: "encore-search",
			type: "search",
			attr: { placeholder: "Search title, artist, album or playlist", "aria-label": "Search" },
		});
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

		const functional = bar.createEl("label", { cls: "encore-check" });
		const box = functional.createEl("input", { type: "checkbox" });
		box.checked = this.filter.showFunctional;
		functional.createSpan({ text: "Background sound" });
		box.addEventListener("change", () => {
			this.filter.showFunctional = box.checked;
			this.apply(true);
		});

		const copy = bar.createEl("button", {
			cls: "clickable-icon encore-copy",
			attr: { "aria-label": "Copy Spotify links of this list" },
		});
		setIcon(copy, "clipboard-copy");
		copy.addEventListener("click", () => void this.plugin.copySpotifyLinks(this.shown));

		this.countEl = root.createDiv({ cls: "encore-count" });

		// The header sits inside the scroller (sticky), so its columns line up
		// with the rows whether or not the scrollbar takes room.
		this.scrollerEl = root.createDiv({ cls: "encore-scroller" });
		this.headEl = this.scrollerEl.createDiv({ cls: "encore-row encore-head" });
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
		this.emptyEl = root.createDiv({ cls: "encore-empty" });

		this.scrollerEl.addEventListener("scroll", () => this.paint(false), { passive: true });
		this.rowsEl.addEventListener("click", (event) => this.onRowClick(event));
		this.rowsEl.addEventListener("keydown", (event) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			if (!this.elementOf(event.target)?.closest(".encore-star")) return;
			event.preventDefault();
			this.onRowClick(event);
		});
		this.rowsEl.addEventListener("contextmenu", (event) => {
			const track = this.trackOf(event.target);
			if (!track) return;
			event.preventDefault();
			this.openMenu(track, event);
		});
		this.observer = new ResizeObserver(() => this.paint(true));
		this.observer.observe(this.scrollerEl);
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

	/** Called when the files changed: new menus, then the list. */
	refresh(): void {
		if (!this.scrollerEl) return;
		const found = facets(this.plugin.tracks);
		this.filter.period = this.fill(this.periodEl, "Any time", found.periods, this.filter.period);
		this.filter.source = this.fill(this.sourceEl, "Any source", found.sources, this.filter.source);
		this.filter.kind = this.fill(this.kindEl, "Any kind", found.kinds, this.filter.kind);
		this.sourceEl.toggleClass("encore-hidden", found.sources.length < 2);
		this.kindEl.toggleClass("encore-hidden", found.kinds.length < 2);
		this.periodEl.toggleClass("encore-hidden", found.periods.length < 2);
		this.apply(false);
	}

	/** Filters and sorts again; `toTop` after the user changed what is shown. */
	private apply(toTop: boolean): void {
		const { tracks, hasCatalog, loaded } = this.plugin;
		this.shown = sortTracks(filterTracks(tracks, this.filter), this.sort);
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
		this.emptyEl.toggleClass("encore-hidden", this.shown.length > 0);
		this.scrollerEl.toggleClass("encore-hidden", this.shown.length === 0);
		this.sizerEl.setCssProps({ "--encore-total": String(this.shown.length) });
		if (toTop) this.scrollerEl.scrollTop = 0;
		this.paint(true);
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
		this.rowsEl.empty();
		this.rowsEl.setCssProps({ "--encore-first": String(first) });
		for (let index = first; index < last; index++) this.row(this.shown[index], index);
	}

	private row(track: Track, index: number): void {
		const row = this.rowsEl.createDiv({ cls: "encore-row" });
		row.dataset.index = String(index);
		row.toggleClass("is-functional", track.functional);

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
		const star = Number(this.elementOf(event.target)?.closest<HTMLElement>(".encore-star")?.dataset.star ?? "0");
		if (star === 0) return;
		// Tapping the rating it already has clears it.
		void this.plugin.saveVerdict(track, track.rating === star ? 0 : star, track.note);
	}

	private openMenu(track: Track, event: MouseEvent): void {
		const menu = new Menu();
		const url = spotifyUrl(track.uri);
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
