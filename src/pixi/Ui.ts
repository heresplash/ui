import { Container, type EventMode, type FederatedPointerEvent, type FederatedWheelEvent, Graphics, Rectangle } from "pixi.js";
import { Behaviour, type SymbolInstance } from "pixi-heresplash";
import { linkTabs, type Part, type Rect, type Size, unreachable, UiButton, UiCapture, UiControl, UiDropdown, UiGroup, UiHoldButton, type UiNode, type UiOption, UiPager, UiRoot, UiScope, UiScroll, UiSelector, UiSlider, UiTextField, UiToggle, UiViewer } from "../core";
import { PLUGIN, type UiData } from "./data";
import { HtmlView } from "./htmlView";
import { input } from "./input";
import { type Item, itemLabel, Rows } from "./rows";
import { type PageBox, TextBox } from "./textBox";

export * from "../core";
export { type GameInput, type InputSetup, input } from "./input";
export { type Item, itemOf } from "./rows";

/** what of a clip a press landed on: a selector's "left" / "right", or the index of one of its rows */
function partOf(target: Container | null, clip: SymbolInstance, rows: Rows | undefined): Part | undefined {
	const made = rows?.clips() ?? [];
	for (let at = target; at && at !== clip; at = at.parent) {
		if (at.label === "left" || at.label === "right") return at.label;
		const row = made.indexOf(at as SymbolInstance);
		if (row >= 0) return row;
	}
	return undefined;
}

interface Bound {
	node: UiNode;
	/** in the tree: its clip is shown. A hidden clip keeps its node — a panel shown again has the values it was left with */
	shown: boolean;
	offs: (() => void)[];
	/** an HTML element laid over where the clip is drawn */
	overlay?: TextBox | HtmlView;
	/** a pager's tab bar, once found */
	bar?: UiGroup;
	/** rows made from data: a list's, a selector's options, a drop-down's or a text's suggestions */
	rows?: Rows;
	/** the rows are drawn over everything (an open list), shown while this says so */
	floating?: () => boolean;
	/** the `setItems` call shown */
	itemsAt?: number;
	/** per frame (dt in ms): what follows something other than the node's own state */
	tick?: (dt: number) => void;
}

const given = new WeakMap<SymbolInstance, { items: readonly Item[]; at: number }>();
let calls = 0;
const nodes = new WeakMap<SymbolInstance, UiNode>();
/** what a script set before the UI first saw the clip */
const wanted = new WeakMap<SymbolInstance, { disabled?: boolean; value?: unknown }>();

/**
 * The entries of a "list" (one row each, made from its "item" instance)
 * or the options of a "dropdown". Call it again with new data at any
 * time: an entry with the same `id` (a text: the same text) keeps its row,
 * so the cursor stays on it.
 *
 *   setItems(this.clip.find("rooms")!, rooms.map((r) => ({ id: r.id, label: r.name, players: r.count })));
 *   rooms.on("press", (e) => join(itemOf(e.target)));
 */
export function setItems(clip: SymbolInstance, items: readonly Item[]): void {
	given.set(clip, { items: [...items], at: ++calls });
}

/**
 * What a control or a group holds now: a toggle's on (true / false), a
 * slider's number, a selector's option, a drop-down's option (Multiple:
 * the list of them), a text; a group: the names of the toggles inside
 * that are on (Pick one: the one name, "" = none). undefined for a clip
 * the UI has not seen yet: one hidden when it started, or read before the
 * plugin's entry script started (enabling the plugin binds it ahead of the
 * scene's scripts).
 */
export function valueOf(clip: SymbolInstance): unknown {
	const node = nodes.get(clip);
	if (node instanceof UiToggle) return node.checked;
	if (node instanceof UiDropdown) return node.multiple ? node.values : node.value;
	if (node instanceof UiSlider || node instanceof UiSelector || node instanceof UiTextField || node instanceof UiCapture || node instanceof UiGroup) return node.value;
	return undefined;
}

/** sets what `valueOf` reads (a group: the name(s) of the toggles to switch on) */
export function setValue(clip: SymbolInstance, value: unknown): void {
	const node = nodes.get(clip);
	if (!node) return void wanted.set(clip, { ...wanted.get(clip), value });
	if (node instanceof UiToggle) node.checked = Boolean(value);
	else if (node instanceof UiSlider) node.value = Number(value);
	else if (node instanceof UiDropdown) {
		if (Array.isArray(value)) node.values = value.map(String);
		else node.value = String(value);
	} else if (node instanceof UiSelector || node instanceof UiTextField) node.value = String(value);
	else if (node instanceof UiGroup) node.value = Array.isArray(value) ? value.map(String) : String(value);
}

/** a disabled control is shown but skipped; a disabled group switches off everything inside it */
export function setDisabled(clip: SymbolInstance, disabled: boolean): void {
	const node = nodes.get(clip);
	if (node) node.disabled = disabled;
	else wanted.set(clip, { ...wanted.get(clip), disabled });
}


const EVERYWHERE = new Rectangle(-1e6, -1e6, 2e6, 2e6);

const truthy = (text: string): boolean => /^(1|true|on|yes)$/i.test(text.trim());

const list = (text: string): string[] =>
	text
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);

/** "Melee: Sword, Axe; Magic: Fire" → options under headings (a part without "name:" has none) */
function grouped(text: string): UiOption[] {
	return text.split(";").flatMap((part) => {
		const named = /^\s*([^,:]+):(.*)$/s.exec(part);
		const group = named ? named[1].trim() : "";
		return list(named ? named[2] : part).map((label) => ({ label, group }));
	});
}

const optionOf = (item: Item): string | UiOption => (typeof item === "string" ? item : { label: itemLabel(item), group: String(item.group ?? "") });

function boxOf(clip: Container): Rect | null {
	const b = clip.getBounds();
	return b.width > 0 || b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
}

/**
 * CSS px per unit of pixi's stage space. A canvas drawn at the screen's
 * pixel ratio (pixi's autoDensity) has its units in CSS px already;
 * otherwise a unit is a canvas pixel.
 */
function cssScale(canvas: HTMLCanvasElement): number {
	const ratio = globalThis.devicePixelRatio || 1;
	return Math.abs(canvas.width - canvas.clientWidth * ratio) < 2 ? 1 : canvas.clientWidth / canvas.width;
}

/** shown: on stage and not hidden by itself or anything it is in */
function shown(clip: Container, upTo: Container): boolean {
	for (let at: Container | null = clip; at && at !== upTo; at = at.parent) if (!at.visible) return false;
	return true;
}

/**
 * The plugin's entry script, bound to the main timeline. Every symbol
 * instance on stage that uses the plugin is a control, a group or a
 * scope of one `UiRoot`:
 *
 * - what the cursor does to it goes INTO the symbol as Inputs it may have
 *   (`focus`, `down`, `disabled`, `on`, `ratio`, `index`,
 *   `progress`, `editing`, `listening`, `active`, `scrollable`, `label`, `current`
 *   (the value now — `value` is a bind's own word); triggers
 *   `click`, `changed`) — how the symbol shows them is the symbol's own
 *   business (binds, a state machine);
 * - what the player does with it comes OUT as clip events that bubble:
 *   `clip.on("press", …)`, `"change"` (`e.value`), `"commit"`, `"open"`,
 *   `"close"` — and, on the main timeline, `"escape"` when Esc / Start was
 *   pressed and no menu used it (the moment to show a pause menu).
 *
 * A screen or panel is open while its instance is on stage and visible,
 * the one opened last on top; only the top one takes input. A "tabs"
 * symbol shows one section of its own timeline per page (what is drawn on
 * that section is the page); an "html" one is a window onto markup or a
 * web page that is only read. A "scroll" symbol shows its "content"
 * instance through its "view" instance; a "list" makes one row per entry
 * of `setItems` from its "item" instance; a "dropdown" opens a row per
 * option from its "option" instance.
 */
export default class Ui extends Behaviour {
	readonly root = new UiRoot();
	/** the main timeline itself: controls placed straight on it */
	readonly stage = new UiScope();
	private readonly bound = new Map<SymbolInstance, Bound>();
	private readonly catcher = new Container();
	/** what a menu on top has switched off for the pointer, and the event mode each had */
	private readonly muted = new Map<Container, EventMode>();
	/** drawn over everything (an open drop-down's list): never switched off by a menu */
	private readonly floating = new Set<Container>();
	private held: { clip: SymbolInstance; node: UiControl; part?: Part } | null = null;
	private canvas: HTMLCanvasElement | null = null;
	/** a right-click since the last frame: the same "back" a pad and a keyboard have */
	private rightClick = false;
	/** when the real mouse last moved: pixi re-sends a resting pointer every few ms, and a list
	 * scrolling under it must not take the cursor */
	private movedAt = -Infinity;

	override onCreate(): void {
		this.stage.layout = "free";
		this.stage.gameInput = true;
		this.root.open(this.stage);
		this.catcher.label = "ui-catcher";
		this.catcher.eventMode = "static";
		this.catcher.hitArea = EVERYWHERE;
		this.catcher.on("globalpointermove", this.drag);
		this.catcher.on("pointerdown", (e: FederatedPointerEvent) => void (e.button === 2 ? (this.rightClick = true) : this.root.pointerDown(null)));
		this.root.on("escape", () => void this.clip.emitEvent("escape"));
		globalThis.addEventListener?.("keydown", this.keepFocus);
		globalThis.addEventListener?.("pointermove", this.moved, true);
		globalThis.addEventListener?.("contextmenu", this.noMenu, true);
		(this.clip as SymbolInstance & { ui?: Ui }).ui = this;
		// at once, so a script bound after this one reads values (valueOf) in its own onCreate
		this.sync();
		this.clip.emitEvent("uiReady", this);
	}

	override onDestroy(): void {
		for (const [clip, b] of [...this.bound]) this.unbind(clip, b);
		this.mute(null);
		this.catcher.destroy();
		globalThis.removeEventListener?.("keydown", this.keepFocus);
		globalThis.removeEventListener?.("pointermove", this.moved, true);
		globalThis.removeEventListener?.("contextmenu", this.noMenu, true);
	}

	override onUpdate(dt: number): void {
		const stage = this.topOf(this.clip);
		if (this.catcher.parent !== stage) stage.addChildAt(this.catcher, 0);
		for (const [clip, b] of this.bound) this.feed(clip, b);
		this.sync();
		for (const [clip, b] of this.bound) {
			if (b.floating) {
				b.rows?.follow(stage);
				if (b.rows) b.rows.box.visible = b.shown && b.floating();
			} else b.rows?.follow(clip);
			b.tick?.(dt);
		}
		input.menuOpen = !this.root.wantsGameInput;
		const ui = input.ui;
		this.root.update(this.rightClick ? { ...ui, ui_tap: [...ui.ui_tap, "cancel"] } : ui, dt);
		this.rightClick = false;
		const top = this.root.top;
		this.mute(top && top !== this.stage && !top.gameInput ? ([...this.bound].find(([, b]) => b.node === top)?.[0] ?? null) : null);
		// an HTML overlay is always in front: one under an open list is hidden while the list is open
		const lists = [...this.bound.values()].filter((b) => b.shown && b.rows && b.floating?.()).map((b) => (b.rows as Rows).box.getBounds());
		for (const [clip, b] of this.bound) {
			if (!b.overlay) continue;
			const box = boxOf(clip.find("field") ?? clip);
			const under = !!box && lists.some((l) => box.x < l.x + l.width && l.x < box.x + box.w && box.y < l.y + l.height && l.y < box.y + box.h);
			b.overlay.place(b.shown && !under ? this.pageBox(clip) : null);
		}
	}

	private readonly moved = (): void => {
		this.movedAt = performance.now();
	};

	/** right-click is cancel on the game's canvas, never the browser's menu */
	private readonly noMenu = (e: MouseEvent): void => {
		if (e.target === this.canvas || (e.target as Element | null)?.tagName === "CANVAS") e.preventDefault();
	};

	/** the pointer came over a control because the mouse moved (not because the control moved under it) */
	private get pointerMoved(): boolean {
		return performance.now() - this.movedAt < 100;
	}

	/** Tab turns pages here: the browser must not walk its own focus off the page with it (a page without focus gets no keys) */
	private readonly keepFocus = (e: KeyboardEvent): void => {
		if (e.key === "Tab") e.preventDefault();
	};

	/** the control, group or scope a clip is */
	node(clip: SymbolInstance): UiNode | undefined {
		return this.bound.get(clip)?.node;
	}

	/** the controls on top now that no direction of a pad leads to (a check for the build of a menu) */
	unreachable(): UiControl[] {
		return unreachable(this.root);
	}

	// ------------------------------------------------------------ the tree

	private sync(): void {
		const seen = new Set<SymbolInstance>();
		let changed = false;
		const visit = (child: SymbolInstance, group: UiGroup): void => {
			if (!child.visible) return;
			const data = child.pluginData<UiData>(PLUGIN);
			if (!data) return walk(child, group);
			seen.add(child);
			const b = this.bound.get(child) ?? this.bind(child, data);
			if (!b.shown) {
				b.shown = true;
				if (b.node instanceof UiScope) this.root.open(b.node);
				else group.add(b.node);
				changed = true;
			}
			if (!(b.node instanceof UiGroup)) return;
			walk(child, b.node);
			for (const row of b.rows?.clips() ?? []) visit(row, b.node);
		};
		const walk = (clip: SymbolInstance, group: UiGroup): void => {
			for (const child of clip.clips()) visit(child, group);
		};
		walk(this.clip, this.stage);
		for (const [clip, b] of [...this.bound]) {
			if (seen.has(clip)) continue;
			if (clip.destroyed) this.unbind(clip, b);
			else if (b.shown) this.hide(clip, b);
			else continue;
			changed = true;
		}
		if (!changed) return;
		for (const b of this.bound.values()) {
			if (!(b.node instanceof UiGroup)) continue;
			this.order(b.node);
			// a pager's tab bar: the "pick one" group right inside it
			const bar = b.node instanceof UiPager && !b.bar ? b.node.children.find((child): child is UiGroup => child instanceof UiGroup && child.pick === "one") : undefined;
			if (bar) linkTabs((b.bar = bar), b.node as UiPager);
		}
		this.root.treeChanged();
	}

	/** a row left to right, a column top to bottom, a grid row by row — as drawn */
	private order(group: UiGroup): void {
		if (group.layout === "free") return;
		const at = new Map(group.children.map((child) => [child, child.box()]));
		const rowHeight = Math.min(...[...at.values()].map((box) => box?.h ?? Infinity));
		group.order((a, b) => {
			const [p, q] = [at.get(a), at.get(b)];
			if (!p || !q) return 0;
			if (group.layout === "row") return p.x - q.x;
			if (group.layout === "grid" && Math.abs(p.y - q.y) < rowHeight / 2) return p.x - q.x;
			return p.y - q.y;
		});
	}

	private make(data: UiData): UiNode {
		switch (data.role) {
			case "toggle": {
				const node = new UiToggle();
				node.set(truthy(data.value));
				return node;
			}
			case "slider": {
				const node = new UiSlider();
				node.min = data.min;
				node.max = data.max;
				node.step = data.step;
				node.value = data.value.trim() === "" ? data.min : Number(data.value);
				return node;
			}
			case "selector": {
				const node = new UiSelector();
				node.options = list(data.options);
				node.value = data.value;
				return node;
			}
			case "hold": {
				const node = new UiHoldButton();
				node.seconds = data.seconds;
				return node;
			}
			case "text": {
				const node = new UiTextField();
				node.maxLength = data.maxLength;
				node.multiline = data.textKind === "multiline";
				node.suggestions = list(data.options);
				node.value = data.value;
				return node;
			}
			case "key":
				return new UiCapture();
			case "html":
				return new UiViewer();
			case "dropdown": {
				const node = new UiDropdown();
				node.multiple = data.multiple;
				node.options = grouped(data.options);
				node.value = data.value;
				return node;
			}
			case "group":
			case "list":
			case "scroll":
			case "tabs":
			case "screen":
			case "panel": {
				const node = data.role === "tabs" ? new UiPager() : data.role === "screen" || data.role === "panel" ? new UiScope() : new UiGroup();
				node.layout = data.layout;
				node.columns = data.columns;
				node.loop = data.loop;
				node.pick = data.pickOne ? "one" : "none";
				if (node instanceof UiScope) {
					node.closeOnCancel = data.closeOnCancel;
					node.closeOnOutside = data.closeOnOutside;
					node.gameInput = data.gameInput;
				}
				return node;
			}
			default:
				return new UiButton();
		}
	}

	private bind(clip: SymbolInstance, data: UiData): Bound {
		const node = this.make(data);
		const b: Bound = { node, shown: false, offs: [] };
		this.bound.set(clip, b);
		nodes.set(clip, node);
		node.name = clip.label;
		node.disabled = data.disabled;
		node.rect = () => boxOf(clip);
		const set = (name: string, value: number | boolean | string) => void clip.inputs.set(name, value);
		const out = (event: string, also?: () => void) =>
			b.offs.push(
				node.on(event, (value) => {
					also?.();
					clip.emitEvent(event, value);
				})
			);
		const state = () => {
			set("disabled", !node.enabled);
			if (node instanceof UiScope) set("active", node.active);
			if (node instanceof UiPager) set("index", node.index);
			if (!(node instanceof UiControl)) return;
			set("focus", node.focused);
			set("down", node.pressed);
			if (node instanceof UiToggle) set("on", node.checked);
			else if (node instanceof UiSlider) {
				set("current", node.value);
				set("ratio", node.ratio);
			} else if (node instanceof UiSelector) {
				set("current", node.value);
				set("index", node.index);
				set("count", node.options.length);
			} else if (node instanceof UiHoldButton) set("progress", node.progress);
			else if (node instanceof UiTextField) {
				set("current", node.value);
				set("editing", node.editing);
			} else if (node instanceof UiCapture) {
				set("current", node.value);
				set("listening", node.listening);
			} else if (node instanceof UiDropdown) {
				set("current", node.value || (node.multiple ? data.placeholder : ""));
				set("index", node.index);
				set("count", node.chosenIndexes.length);
				set("open", node.open);
			} else if (node instanceof UiViewer) {
				set("ratio", node.ratio);
				set("scrollable", node.limit > 0);
			}
		};
		b.offs.push(node.on("state", state));
		if (data.label) set("label", data.label);
		out("press", () => void clip.inputs.fire("click"));
		out("change", () => void clip.inputs.fire("changed"));
		for (const event of ["commit", "cancel", "open", "close"]) out(event);

		if (node instanceof UiScope) {
			b.offs.push(
				node.on("close", () => {
					// closed by the player (cancel, a press outside), not by being hidden
					if (b.shown) clip.visible = false;
				})
			);
		}
		if (node instanceof UiControl) {
			clip.eventMode = "static";
			clip.cursor = "pointer";
			const over = () => this.pointerMoved && this.root.pointerMove(node);
			const down = (e: FederatedPointerEvent) => {
				if (e.button === 2) return void (this.rightClick = true);
				this.canvas = (e.nativeEvent?.target as HTMLCanvasElement | null) ?? this.canvas;
				if (!this.root.pointerDown(node)) return;
				this.held = { clip, node, part: partOf(e.target as Container | null, clip, b.rows) };
				this.drag(e);
			};
			const up = () => this.release(node);
			const away = () => this.release(null);
			clip.on("pointerover", over).on("pointerdown", down).on("pointerup", up).on("pointerupoutside", away);
			b.offs.push(() => void clip.off("pointerover", over).off("pointerdown", down).off("pointerup", up).off("pointerupoutside", away));
		}
		if (node instanceof UiPager) {
			// one page per section of the symbol's timeline (per frame when it has none)
			const timeline = clip.timeline;
			const sections = timeline.sections;
			node.pages = sections.length || timeline.totalFrames;
			const show = () => void timeline.gotoAndStop(sections.length ? sections[node.index].start : timeline.frameBase + node.index);
			b.offs.push(node.on("change", show));
			show();
		}
		if (node instanceof UiViewer) {
			const box = boxOf(clip.find("field") ?? clip);
			if (box) {
				const a = clip.toLocal({ x: box.x, y: box.y });
				const c = clip.toLocal({ x: box.x + box.w, y: box.y + box.h });
				this.wheel(clip, node, b, new Rectangle(a.x, a.y, c.x - a.x, c.y - a.y));
			}
			const host = this.canvasNow()?.parentElement;
			if (host) b.overlay = new HtmlView(node, host, data.source, data.frameHeight, `#${data.textColor}`);
		}
		if (data.role === "list") {
			const template = clip.find("item");
			if (template) b.rows = new Rows(template, { layout: data.layout, columns: data.columns, gap: data.gap });
		}
		if (node instanceof UiDropdown) this.dropdown(clip, node, b, data);
		if (node instanceof UiSelector) this.selector(clip, node, b, data);
		if (node instanceof UiTextField) this.suggestions(clip, node, b, data);
		if (data.role === "scroll" && node instanceof UiGroup) this.scroller(clip, node, b);
		if (node instanceof UiTextField) {
			const host = this.canvasNow()?.parentElement;
			if (host) b.overlay = new TextBox(node, host, { color: `#${data.textColor}`, kind: data.textKind, placeholder: data.placeholder });
		}
		if (node instanceof UiCapture) {
			const cw = input.controlwrap;
			// read every frame: the game sets its players up after this binds, and may change keys itself
			b.tick = () => {
				if (!node.listening) node.value = String(cw.getAllMapping(data.controller)?.[data.button] ?? "");
			};
			b.offs.push(
				node.on("listen", () => {
					cw.listenKeyFromControllerIndex(data.controller).then(
						(key) => {
							cw.setMapping(data.controller, data.button, String(key));
							node.resolve(String(cw.getAllMapping(data.controller)[data.button] ?? ""));
						},
						() => node.stop()
					);
				}),
				node.on("stop", () => cw.cancelListen())
			);
		}
		state();
		this.feed(clip, b);
		return b;
	}

	/** what a script asked for before the UI saw the clip; the entries `setItems` gave, once per call */
	private feed(clip: SymbolInstance, b: Bound): void {
		const w = wanted.get(clip);
		if (w) {
			wanted.delete(clip);
			if (w.disabled !== undefined) b.node.disabled = w.disabled;
			if ("value" in w) setValue(clip, w.value);
		}
		const g = given.get(clip);
		if (!g || g.at === b.itemsAt) return;
		b.itemsAt = g.at;
		const node = b.node;
		if (node instanceof UiDropdown) return void (node.options = g.items.map(optionOf));
		if (node instanceof UiSelector) return void (node.options = g.items.map(itemLabel));
		if (node instanceof UiTextField) return void (node.suggestions = g.items.map(itemLabel));
		for (const row of b.rows?.set(g.items) ?? []) {
			const rb = this.bound.get(row);
			if (rb) this.unbind(row, rb);
			b.rows?.drop(row);
		}
	}

	/**
	 * A drop-down's open list: a row per option, made from its "option"
	 * instance (Inputs `label`, `focus` = the one the cursor is on, `on` =
	 * chosen), and a row per group from its "heading" instance (Input
	 * `label`), drawn above everything while open.
	 */
	private dropdown(clip: SymbolInstance, node: UiDropdown, b: Bound, data: UiData): void {
		const template = clip.find("option");
		if (!template) return;
		const heading = clip.find("heading");
		const rows = (b.rows = new Rows(template, { layout: "column", columns: 1, gap: data.gap }, heading));
		b.floating = () => node.open;
		this.floating.add(rows.box);
		/** per row: the option it is (-1 = a heading) */
		let options: number[] = [];
		const optionAt = (row: SymbolInstance) => options[rows.clips().indexOf(row)] ?? -1;
		const wired = new WeakSet<SymbolInstance>();
		const show = () => {
			const items: Item[] = [];
			options = [];
			let group = "";
			node.options.forEach((label, i) => {
				const under = node.groups[i];
				if (heading && under && under !== group) {
					items.push({ id: `#${under}`, label: under, heading: true });
					options.push(-1);
				}
				group = under;
				items.push(label);
				options.push(i);
			});
			for (const row of rows.set(items)) rows.drop(row);
			rows.clips().forEach((row, r) => {
				const i = options[r];
				if (i < 0) return;
				row.inputs.set("focus", i === node.highlight);
				row.inputs.set("on", node.chosen(i));
				if (wired.has(row)) return;
				wired.add(row);
				row.eventMode = "static";
				row.cursor = "pointer";
				row.on("pointerover", () => this.pointerMoved && node.point(optionAt(row)));
				row.on("pointertap", () => node.choose(optionAt(row)));
			});
		};
		b.offs.push(node.on("state", show), () => void this.floating.delete(rows.box));
		show();
	}

	/**
	 * A selector's options as rows, made from its "option" instance (Inputs
	 * `label`, `on` = the chosen one, `focus` = chosen while the selector
	 * has the cursor): side by side (Show: all), or sliding so the chosen
	 * one is where "option" is, the others `offset` places away (Show: peek;
	 * the symbol fades them by it). Its "left" / "right" instances and the
	 * rows take clicks.
	 */
	private selector(clip: SymbolInstance, node: UiSelector, b: Bound, data: UiData): void {
		for (const name of ["left", "right"]) {
			const arrow = clip.find(name);
			if (arrow) arrow.eventMode = "static";
		}
		const template = clip.find("option");
		if (!template) return;
		if (data.show === "one") return void (template.visible = false);
		const rows = (b.rows = new Rows(template, { layout: "row", columns: 1, gap: data.gap }));
		const show = () => {
			for (const row of rows.set(node.options)) rows.drop(row);
			rows.clips().forEach((row, i) => {
				row.inputs.set("on", i === node.index);
				row.inputs.set("focus", node.focused && i === node.index);
				row.inputs.set("disabled", !node.enabled);
				row.eventMode = "static";
			});
		};
		b.offs.push(node.on("state", show));
		show();
		if (data.show !== "peek") return;
		let at = node.index;
		const offsets = new WeakMap<SymbolInstance, number>();
		/** the shorter way round from `from` to `to` on a loop of `n`: -n/2 .. n/2 */
		const around = (to: number, from: number, n: number) => {
			const d = to - from;
			return d - Math.round(d / n) * n;
		};
		b.tick = (dt) => {
			const n = node.options.length;
			if (!n) return;
			const d = around(node.index, at, n);
			at = Math.abs(d) < 0.002 ? node.index : at + d * (1 - Math.exp(-dt / 70));
			rows.clips().forEach((row, i) => {
				const offset = around(i, at, n);
				rows.slide(row, offset);
				row.visible = Math.abs(offset) < 1.6;
				if (Math.abs((offsets.get(row) ?? Infinity) - offset) < 1e-4) return;
				offsets.set(row, offset);
				row.inputs.set("offset", offset);
			});
		};
	}

	/**
	 * A text's suggestions while it is typed: a row per match, made from
	 * its "option" instance (Inputs `label`, `focus` = the one the cursor
	 * is on), drawn above everything. A press on one takes it.
	 */
	private suggestions(clip: SymbolInstance, node: UiTextField, b: Bound, data: UiData): void {
		const template = clip.find("option");
		if (!template) return;
		const rows = (b.rows = new Rows(template, { layout: "column", columns: 1, gap: data.gap }));
		b.floating = () => node.editing && node.matches.length > 0;
		this.floating.add(rows.box);
		const wired = new WeakSet<SymbolInstance>();
		const show = () => {
			for (const row of rows.set(node.matches)) rows.drop(row);
			rows.clips().forEach((row, i) => {
				row.inputs.set("focus", i === node.highlight);
				if (wired.has(row)) return;
				wired.add(row);
				row.eventMode = "static";
				row.cursor = "pointer";
				row.on("pointerover", () => this.pointerMoved && node.point(rows.clips().indexOf(row)));
				// on the press, not the click: the press takes the browser's focus off the text, which ends the typing
				row.on("pointerdown", () => node.take(rows.clips().indexOf(row)));
			});
		};
		b.offs.push(node.on("state", show), () => void this.floating.delete(rows.box));
		show();
	}

	/**
	 * A view onto its "content" instance through its "view" instance (the
	 * window: hidden, a rectangle its size masks the content): the cursor moving inside brings its control
	 * into view, the scroll stick and the wheel move the view. Inputs
	 * `ratio` (0..1 down) and `scrollable`.
	 */
	private scroller(clip: SymbolInstance, node: UiGroup, b: Bound): void {
		const view = clip.find("view");
		const content = clip.find("content");
		if (!view || !content) return;
		const box = view.getBounds();
		const corners = [clip.toLocal({ x: box.x, y: box.y }), clip.toLocal({ x: box.x + box.width, y: box.y + box.height })];
		const home = { x: content.x, y: content.y };
		this.wheel(clip, node, b, new Rectangle(corners[0].x, corners[0].y, corners[1].x - corners[0].x, corners[1].y - corners[0].y));
		// the mask is a plain rectangle the size of "view": pixi's pointer only passes a mask where
		// the mask's own hit test says so, and a clip has none of its own
		const mask = new Graphics().rect(corners[0].x, corners[0].y, corners[1].x - corners[0].x, corners[1].y - corners[0].y).fill(0xffffff);
		mask.label = "ui-scroll-mask";
		clip.addChild(mask);
		view.visible = false;
		content.mask = mask;
		const window = (): Rect => {
			const [a, c] = corners.map((p) => clip.toGlobal(p));
			return { x: a.x, y: a.y, w: c.x - a.x, h: c.y - a.y };
		};
		node.rect = window;
		const scroll = (node.scroll = new UiScroll(window, (): Size => {
			const v = window();
			let bottom = -Infinity;
			let right = -Infinity;
			for (const child of content.children) {
				if (!child.visible) continue;
				const r = child.getBounds();
				if (r.width <= 0 && r.height <= 0) continue;
				bottom = Math.max(bottom, r.y + r.height);
				right = Math.max(right, r.x + r.width);
			}
			return bottom === -Infinity ? { w: v.w, h: v.h } : { w: Math.max(v.w, right + scroll.x - v.x), h: Math.max(v.h, bottom + scroll.y - v.y + 8) };
		}));
		const place = () => {
			const k = content.parent?.worldTransform;
			content.position.set(home.x - scroll.x / (k ? Math.hypot(k.a, k.b) : 1), home.y - scroll.y / (k ? Math.hypot(k.c, k.d) : 1));
		};
		b.offs.push(node.on("scroll", place), () => {
			content.mask = null;
			mask.destroy();
		});
		let last = "";
		b.tick = () => {
			const v = window();
			const size = scroll.content();
			const limit = size ? Math.max(0, size.h - v.h) : 0;
			const ratio = limit ? scroll.y / limit : 0;
			const now = `${ratio}|${limit > 0}`;
			if (now === last) return;
			last = now;
			clip.inputs.set("ratio", ratio);
			clip.inputs.set("scrollable", limit > 0);
		};
	}

	private hide(clip: SymbolInstance, b: Bound): void {
		b.shown = false;
		if (this.held?.clip === clip) this.held = null;
		if (b.node instanceof UiScope) this.root.close(b.node);
		else b.node.detach();
	}

	private unbind(clip: SymbolInstance, b: Bound): void {
		for (const row of b.rows?.clips() ?? []) {
			const rb = this.bound.get(row);
			if (rb) this.unbind(row, rb);
		}
		b.rows?.destroy();
		this.hide(clip, b);
		this.bound.delete(clip);
		for (const off of b.offs) off();
		b.overlay?.destroy();
	}

	// ------------------------------------------------------------ the pointer

	private topOf(clip: Container): Container {
		let top = clip;
		while (top.parent) top = top.parent;
		return top;
	}

	private release(over: UiControl | null): void {
		const part = this.held?.part;
		this.held = null;
		this.root.pointerUp(over, part);
	}

	private readonly drag = (e: FederatedPointerEvent): void => {
		const held = this.held;
		if (!held || !(held.node instanceof UiSlider)) return;
		const track = held.clip.find("track") ?? held.clip;
		const box = track.getLocalBounds();
		if (box.width > 0) held.node.ratio = (track.toLocal(e.global).x - box.x) / box.width;
	};

	/**
	 * Under a menu nothing can be pointed at: beside the menu's clip, and
	 * beside every clip it is in, everything is switched off for the
	 * pointer until another scope is on top (`menu` null = the game is).
	 * A press on any of it lands on `catcher`, the unseen sheet under the
	 * whole stage — "a press on nothing".
	 */
	private mute(menu: SymbolInstance | null): void {
		const off = new Set<Container>();
		for (let at: Container | null = menu; at?.parent; at = at.parent) for (const beside of at.parent.children) if (beside !== at && beside !== this.catcher && !this.floating.has(beside)) off.add(beside);
		for (const [object, mode] of this.muted) {
			if (off.has(object)) continue;
			if (!object.destroyed) object.eventMode = mode;
			this.muted.delete(object);
		}
		for (const object of off) {
			if (object.eventMode === "none") continue;
			if (!this.muted.has(object)) this.muted.set(object, object.eventMode ?? "passive");
			object.eventMode = "none";
		}
	}

	// ------------------------------------------------------------ the page

	private canvasNow(): HTMLCanvasElement | null {
		return (this.canvas ??= globalThis.document?.querySelector("canvas") ?? null);
	}

	/**
	 * The wheel over a scroll view or an HTML view moves it. The clip gets a
	 * rectangular hit area of its box, so its transparent parts scroll too;
	 * the innermost one stops the event.
	 */
	private wheel(clip: SymbolInstance, node: UiGroup | UiViewer, b: Bound, area: Rectangle): void {
		const onWheel = (e: FederatedWheelEvent): void => {
			if (!b.shown || !this.root.accepts(node)) return;
			if (node instanceof UiViewer) node.scrollBy(e.deltaY);
			else node.scrollBy(e.deltaX, e.deltaY, true);
			e.stopPropagation();
		};
		clip.hitArea = area;
		clip.on("wheel", onWheel);
		b.offs.push(() => {
			clip.off("wheel", onWheel);
			clip.hitArea = null;
		});
	}

	/** a clip's box on the page, in CSS px of the canvas's parent; `k` = CSS px per unit of the clip */
	private pageBox(clip: SymbolInstance): PageBox | null {
		const canvas = this.canvasNow();
		const box = shown(clip, this.topOf(clip)) ? boxOf(clip.find("field") ?? clip) : null;
		if (!canvas || !box || !canvas.width) return null;
		const k = cssScale(canvas);
		const m = clip.worldTransform;
		return { x: canvas.offsetLeft + box.x * k, y: canvas.offsetTop + box.y * k, w: box.w * k, h: box.h * k, k: k * Math.hypot(m.a, m.b) };
	}
}
