// The template symbols of the UI kit, drawn through the editor's own
// commands (`ed` = demos/_tools/editor.mjs `openEditor()`), in the open
// document. Each template is a symbol whose INPUTS are its whole contract
// with the plugin: the entry script writes `focus`, `down`, `on`, `ratio`
// … into them, and layers inside follow by binds. Change the art and the
// binds as you like; keep the Inputs you still want to hear about.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PLUGIN = "ui";
export const COLORS = { face: "#34467f", faceOn: "#4f6fd0", off: "#4a4f66", ring: "#ffd166", ink: "#ffffff", dim: "#9aa0b8", well: "#141a30", fill: "#3ddc84" };

const roundRect = (x, y, w, h, r, n = 6) => {
	const pts = [];
	const corner = (cx, cy, a0) => {
		for (let i = 0; i <= n; i++) {
			const a = a0 + (i / n) * (Math.PI / 2);
			pts.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
		}
	};
	corner(x + w - r, y + r, -Math.PI / 2);
	corner(x + w - r, y + h - r, 0);
	corner(x + r, y + h - r, Math.PI / 2);
	corner(x + r, y + r, Math.PI);
	return pts;
};
const frame = (x, y, w, h, r, t) => [roundRect(x - t, y - t, w + 2 * t, h + 2 * t, r + t), roundRect(x, y, w, h, r).reduceRight((acc, _v, i, a) => (i % 2 ? acc : [...acc, a[i], a[i + 1]]), [])];

function textFiles(dir, base = dir, out = {}) {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) textFiles(path, base, out);
		else out[relative(base, path).split("\\").join("/")] = readFileSync(path, "utf8");
	}
	return out;
}

/** the template symbols by role → the name each has in the Library folder "ui" */
export const TEMPLATES = { button: "Button", hold: "Hold Button", toggle: "Toggle", radio: "Radio", tab: "Tab", slider: "Slider", selector: "Selector", choices: "Selector Row", peek: "Selector Peek", dropdown: "Dropdown", text: "Text Field", area: "Text Area", key: "Key Row", html: "HTML View", list: "List", row: "List Row", scroll: "Scroll View" };

/**
 * Installs the built plugin (`pnpm build` → dist/plugin) and enables it in
 * the open document: its fields, its entry script and its template
 * symbols (Library › ui) → the templates' ids by role.
 */
export async function enablePlugin(ed) {
	await ed.run("plugin.import", textFiles(join(ROOT, "dist/plugin")));
	await ed.run("plugin.enable", PLUGIN);
	const library = Object.values((await ed.doc()).library);
	return Object.fromEntries(
		Object.entries(TEMPLATES).map(([role, name]) => {
			const symbol = library.find((s) => s.name === name && s.folder === FOLDER);
			if (!symbol) throw new Error(`The UI plugin did not bring the template "${name}"`);
			return [role, symbol.id];
		})
	);
}

/** the plugin without its Library — only for drawing that Library (build-library.mjs) */
export async function enablePluginBare(ed) {
	const files = textFiles(join(ROOT, "dist/plugin"));
	const { library: _none, ...manifest } = JSON.parse(files["plugin.json"]);
	delete files["library.json"];
	await ed.run("plugin.import", { ...files, "plugin.json": JSON.stringify(manifest) });
	await ed.run("plugin.enable", PLUGIN);
}

/** the small helpers every kit / demo build needs, on the edited timeline */
export function tools(ed) {
	const keys = async () => (await ed.elements()).map((e) => e.key);
	const newest = async (before) => (await ed.elements()).find((e) => !before.includes(e.key));
	const t = {
		async newLayer(name, type = "vector") {
			await ed.run("layer.add", type);
			const id = (await ed.state()).activeLayerId;
			await ed.run("layer.rename", id, name);
			return id;
		},
		shape: (rings, fill, stroke) => ed.run("draw.addShape", { rings: Array.isArray(rings[0]) ? rings : [rings], fill, ...(stroke ? { stroke } : {}) }),
		async text(x, y, w, s, { size = 20, bold = true, color = COLORS.ink, align = "left" } = {}) {
			await ed.run("editor.set", { fontSize: size, textBold: bold, textAlign: align });
			await ed.run("color.setPrimary", color);
			await ed.run("draw.addText", x, y, w, s);
			await ed.run("selection.deselect");
		},
		/** the object just made gets an OBJECT layer named `name` → that layer's id */
		async own(before, name) {
			const el = await newest(before);
			await ed.run("selection.set", [el.key]);
			await ed.run("instance.setName", name);
			await ed.run("selection.deselect");
			const layerId = (await ed.state()).layers.find((l) => l.name === name).id;
			return { layerId, elementId: el.key.split("/")[1], key: el.key };
		},
		/** a symbol drawn by `draw()` around its own (0, 0) → its id */
		async symbol(name, draw, folder) {
			await ed.run("symbol.new", name);
			const id = (await ed.state()).editingSymbol;
			await draw(id);
			await ed.run("selection.deselect");
			await ed.run("symbol.closeTab");
			if (folder) await ed.run("symbol.setFolder", [id], folder);
			return id;
		},
		/** an instance on a new object layer `name` → {layerId, elementId} */
		async place(symbolId, x, y, name) {
			await t.newLayer(`${name} (free)`);
			const before = await keys();
			await ed.run("library.placeInstance", symbolId, x, y);
			return t.own(before, name);
		},
		/**
		 * Makes the edited timeline `names.length` frames long, one named
		 * section per frame — the pages of a "tabs" symbol. Call it before
		 * `placeOn`; what `place` adds afterwards is on every page.
		 */
		async pages(names) {
			await ed.run("timeline.goto", 0);
			await ed.run("timeline.selectTime", 0);
			for (let i = 1; i < names.length; i++) await ed.run("timeline.insertFrame");
			await ed.run("layer.add", "section");
			const sections = (await ed.state()).layers.find((l) => l.type === "section").id;
			for (let i = 0; i < names.length; i++) {
				await ed.run("timeline.selectLayer", sections);
				await ed.run("timeline.goto", i);
				if (i) await ed.run("timeline.insertBlankKeyframe");
				await ed.run("timeline.setSection", sections, i, names[i]);
			}
			await ed.run("timeline.goto", 0);
		},
		/** like `place`, but the instance is on page `page` only (`pages` = how many there are) */
		async placeOn(page, pages, symbolId, x, y, name) {
			const layer = await t.newLayer(`${name} (free)`);
			await ed.run("timeline.selectLayer", layer);
			await ed.run("timeline.goto", page);
			if (page) await ed.run("timeline.insertBlankKeyframe");
			const before = await keys();
			await ed.run("library.placeInstance", symbolId, x, y);
			const at = await t.own(before, name);
			if (page < pages - 1) {
				await ed.run("timeline.selectLayer", at.layerId);
				await ed.run("timeline.goto", page + 1);
				await ed.run("timeline.insertBlankKeyframe");
			}
			await ed.run("timeline.goto", 0);
			return at;
		},
		/** the layer of a placed instance is hidden by the timeline eye: out of sight while editing, still exported (a template the player makes rows from) */
		async hideInEditor(at) {
			await ed.run("layer.toggleVisible", at.layerId);
		},
		/** a text on a new object layer `name` (so a formula can write it) */
		async ownText(name, x, y, w, s, style) {
			await t.newLayer(`${name} (free)`);
			const before = await keys();
			await t.text(x, y, w, s, style);
			return t.own(before, name);
		},
		async inputs(owner, rows) {
			for (const [name, type, value] of rows) {
				const id = `in_${owner ?? "main"}_${name}`;
				await ed.run("values.addInput", type, { owner, name, id });
				if (value !== undefined) await ed.run("values.update", id, { default: value }, owner);
			}
		},
		binds: async (list) => {
			for (const [at, channel, formula] of list) await ed.run("bind.set", { layerId: at.layerId }, channel, formula, { createInputs: false });
		},
		/** plugin fields of a symbol (`{symbolId}`) or a placed instance (`{layerId, elementId}`) */
		async ui(target, values) {
			const where = target.symbolId ? { kind: "symbol", symbolId: target.symbolId } : { kind: "instance", layerId: target.layerId, elementId: target.elementId };
			for (const [key, value] of Object.entries(values)) await ed.run("plugin.setField", where, PLUGIN, key, value);
		},
	};
	return t;
}

const GLIDE = 0.08;
const fade = (input) => `smooth(if(${input}, 1, 0), ${GLIDE})`;
const STATES = [["focus", "switch"], ["down", "switch"], ["disabled", "switch"]];
const FOLDER = "ui";
const PARTS = "ui/parts";

/**
 * Draws the kit into the open document (the plugin must be enabled) →
 * the template symbols' ids by role.
 */
export async function buildKit(ed) {
	const t = tools(ed);
	const part = (name, draw) => t.symbol(name, draw, PARTS);
	const face = async (w, h, { label = "", ring = true } = {}) => {
		const faceId = await part(`Face ${w}x${h}`, () => t.shape(roundRect(-w / 2, -h / 2, w, h, 12), "#ffffff"));
		const ringId = ring ? await part(`Ring ${w}x${h}`, () => t.shape(frame(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 14, 4), COLORS.ring)) : null;
		return { faceId, ringId, label };
	};

	// ---------------------------------------------------------------- Button
	const big = await face(220, 56);
	const button = await t.symbol(
		"Button",
		async (id) => {
			await t.inputs(id, [...STATES, ["label", "text", "Button"]]);
			const ring = await t.place(big.ringId, 0, 0, "ring");
			const body = await t.place(big.faceId, 0, 0, "face");
			const label = await t.ownText("label", -100, -13, 200, "Button", { align: "center" });
			await t.binds([
				[ring, "alpha", fade("focus")],
				[body, "tint", `if(disabled, ${COLORS.off}, if(focus, ${COLORS.faceOn}, ${COLORS.face}))`],
				[body, "scaleX", `smooth(if(down, 0.95, 1), 0.05)`],
				[body, "scaleY", `smooth(if(down, 0.9, 1), 0.05)`],
				[label, "text", "label"],
				[label, "textColor", `if(disabled, ${COLORS.dim}, ${COLORS.ink})`],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: button }, { role: "button" });

	// ---------------------------------------------------------------- Hold button
	const barId = await part("Hold bar", () => t.shape(roundRect(0, -3, 196, 6, 3), COLORS.fill));
	const hold = await t.symbol(
		"Hold Button",
		async (id) => {
			await t.inputs(id, [...STATES, ["progress", "number", 0], ["label", "text", "Hold"]]);
			const ring = await t.place(big.ringId, 0, 0, "ring");
			const body = await t.place(big.faceId, 0, 0, "face");
			const bar = await t.place(barId, -98, 20, "bar");
			const label = await t.ownText("label", -100, -16, 200, "Hold", { align: "center" });
			await t.binds([
				[ring, "alpha", fade("focus")],
				[body, "tint", `if(disabled, ${COLORS.off}, if(focus, ${COLORS.faceOn}, ${COLORS.face}))`],
				[bar, "scaleX", "progress"],
				[label, "text", "label"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: hold }, { role: "hold" });

	// ---------------------------------------------------------------- Toggle
	const boxId = await part("Check box", () => t.shape(roundRect(-18, -18, 36, 36, 8), "#ffffff"));
	const boxRing = await part("Check ring", () => t.shape(frame(-21, -21, 42, 42, 10, 4), COLORS.ring));
	const tickId = await part("Check tick", () => t.shape([-11, 0, -4, 8, 12, -9, 8, -13, -4, 1, -8, -4], COLORS.fill));
	const toggle = await t.symbol(
		"Toggle",
		async (id) => {
			await t.inputs(id, [...STATES, ["on", "switch"], ["label", "text", "Toggle"]]);
			const ring = await t.place(boxRing, 0, 0, "ring");
			const box = await t.place(boxId, 0, 0, "box");
			const tick = await t.place(tickId, 0, 0, "tick");
			const label = await t.ownText("label", 30, -13, 220, "Toggle");
			await t.binds([
				[ring, "alpha", fade("focus")],
				[box, "tint", `if(disabled, ${COLORS.off}, ${COLORS.well})`],
				[box, "scaleX", `smooth(if(down, 0.88, 1), 0.05)`],
				[box, "scaleY", `smooth(if(down, 0.88, 1), 0.05)`],
				[tick, "alpha", fade("on")],
				[tick, "scaleX", `smooth(if(on, 1, 0.3), 0.1)`],
				[tick, "scaleY", `smooth(if(on, 1, 0.3), 0.1)`],
				[label, "text", "label"],
				[label, "textColor", `if(disabled, ${COLORS.dim}, ${COLORS.ink})`],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: toggle }, { role: "toggle" });

	// ---------------------------------------------------------------- Radio (a toggle drawn round: put several in a "pick one" group)
	const radioWell = await part("Radio well", () => t.shape(roundRect(-17, -17, 34, 34, 17, 10), "#ffffff"));
	const radioRing = await part("Radio ring", () => t.shape(frame(-17, -17, 34, 34, 17, 4), COLORS.ring));
	const radioDot = await part("Radio dot", () => t.shape(roundRect(-8, -8, 16, 16, 8, 8), COLORS.fill));
	const radio = await t.symbol(
		"Radio",
		async (id) => {
			await t.inputs(id, [...STATES, ["on", "switch"], ["label", "text", "Radio"]]);
			const ring = await t.place(radioRing, 0, 0, "ring");
			const well = await t.place(radioWell, 0, 0, "well");
			const dot = await t.place(radioDot, 0, 0, "dot");
			const label = await t.ownText("label", 30, -13, 220, "Radio");
			await t.binds([
				[ring, "alpha", fade("focus")],
				[well, "tint", `if(disabled, ${COLORS.off}, ${COLORS.well})`],
				[dot, "alpha", `if(on, if(disabled, 0.4, 1), 0)`],
				[dot, "scaleX", `smooth(if(on, 1, 0.2), 0.1)`],
				[dot, "scaleY", `smooth(if(on, 1, 0.2), 0.1)`],
				[label, "text", "label"],
				[label, "textColor", `if(disabled, ${COLORS.dim}, ${COLORS.ink})`],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: radio }, { role: "toggle" });

	// ---------------------------------------------------------------- Slider (the track runs from x 0 to 200)
	const trackId = await part("Slider track", () => t.shape(roundRect(0, -5, 200, 10, 5), "#ffffff"));
	const fillId = await part("Slider fill", () => t.shape(roundRect(0, -5, 200, 10, 5), COLORS.fill));
	const knobId = await part("Slider knob", () => t.shape(roundRect(-9, -16, 18, 32, 7), "#ffffff"));
	const knobRing = await part("Slider knob ring", () => t.shape(frame(-12, -19, 24, 38, 9, 4), COLORS.ring));
	const slider = await t.symbol(
		"Slider",
		async (id) => {
			await t.inputs(id, [...STATES, ["ratio", "number", 0], ["current", "number", 0], ["label", "text", "Slider"]]);
			const track = await t.place(trackId, 0, 0, "track");
			const fill = await t.place(fillId, 0, 0, "fill");
			const ring = await t.place(knobRing, 0, 0, "ring");
			const knob = await t.place(knobId, 0, 0, "knob");
			const label = await t.ownText("label", 0, -44, 150, "Slider", { size: 16 });
			const number = await t.ownText("number", 150, -44, 50, "0", { size: 16, align: "right", color: COLORS.dim });
			await t.binds([
				[track, "tint", COLORS.well],
				[fill, "scaleX", `smooth(ratio, 0.05)`],
				[knob, "x", `smooth(ratio, 0.05) * 200`],
				[ring, "x", `smooth(ratio, 0.05) * 200`],
				[ring, "alpha", fade("focus")],
				[knob, "tint", `if(disabled, ${COLORS.off}, #ffffff)`],
				[label, "text", "label"],
				[number, "text", "text(current, 1)"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: slider }, { role: "slider" });

	// ---------------------------------------------------------------- Selector
	const mid = await face(220, 44);
	const arrowId = await part("Selector arrow", () => t.shape([-6, 0, 5, -9, 5, 9], "#ffffff"));
	const selector = await t.symbol(
		"Selector",
		async (id) => {
			await t.inputs(id, [...STATES, ["current", "text", "Option"], ["label", "text", ""]]);
			const ring = await t.place(mid.ringId, 0, 0, "ring");
			const body = await t.place(mid.faceId, 0, 0, "face");
			const left = await t.place(arrowId, -92, 0, "left");
			const right = await t.place(arrowId, 92, 0, "right");
			const value = await t.ownText("value", -80, -12, 160, "Option", { size: 18, align: "center" });
			const label = await t.ownText("label", -110, -48, 220, "Label", { size: 16 });
			await ed.run("element.setTransforms", { [right.key]: [-1, 0, 0, 1, 92, 0] });
			await t.binds([
				[ring, "alpha", fade("focus")],
				[body, "tint", `if(disabled, ${COLORS.off}, ${COLORS.well})`],
				[left, "alpha", `if(focus, 1, 0.35)`],
				[right, "alpha", `if(focus, 1, 0.35)`],
				[value, "text", "current"],
				[label, "text", "label"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: selector }, { role: "selector" });

	// ---------------------------------------------------------------- Selector Row (Show: all — every option side by side, a row per option from "option")
	const CHOICE = { w: 96, h: 40, gap: 8 };
	const choiceFace = await part("Choice face", () => t.shape(roundRect(-CHOICE.w / 2, -CHOICE.h / 2, CHOICE.w, CHOICE.h, 8), "#ffffff"));
	const choiceRing = await part("Choice ring", () => t.shape(frame(-CHOICE.w / 2 + 3, -CHOICE.h / 2 + 3, CHOICE.w - 6, CHOICE.h - 6, 6, 3), COLORS.ring));
	const choice = await t.symbol(
		"Selector Choice",
		async (id) => {
			await t.inputs(id, [["focus", "switch"], ["on", "switch"], ["disabled", "switch"], ["label", "text", "Option"]]);
			const body = await t.place(choiceFace, 0, 0, "face");
			const ring = await t.place(choiceRing, 0, 0, "ring");
			const label = await t.ownText("label", -CHOICE.w / 2, -11, CHOICE.w, "Option", { size: 16, align: "center" });
			await t.binds([
				[body, "tint", `if(on, if(disabled, ${COLORS.off}, ${COLORS.faceOn}), ${COLORS.well})`],
				[ring, "alpha", fade("focus")],
				[label, "text", "label"],
				[label, "textColor", `if(on, ${COLORS.ink}, ${COLORS.dim})`],
			]);
		},
		PARTS
	);
	const choices = await t.symbol(
		"Selector Row",
		async (id) => {
			await t.inputs(id, [...STATES, ["count", "number", 3], ["label", "text", ""]]);
			const left = await t.place(arrowId, -CHOICE.w / 2 - 18, 0, "left");
			const right = await t.place(arrowId, CHOICE.w / 2 + 18, 0, "right");
			await t.place(choice, 0, 0, "option");
			const label = await t.ownText("label", -CHOICE.w / 2, -48, 300, "Label", { size: 16 });
			await ed.run("element.setTransforms", { [right.key]: [-1, 0, 0, 1, CHOICE.w / 2 + 18, 0] });
			await t.binds([
				[right, "x", `(count - 1) * ${CHOICE.w + CHOICE.gap} + ${CHOICE.w / 2 + 18}`],
				[left, "alpha", `if(disabled, 0.2, if(focus, 1, 0.35))`],
				[right, "alpha", `if(disabled, 0.2, if(focus, 1, 0.35))`],
				[label, "text", "label"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: choices }, { role: "selector", show: "all", gap: CHOICE.gap });

	// ---------------------------------------------------------------- Selector Peek (Show: peek — the chosen in the middle, the ones beside it faint)
	const CARD = { w: 150, h: 48, gap: 8 };
	const cardFace = await part("Peek card", () => t.shape(roundRect(-CARD.w / 2, -CARD.h / 2, CARD.w, CARD.h, 10), "#ffffff"));
	const cardRing = await part("Peek card ring", () => t.shape(frame(-CARD.w / 2 + 3, -CARD.h / 2 + 3, CARD.w - 6, CARD.h - 6, 8, 3), COLORS.ring));
	const card = await t.symbol(
		"Peek Option",
		async (id) => {
			await t.inputs(id, [["focus", "switch"], ["on", "switch"], ["disabled", "switch"], ["offset", "number", 0], ["label", "text", "Option"]]);
			const body = await t.place(cardFace, 0, 0, "face");
			const ring = await t.place(cardRing, 0, 0, "ring");
			const label = await t.ownText("label", -CARD.w / 2, -13, CARD.w, "Option", { size: 19, align: "center" });
			await t.binds([
				[body, "tint", `if(disabled, ${COLORS.off}, if(on, ${COLORS.faceOn}, ${COLORS.face}))`],
				[ring, "alpha", fade("focus")],
				[body, "alpha", "max(0, 1 - abs(offset) * 0.7)"],
				[label, "alpha", "max(0, 1 - abs(offset) * 0.7)"],
				[body, "scaleX", "1 - min(1, abs(offset)) * 0.2"],
				[body, "scaleY", "1 - min(1, abs(offset)) * 0.2"],
				[label, "text", "label"],
			]);
		},
		PARTS
	);
	const peek = await t.symbol(
		"Selector Peek",
		async (id) => {
			await t.inputs(id, [...STATES, ["current", "text", ""], ["label", "text", ""]]);
			const left = await t.place(arrowId, -CARD.w * 1.5 - 10, 0, "left");
			const right = await t.place(arrowId, CARD.w * 1.5 + 10, 0, "right");
			await t.place(card, 0, 0, "option");
			const label = await t.ownText("label", -CARD.w * 1.5, -52, 300, "Label", { size: 16 });
			await ed.run("element.setTransforms", { [right.key]: [-1, 0, 0, 1, CARD.w * 1.5 + 10, 0] });
			await t.binds([
				[left, "alpha", `if(disabled, 0.2, if(focus, 1, 0.35))`],
				[right, "alpha", `if(disabled, 0.2, if(focus, 1, 0.35))`],
				[label, "text", "label"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: peek }, { role: "selector", show: "peek", gap: CARD.gap });

	// ---------------------------------------------------------------- an open list's row: a drop-down's options, a text's suggestions
	const optionFace = await part("Option face", () => t.shape([-110, -18, 110, -18, 110, 18, -110, 18], "#ffffff"));
	const option = await t.symbol(
		"Dropdown Option",
		async (id) => {
			await t.inputs(id, [["focus", "switch"], ["on", "switch"], ["label", "text", "Option"]]);
			const body = await t.place(optionFace, 0, 0, "face");
			const label = await t.ownText("label", -96, -11, 192, "Option", { size: 17, bold: false });
			await t.binds([
				[body, "tint", `if(focus, ${COLORS.faceOn}, ${COLORS.well})`],
				[label, "text", `if(on, "✓ " + label, label)`],
			]);
		},
		FOLDER
	);

	// ---------------------------------------------------------------- Text field (the text itself is the browser's, laid over "field"; suggestions are rows from "option")
	const fieldId = await part("Text field box", () => t.shape(roundRect(-110, -22, 220, 44, 8), "#ffffff"));
	const textField = await t.symbol(
		"Text Field",
		async (id) => {
			await t.inputs(id, [...STATES, ["editing", "switch"], ["current", "text", ""], ["label", "text", ""]]);
			const ring = await t.place(mid.ringId, 0, 0, "ring");
			const field = await t.place(fieldId, 0, 0, "field");
			const label = await t.ownText("label", -110, -48, 220, "Label", { size: 16 });
			await t.hideInEditor(await t.place(option, 0, 44, "option"));
			await t.binds([
				[ring, "alpha", `smooth(if(editing, 1, if(focus, 0.55, 0)), ${GLIDE})`],
				[field, "tint", `if(disabled, ${COLORS.off}, if(editing, #000000, ${COLORS.well}))`],
				[label, "text", "label"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: textField }, { role: "text", gap: 0 });

	// ---------------------------------------------------------------- Text Area (Text kind: multiline)
	const AREA = { w: 320, h: 110 };
	const areaBox = await part("Text area box", () => t.shape(roundRect(-AREA.w / 2, -AREA.h / 2, AREA.w, AREA.h, 8), "#ffffff"));
	const areaRing = await part("Text area ring", () => t.shape(frame(-AREA.w / 2 - 3, -AREA.h / 2 - 3, AREA.w + 6, AREA.h + 6, 10, 4), COLORS.ring));
	const area = await t.symbol(
		"Text Area",
		async (id) => {
			await t.inputs(id, [...STATES, ["editing", "switch"], ["current", "text", ""], ["label", "text", ""]]);
			const ring = await t.place(areaRing, 0, 0, "ring");
			const field = await t.place(areaBox, 0, 0, "field");
			const label = await t.ownText("label", -AREA.w / 2, -AREA.h / 2 - 26, AREA.w, "Label", { size: 16 });
			await t.binds([
				[ring, "alpha", `smooth(if(editing, 1, if(focus, 0.55, 0)), ${GLIDE})`],
				[field, "tint", `if(disabled, ${COLORS.off}, if(editing, #000000, ${COLORS.well}))`],
				[label, "text", "label"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: area }, { role: "text", textKind: "multiline", maxLength: 500 });

	// ---------------------------------------------------------------- Key row (change a control)
	const key = await t.symbol(
		"Key Row",
		async (id) => {
			await t.inputs(id, [...STATES, ["listening", "switch"], ["current", "text", ""], ["label", "text", "Key"]]);
			const ring = await t.place(mid.ringId, 0, 0, "ring");
			const body = await t.place(mid.faceId, 0, 0, "face");
			const label = await t.ownText("label", -98, -12, 90, "Key", { size: 18 });
			const value = await t.ownText("value", -8, -12, 106, "Key", { size: 18, align: "right", color: COLORS.ring });
			await t.binds([
				[ring, "alpha", fade("focus")],
				[body, "tint", `if(listening, #7a3fc0, if(focus, ${COLORS.faceOn}, ${COLORS.face}))`],
				[label, "text", "label"],
				[value, "text", `if(listening, "press…", current)`],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: key }, { role: "key" });

	// ---------------------------------------------------------------- Tab (a toggle of a tab bar: a "pick one" group)
	const small = await face(150, 44);
	const tab = await t.symbol(
		"Tab",
		async (id) => {
			await t.inputs(id, [...STATES, ["on", "switch"], ["label", "text", "Tab"]]);
			const ring = await t.place(small.ringId, 0, 0, "ring");
			const body = await t.place(small.faceId, 0, 0, "face");
			const label = await t.ownText("label", -70, -12, 140, "Tab", { size: 18, align: "center" });
			await t.binds([
				[ring, "alpha", fade("focus")],
				[body, "tint", `if(on, ${COLORS.faceOn}, ${COLORS.well})`],
				[label, "text", "label"],
				[label, "textColor", `if(on, ${COLORS.ink}, ${COLORS.dim})`],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: tab }, { role: "toggle" });

	// ---------------------------------------------------------------- HTML view (the HTML itself is the browser's, laid over "field")
	const VIEW = { w: 360, h: 220 };
	const viewBox = await part("HTML view box", () => t.shape(roundRect(-VIEW.w / 2, -VIEW.h / 2, VIEW.w, VIEW.h, 8), "#ffffff"));
	const viewRing = await part("HTML view ring", () => t.shape(frame(-VIEW.w / 2 - 3, -VIEW.h / 2 - 3, VIEW.w + 6, VIEW.h + 6, 10, 4), COLORS.ring));
	const thumbId = await part("HTML view thumb", () => t.shape(roundRect(-3, 0, 6, 50, 3), "#ffffff"));
	const html = await t.symbol(
		"HTML View",
		async (id) => {
			await t.inputs(id, [["focus", "switch"], ["ratio", "number", 0], ["scrollable", "switch", true]]);
			const ring = await t.place(viewRing, 0, 0, "ring");
			const field = await t.place(viewBox, 0, 0, "field");
			const thumb = await t.place(thumbId, VIEW.w / 2 + 12, -VIEW.h / 2, "thumb");
			await t.binds([
				[ring, "alpha", fade("focus")],
				[field, "tint", COLORS.well],
				[thumb, "y", `${-VIEW.h / 2} + smooth(ratio, 0.05) * ${VIEW.h - 50}`],
				[thumb, "alpha", `if(scrollable, if(focus, 1, 0.45), 0)`],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: html }, { role: "html" });

	// ---------------------------------------------------------------- Dropdown (closed: a face; open: a row per option, made from "option")
	const heading = await t.symbol(
		"Dropdown Heading",
		async (id) => {
			await t.inputs(id, [["label", "text", "Group"]]);
			await t.shape([-110, -14, 110, -14, 110, 14, -110, 14], "#0b1020");
			await ed.run("selection.deselect");
			const label = await t.ownText("label", -100, -9, 200, "Group", { size: 13, color: COLORS.ring });
			await t.binds([[label, "text", "label"]]);
		},
		FOLDER
	);
	const arrowDown = await part("Dropdown arrow", () => t.shape([-8, -4, 8, -4, 0, 6], "#ffffff"));
	const dropdown = await t.symbol(
		"Dropdown",
		async (id) => {
			await t.inputs(id, [...STATES, ["open", "switch"], ["current", "text", "Option"], ["label", "text", "Label"]]);
			const ring = await t.place(mid.ringId, 0, 0, "ring");
			const body = await t.place(mid.faceId, 0, 0, "face");
			const arrow = await t.place(arrowDown, 92, 0, "arrow");
			const value = await t.ownText("current", -96, -12, 170, "Option", { size: 18 });
			const label = await t.ownText("label", -110, -48, 220, "Label", { size: 16 });
			await t.hideInEditor(await t.place(option, 0, 44, "option"));
			await t.hideInEditor(await t.place(heading, 0, 88, "heading"));
			await t.binds([
				[ring, "alpha", fade("focus")],
				[body, "tint", `if(disabled, ${COLORS.off}, if(open, ${COLORS.faceOn}, ${COLORS.well}))`],
				[arrow, "rotation", `smooth(if(open, 180, 0), 0.1)`],
				[value, "text", "current"],
				[label, "text", "label"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: dropdown }, { role: "dropdown", gap: 0 });

	// ---------------------------------------------------------------- List Row + List (a row per entry of setItems, made from "item")
	const rowFace = await part("Row face", () => t.shape(roundRect(-170, -20, 340, 40, 6), "#ffffff"));
	const rowRing = await part("Row ring", () => t.shape(frame(-172, -22, 344, 44, 8, 3), COLORS.ring));
	const row = await t.symbol(
		"List Row",
		async (id) => {
			await t.inputs(id, [...STATES, ["label", "text", "Row"], ["detail", "text", ""]]);
			const ring = await t.place(rowRing, 0, 0, "ring");
			const body = await t.place(rowFace, 0, 0, "face");
			const label = await t.ownText("label", -158, -11, 220, "Row", { size: 17, bold: false });
			const detail = await t.ownText("detail", 60, -11, 100, "detail", { size: 15, bold: false, align: "right", color: COLORS.dim });
			await t.binds([
				[ring, "alpha", fade("focus")],
				[body, "tint", `if(disabled, ${COLORS.off}, if(focus, ${COLORS.faceOn}, ${COLORS.face}))`],
				[label, "text", "label"],
				[detail, "text", "detail"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: row }, { role: "button" });
	const list = await t.symbol("List", () => t.place(row, 0, 0, "item"), FOLDER);
	await t.ui({ symbolId: list }, { role: "list", layout: "column" });

	// ---------------------------------------------------------------- Scroll View ("content" seen through "view"; the thumb follows ratio)
	const SV = { w: 360, h: 240 };
	const viewRect = await part("Scroll view window", () => t.shape(roundRect(0, 0, SV.w, SV.h, 8), "#ffffff"));
	const svThumb = await part("Scroll thumb", () => t.shape(roundRect(-3, 0, 6, 60, 3), "#ffffff"));
	const content = await t.symbol("Scroll Content", () => t.text(12, 12, SV.w - 24, "Put the controls here", { size: 16, bold: false, color: COLORS.dim }), FOLDER);
	const scroll = await t.symbol(
		"Scroll View",
		async (id) => {
			await t.inputs(id, [["ratio", "number", 0], ["scrollable", "switch", true]]);
			await t.shape(roundRect(-4, -4, SV.w + 8, SV.h + 8, 10), COLORS.well);
			await ed.run("selection.deselect");
			await t.place(viewRect, 0, 0, "view");
			await t.place(content, 0, 0, "content");
			const thumb = await t.place(svThumb, SV.w + 10, 0, "thumb");
			await t.binds([
				[thumb, "y", `smooth(ratio, 0.05) * ${SV.h - 60}`],
				[thumb, "alpha", "if(scrollable, 1, 0)"],
			]);
		},
		FOLDER
	);
	await t.ui({ symbolId: scroll }, { role: "scroll", layout: "column" });

	return { button, hold, toggle, radio, tab, slider, selector, choices, peek, dropdown, text: textField, area, key, html, list, row, scroll };
}
