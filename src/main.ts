import { debounce, moment, normalizePath, Notice, Plugin, TFile, type TAbstractFile } from "obsidian";
import { normalizeSettings, type EncoreSettings } from "./config.ts";
import {
	appendVerdict,
	applyVerdicts,
	readCatalog,
	readVerdicts,
	spotifyUriList,
	type Track,
} from "./model.ts";
import { CoverStore } from "./covers.ts";
import { EncoreSettingTab } from "./settings.ts";
import { LIBRARY_VIEW, LibraryView } from "./view.ts";

export default class Encore extends Plugin {
	settings: EncoreSettings = normalizeSettings(undefined);

	/** Every track of the catalog, with the current verdicts applied. */
	tracks: Track[] = [];
	/** False while there is no catalog file at the configured path. */
	hasCatalog = false;
	/** False until the files were read for the first time. */
	loaded = false;

	/** Cover addresses; asked for only while the covers setting is on. */
	readonly covers = new CoverStore(
		this,
		() => this.settings.covers,
		() => this.coversFound(),
	);
	private readonly coversFound = debounce(
		() => {
			for (const leaf of this.app.workspace.getLeavesOfType(LIBRARY_VIEW)) {
				if (leaf.view instanceof LibraryView) leaf.view.repaint();
			}
		},
		400,
		false,
	);

	/** Saves run one after the other, so two quick ratings cannot collide. */
	private saving: Promise<void> = Promise.resolve();
	/** When this plugin last wrote the ratings file; that change needs no reload. */
	private ownWrite = 0;
	private loadCount = 0;

	async onload(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
		await this.covers.load();
		this.registerView(LIBRARY_VIEW, (leaf) => new LibraryView(leaf, this));
		this.addRibbonIcon("music", "Open music library", () => void this.openLibrary());
		this.addCommand({
			id: "open-library",
			name: "Open library",
			callback: () => void this.openLibrary(),
		});
		this.addCommand({
			id: "copy-spotify-links",
			name: "Copy Spotify links of the list on screen",
			checkCallback: (checking) => {
				const view = this.app.workspace.getLeavesOfType(LIBRARY_VIEW)[0]?.view;
				if (!(view instanceof LibraryView)) return false;
				if (!checking) void this.copySpotifyLinks(view.visibleTracks());
				return true;
			},
		});
		this.addSettingTab(new EncoreSettingTab(this.app, this));

		const reload = debounce(() => void this.reload(), 300, true);
		const watch = (file: TAbstractFile, oldPath?: string): void => {
			const paths = [this.catalogPath(), this.verdictPath()];
			if (file.path === this.verdictPath() && Date.now() - this.ownWrite < 1500) return;
			if (paths.includes(file.path) || (oldPath !== undefined && paths.includes(oldPath))) reload();
		};
		this.registerEvent(this.app.vault.on("modify", watch));
		this.registerEvent(this.app.vault.on("create", watch));
		this.registerEvent(this.app.vault.on("delete", watch));
		this.registerEvent(this.app.vault.on("rename", watch));
		this.app.workspace.onLayoutReady(() => void this.reload());
	}

	onunload(): void {
		this.covers.flush();
	}

	catalogPath(): string {
		return normalizePath(this.settings.catalogPath);
	}

	verdictPath(): string {
		return normalizePath(this.settings.verdictPath);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.reloadSoon();
	}

	/** After typing in a path: wait until the typing stops. */
	private readonly reloadSoon = debounce(() => void this.reload(), 600, true);

	private async readFile(path: string): Promise<string | null> {
		const file = this.app.vault.getAbstractFileByPath(path);
		return file instanceof TFile ? this.app.vault.cachedRead(file) : null;
	}

	/** Reads both files again and repaints every open library. */
	async reload(): Promise<void> {
		const turn = ++this.loadCount;
		const catalog = await this.readFile(this.catalogPath());
		const verdicts = (await this.readFile(this.verdictPath())) ?? "";
		// A slower, older read must not replace a newer one.
		if (turn !== this.loadCount) return;
		this.hasCatalog = catalog !== null;
		this.tracks = catalog === null ? [] : readCatalog(catalog);
		applyVerdicts(this.tracks, readVerdicts(verdicts));
		this.loaded = true;
		this.refreshViews();
	}

	private refreshViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(LIBRARY_VIEW)) {
			if (leaf.view instanceof LibraryView) leaf.view.refresh();
		}
	}

	/** Adds a line to the verdict file; the catalog is never written. */
	saveVerdict(track: Track, rating: number, note: string): Promise<void> {
		this.saving = this.saving.then(() => this.writeVerdict(track, rating, note));
		return this.saving;
	}

	private async writeVerdict(track: Track, rating: number, note: string): Promise<void> {
		// Latin digits whatever the language of the app.
		const verdict = { date: moment().locale("en").format("YYYY-MM-DD"), id: track.id, rating, note };
		const path = this.verdictPath();
		if (path === this.catalogPath()) {
			new Notice("The ratings file is the same as the catalog. Set another path in the settings of Encore.");
			return;
		}
		try {
			const file = this.app.vault.getAbstractFileByPath(path);
			this.ownWrite = Date.now();
			if (file instanceof TFile) {
				let refused = false;
				await this.app.vault.process(file, (text) => {
					const next = appendVerdict(text, verdict);
					refused = next === null;
					return next ?? text;
				});
				if (refused) {
					new Notice(`${path} is not a ratings file: its first line needs the columns id and rating.`);
					return;
				}
			} else {
				const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
				if (folder !== "" && !this.app.vault.getAbstractFileByPath(folder)) {
					await this.app.vault.createFolder(folder);
				}
				await this.app.vault.create(path, appendVerdict("", verdict) ?? "");
			}
			this.ownWrite = Date.now();
		} catch (error) {
			console.error("Encore: could not save the rating", error);
			new Notice(`Could not save to ${path}.`);
			return;
		}
		track.rating = rating;
		track.note = note;
		track.ratedOn = verdict.date;
		for (const leaf of this.app.workspace.getLeavesOfType(LIBRARY_VIEW)) {
			if (leaf.view instanceof LibraryView) leaf.view.repaint();
		}
	}

	async copySpotifyLinks(tracks: Track[]): Promise<void> {
		const links = spotifyUriList(tracks);
		if (links === "") {
			new Notice("No track in this list has a Spotify link.");
			return;
		}
		await navigator.clipboard.writeText(links);
		const count = links.split("\n").length;
		new Notice(`Copied ${count} Spotify ${count === 1 ? "link" : "links"}. Paste them into a playlist in the Spotify app.`);
	}

	async openLibrary(): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(LIBRARY_VIEW)[0] ?? workspace.getLeaf("tab");
		await leaf.setViewState({ type: LIBRARY_VIEW, active: true });
		await workspace.revealLeaf(leaf);
	}
}
