// Album covers: looked up once per album at Spotify's public oEmbed address,
// only when the setting is on. The images themselves stay on Spotify's
// servers; the plugin keeps a small file of addresses.
import { debounce, normalizePath, requestUrl, type Plugin } from "obsidian";
import { coverKey, type Track } from "./model.ts";

const MAX_AT_ONCE = 3;
/** A lookup that keeps failing is given up for this session. */
const MAX_TRIES = 3;
/** After a failure (offline, too many requests) nothing is asked for a while. */
const PAUSE_MS = 60_000;

export class CoverStore {
	/** Cover key → image address; an empty string when Spotify has none. */
	private known = new Map<string, string>();
	private waiting: { key: string; uri: string }[] = [];
	private asked = new Set<string>();
	private tries = new Map<string, number>();
	private pausedUntil = 0;
	private busy = 0;
	private readonly plugin: Plugin;
	private readonly enabled: () => boolean;
	private readonly onFound: () => void;

	constructor(plugin: Plugin, enabled: () => boolean, onFound: () => void) {
		this.plugin = plugin;
		this.enabled = enabled;
		this.onFound = onFound;
	}

	private path(): string {
		return normalizePath(`${this.plugin.manifest.dir ?? ""}/covers.json`);
	}

	async load(): Promise<void> {
		try {
			const adapter = this.plugin.app.vault.adapter;
			if (!(await adapter.exists(this.path()))) return;
			const data = JSON.parse(await adapter.read(this.path())) as unknown;
			if (typeof data !== "object" || data === null) return;
			for (const [key, value] of Object.entries(data)) {
				if (typeof value === "string") this.known.set(key, value);
			}
		} catch (error) {
			console.error("Encore: could not read the cover addresses", error);
		}
	}

	private unsaved = false;

	private write(): void {
		if (!this.unsaved) return;
		this.unsaved = false;
		void this.plugin.app.vault.adapter
			.write(this.path(), JSON.stringify(Object.fromEntries(this.known)))
			.catch((error: unknown) => console.error("Encore: could not save the cover addresses", error));
	}

	private readonly save = debounce(() => this.write(), 2000, false);

	/** On unload: what was found in the last seconds is written at once. */
	flush(): void {
		this.forgetWaiting();
		this.write();
	}

	/** The address when known; otherwise asks for it and returns an empty string. */
	get(track: Track): string {
		const key = coverKey(track);
		const known = this.known.get(key);
		if (known !== undefined) return known;
		if (
			/^spotify:(track|album):/.test(track.uri) &&
			!this.asked.has(key) &&
			(this.tries.get(key) ?? 0) < MAX_TRIES
		) {
			this.asked.add(key);
			this.waiting.push({ key, uri: track.uri });
			this.next();
		}
		return "";
	}

	/** Drops what was asked for but not started: the list scrolled on. */
	forgetWaiting(): void {
		for (const item of this.waiting) this.asked.delete(item.key);
		this.waiting = [];
	}

	private next(): void {
		if (!this.enabled() || Date.now() < this.pausedUntil) {
			this.forgetWaiting();
			return;
		}
		while (this.busy < MAX_AT_ONCE) {
			const item = this.waiting.shift();
			if (!item) return;
			this.busy++;
			void this.fetch(item.key, item.uri).finally(() => {
				this.busy--;
				this.next();
			});
		}
	}

	private async fetch(key: string, uri: string): Promise<void> {
		try {
			const reply = await requestUrl({
				url: `https://open.spotify.com/oembed?url=${encodeURIComponent(uri)}`,
				throw: false,
			});
			if (reply.status === 404) this.known.set(key, "");
			else if (reply.status === 200) {
				const image = (reply.json as { thumbnail_url?: unknown }).thumbnail_url;
				this.known.set(key, typeof image === "string" && image.startsWith("https://") ? image : "");
			} else {
				this.failed(key);
				return;
			}
			this.unsaved = true;
			this.save();
			this.onFound();
		} catch {
			this.failed(key);
		}
	}

	/** Busy or offline: wait a while, and give up on this cover after a few tries. */
	private failed(key: string): void {
		this.tries.set(key, (this.tries.get(key) ?? 0) + 1);
		this.asked.delete(key);
		this.pausedUntil = Date.now() + PAUSE_MS;
	}
}
