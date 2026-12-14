// Remakes docs/images/ from a running Obsidian test vault. See docs/screenshots.md.
//
//   node scripts/screenshots.mjs <remote debugging port> [catalog path] [ratings path]
//
// Obsidian must run with --remote-debugging-port=<port>, with this plugin enabled and the
// made-up catalog of test/fixtures/ in the vault. The script points the running plugin at that
// catalog (in memory only), opens a fresh library tab, captures it in the light theme, closes
// the tab and puts the theme, the sidebars and the paths back. It writes no notes, no CSV and
// no plugin settings; Obsidian itself saves the theme switch and the workspace as it goes.
// Needs Node 22 or newer.
import { writeFileSync } from "node:fs";

const [port, catalog = "fixtures/encore/demo/catalog.csv", ratings = "fixtures/encore/demo/ratings.csv"] =
	process.argv.slice(2);
if (!port) {
	console.error("usage: node scripts/screenshots.mjs <remote debugging port> [catalog path] [ratings path]");
	process.exit(1);
}
const out = new URL("../docs/images/", import.meta.url);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === "page" && t.url.startsWith("app://obsidian.md"));
if (!page) throw new Error("no Obsidian window on that port");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	ws.onopen = resolve;
	ws.onerror = () => reject(new Error("could not connect to the Obsidian window"));
});
let id = 0;
const send = (method, params = {}) =>
	new Promise((resolve, reject) => {
		const my = ++id;
		const on = (message) => {
			const data = JSON.parse(message.data);
			if (data.id !== my) return;
			ws.removeEventListener("message", on);
			if (data.error) reject(new Error(data.error.message));
			else resolve(data.result);
		};
		ws.addEventListener("message", on);
		ws.send(JSON.stringify({ id: my, method, params }));
	});
const run = async (expression) => {
	const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
	if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "eval failed");
	return r.result.value;
};

// 1200 device pixels wide: 1000 CSS pixels at 1.2, wide enough for every column and
// high enough for twelve whole rows.
await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 659, deviceScaleFactor: 1.2, mobile: false });
try {
	// What is changed is noted in the window first, so the restore below also works after a failure.
	await run(`(async () => {
		const plugin = app.plugins.plugins["encore"];
		if (!plugin) throw new Error("Encore is not enabled in this vault");
		window.encoreShot = {
			theme: app.vault.getConfig("theme") ?? "obsidian",
			left: app.workspace.leftSplit.collapsed,
			right: app.workspace.rightSplit.collapsed,
			settings: { ...plugin.settings },
		};
		plugin.settings.catalogPath = ${JSON.stringify(catalog)};
		plugin.settings.verdictPath = ${JSON.stringify(ratings)};
		await plugin.reload();
		// A fresh view: no search text or filter, sorted by artist.
		app.workspace.detachLeavesOfType("encore-library");
		app.commands.executeCommandById("encore:open-library");
		await sleep(300);
		app.workspace.leftSplit.collapse();
		app.workspace.rightSplit.collapse();
	})()`);
	for (const [file, theme] of [["library-light.png", "moonstone"]]) {
		const clip = await run(`(async () => {
			app.changeTheme("${theme}");
			await sleep(700);
			const leaf = app.workspace.getLeavesOfType("encore-library")[0];
			if (!leaf) throw new Error("the library did not open");
			if (!leaf.view.contentEl.querySelector(".encore-rows .encore-row")) throw new Error("the list is empty: is the made-up catalog in the vault?");
			const r = leaf.view.contentEl.getBoundingClientRect();
			// Four pixels in from the top: the theme draws its marker of the active tab there.
			return { x: r.x, y: r.y + 4, width: r.width, height: r.height - 4, scale: 1 };
		})()`);
		const shot = await send("Page.captureScreenshot", { format: "png", clip });
		writeFileSync(new URL(file, out), Buffer.from(shot.data, "base64"));
		console.log(`wrote docs/images/${file}`);
	}
} finally {
	try {
		await run(`(async () => {
			const state = window.encoreShot;
			if (!state) return;
			delete window.encoreShot;
			const plugin = app.plugins.plugins["encore"];
			Object.assign(plugin.settings, state.settings);
			await plugin.reload();
			app.workspace.detachLeavesOfType("encore-library");
			app.changeTheme(state.theme);
			if (!state.left) app.workspace.leftSplit.expand();
			if (!state.right) app.workspace.rightSplit.expand();
		})()`);
	} finally {
		await send("Emulation.clearDeviceMetricsOverride");
		ws.close();
	}
}
