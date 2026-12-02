// Draws the template symbols in the editor and writes them as the plugin's
// Library (plugin/library.json). Run after changing templates/kit.mjs,
// then `pnpm build`:
//   HM05_URL=<an editor dev server> node templates/build-library.mjs
// (`DEMOS=<the demos checkout>` when it is not ../demos; SHOT=<png> for a picture of the kit)
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildKit, enablePluginBare } from "./kit.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { openEditor } = await import(pathToFileURL(join(resolve(process.env.DEMOS ?? join(ROOT, "../demos")), "_tools/editor.mjs")).href);

const ed = await openEditor({ width: 1280, height: 720 });
try {
	await ed.newFile("UI Kit", { width: 960, height: 540, fps: 30, background: "#10172a" });
	await enablePluginBare(ed);
	const kit = await buildKit(ed);
	const text = await ed.eval((ids) => window.hm05.libraryItems(ids), Object.values(kit));
	const items = JSON.parse(text);
	writeFileSync(join(ROOT, "plugin/library.json"), `${JSON.stringify(items, null, "\t")}\n`);
	console.log(`plugin/library.json: ${Object.keys(items.symbols).length} symbols (${Object.keys(kit).join(", ")})`);
	if (ed.errors.filter((e) => !/502/.test(e)).length) throw new Error("editor errors: " + ed.errors.join("\n"));
} finally {
	await ed.close();
}
