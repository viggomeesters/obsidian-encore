// CSV as spreadsheets and Spotify exports write it (RFC 4180): quoted cells,
// doubled quotes, line breaks inside quotes, an optional byte order mark.

export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = "";
	let quoted = false;
	let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
	const endRow = (): void => {
		row.push(cell);
		cell = "";
		if (row.length > 1 || row[0] !== "") rows.push(row);
		row = [];
	};
	for (; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch !== '"') cell += ch;
			else if (text[i + 1] === '"') {
				cell += '"';
				i++;
			} else quoted = false;
		} else if (ch === '"') quoted = true;
		else if (ch === ",") {
			row.push(cell);
			cell = "";
		} else if (ch === "\n") endRow();
		else if (ch === "\r") {
			// A lone carriage return ends a row too (old Mac line endings).
			if (text[i + 1] !== "\n") endRow();
		} else cell += ch;
	}
	if (cell !== "" || row.length > 0) endRow();
	return rows;
}

/** Rows as objects keyed by the header row; header names are trimmed. */
export function parseCsvObjects(text: string): Record<string, string>[] {
	const [header, ...rows] = parseCsv(text);
	if (!header) return [];
	const keys = header.map((key) => key.trim());
	return rows.map((row) => {
		const record: Record<string, string> = {};
		keys.forEach((key, index) => {
			record[key] = row[index] ?? "";
		});
		return record;
	});
}

export function csvLine(cells: string[]): string {
	return cells
		.map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
		.join(",");
}
