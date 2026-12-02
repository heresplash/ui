// The plugin as the editor imports it: dist/plugin/ (plugin.json + the
// entry script with the core and controlwrap bundled in).
//   CONTROLWRAP=<repo> overrides where controlwrap is read from.
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const controlwrap = resolve(process.env.CONTROLWRAP ?? join(root, "../../hocti_projects/domgameonline/libs/controlwrap"));
const out = join(root, "dist/plugin");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "scripts"), { recursive: true });
cpSync(join(root, "plugin/plugin.json"), join(out, "plugin.json"));
await build({
	entryPoints: [join(root, "src/pixi/Ui.ts")],
	outfile: join(out, "scripts/Ui.js"),
	bundle: true,
	format: "esm",
	target: "es2020",
	external: ["pixi.js", "pixi-heresplash"],
	alias: { controlwrap: join(controlwrap, "dist/controlwrap.mjs") },
	nodePaths: [join(controlwrap, "node_modules")],
	legalComments: "none",
	logLevel: "warning",
});
