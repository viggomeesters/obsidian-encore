import { PluginSettingTab, Setting, type App, type SettingDefinitionItem } from "obsidian";
import { DEFAULT_SETTINGS } from "./config.ts";
import type Encore from "./main.ts";

interface Row {
	name: string;
	desc: string;
	render: (setting: Setting) => void;
}

/**
 * Obsidian 1.13 and later draw the tab from getSettingDefinitions(), which
 * also puts every setting in the settings search; older versions call display().
 */
export class EncoreSettingTab extends PluginSettingTab {
	private readonly plugin: Encore;

	constructor(app: App, plugin: Encore) {
		super(app, plugin);
		this.plugin = plugin;
	}

	private rows(): Row[] {
		const { settings } = this.plugin;
		const pathRow = (key: "catalogPath" | "verdictPath") => (setting: Setting): void => {
			setting.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS[key])
					.setValue(settings[key])
					.onChange(async (value) => {
						settings[key] = value.trim() || DEFAULT_SETTINGS[key];
						await this.plugin.saveSettings();
					}),
			);
		};
		const toggleRow = (key: "playInside" | "covers") => (setting: Setting): void => {
			setting.addToggle((toggle) =>
				toggle.setValue(settings[key]).onChange(async (value) => {
					settings[key] = value;
					await this.plugin.saveSettings();
				}),
			);
		};
		return [
			{
				name: "Catalog file",
				desc: "Path in your vault of the CSV with your tracks, such as a Spotify playlist export. Encore only reads it.",
				render: pathRow("catalogPath"),
			},
			{
				name: "Ratings file",
				desc: "Path of the CSV where your ratings and notes go. Encore makes it on your first rating and only ever adds lines.",
				render: pathRow("verdictPath"),
			},
			{
				name: "Show background sound",
				desc: "List the rows the catalog marks as functional (white noise, sleep music) too.",
				render: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(settings.showFunctional).onChange(async (value) => {
							settings.showFunctional = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				name: "Play in Encore",
				desc: "Off: the play button opens the track in the Spotify app. On: it plays in a Spotify player at the bottom of the library. That player is loaded from Spotify over the internet, and Spotify sees which track you play; without a Spotify login in it you hear a preview.",
				render: toggleRow("playInside"),
			},
			{
				name: "Album covers",
				desc: "Looks up the cover of each track on screen at Spotify, once, and shows the images from Spotify's servers. Only the addresses are kept, in the plugin's folder. Off: Encore makes no network requests for covers.",
				render: toggleRow("covers"),
			},
		];
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.rows();
	}

	display(): void {
		this.containerEl.empty();
		for (const row of this.rows()) {
			row.render(new Setting(this.containerEl).setName(row.name).setDesc(row.desc));
		}
	}
}
