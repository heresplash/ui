// The plugin as the editor imports it: dist/plugin/ (plugin.json, the
// template symbols `library.json` — drawn by templates/build-library.mjs — and the
// entry script with the core and controlwrap bundled in — without the
// controller tables, see below).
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
for (const file of ["plugin.json", "library.json"]) cpSync(join(root, "plugin", file), join(out, file));
/**
 * gamepad_standardizer ships a controller table per OS for its "bundled"
 * mode; a one-file bundle would carry all five (1 MB). They stay out: the
 * library's default mode downloads SDL_GameControllerDB from GitHub the
 * first time a pad that is not a standard one is plugged in, and keeps it
 * in localStorage.
 */
const noBundledTables = {
	name: "no-bundled-controller-tables",
	setup(b) {
		b.onResolve({ filter: /^\.\/(windows|macos|linux|android|ios)-[\w-]+\.js$/ }, (args) => (/gamepad_standardizer/.test(args.importer) ? { path: args.path, namespace: "no-table" } : undefined));
		b.onLoad({ filter: /.*/, namespace: "no-table" }, () => ({ contents: `throw new Error("The UI plugin leaves gamepad_standardizer's bundled controller tables out: keep configureDB on its default (fetch).");`, loader: "js" }));
	},
};

await build({
	entryPoints: [join(root, "src/pixi/Ui.ts")],
	outfile: join(out, "scripts/Ui.js"),
	bundle: true,
	format: "esm",
	target: "es2020",
	external: ["pixi.js", "pixi-heresplash"],
	alias: { controlwrap: join(controlwrap, "dist/controlwrap.mjs") },
	nodePaths: [join(controlwrap, "node_modules")],
	plugins: [noBundledTables],
	legalComments: "none",
	logLevel: "warning",
});
