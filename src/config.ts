export interface EncoreSettings {
	/** Vault path of the catalog CSV. */
	catalogPath: string;
	/** Vault path of the CSV that holds ratings and notes. */
	verdictPath: string;
	/** Show background sound (rows marked functional) from the start. */
	showFunctional: boolean;
}

export const DEFAULT_SETTINGS: EncoreSettings = {
	catalogPath: "Encore/catalog.csv",
	verdictPath: "Encore/ratings.csv",
	showFunctional: false,
};

export function normalizeSettings(data: unknown): EncoreSettings {
	const raw = (data ?? {}) as Partial<Record<keyof EncoreSettings, unknown>>;
	const path = (value: unknown, fallback: string): string =>
		typeof value === "string" && value.trim() !== "" ? value.trim().replace(/^\/+/, "") : fallback;
	return {
		catalogPath: path(raw.catalogPath, DEFAULT_SETTINGS.catalogPath),
		verdictPath: path(raw.verdictPath, DEFAULT_SETTINGS.verdictPath),
		showFunctional: raw.showFunctional === true,
	};
}
