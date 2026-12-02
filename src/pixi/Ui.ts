import { Container, type EventMode, type FederatedPointerEvent, Graphics, Rectangle } from "pixi.js";
import { Behaviour, type SymbolInstance } from "pixi-heresplash";
import { linkTabs, type Rect, type Size, unreachable, UiButton, UiCapture, UiControl, UiDropdown, UiGroup, UiHoldButton, type UiNode, UiPager, UiRoot, UiScope, UiScroll, UiSelector, UiSlider, UiTextField, UiToggle, UiViewer } from "../core";
import { PLUGIN, type UiData } from "./data";
import { HtmlView } from "./htmlView";
import { input } from "./input";
import { type Item, itemLabel, Rows } from "./rows";
import { TextBox } from "./textBox";

export * from "../core";
export { type GameInput, type InputSetup, input } from "./input";
export { type Item, itemOf } from "./rows";

interface Bound {
	node: UiNode;
	/** in the tree: its clip is shown. A hidden clip keeps its node — a panel shown again has the values it was left with */
	shown: boolean;
	offs: (() => void)[];
	/** an HTML element laid over where the clip is drawn */
	overlay?: TextBox | HtmlView;
	/** a pager's tab bar, once found */
	bar?: UiGroup;
	/** a list's or a drop-down's rows made from data */
	rows?: Rows;
	/** the `setItems` call shown */
	itemsAt?: number;
	/** per frame: Inputs that follow something other than the node's own state */
	tick?: () => void;
}

const given = new WeakMap<SymbolInstance, { items: readonly Item[]; at: number }>();
let calls = 0;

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


const EVERYWHERE = new Rectangle(-1e6, -1e6, 2e6, 2e6);

const truthy = (text: string): boolean => /^(1|true|on|yes)$/i.test(text.trim());

const list = (text: string): string[] =>
	text
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);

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
	private held: { clip: SymbolInstance; node: UiControl } | null = null;
	private canvas: HTMLCanvasElement | null = null;
	/** the canvas the wheel is listened on */
	private wheelOn: HTMLCanvasElement | null = null;

	override onCreate(): void {
		this.stage.layout = "free";
		this.stage.gameInput = true;
		this.root.open(this.stage);
		this.catcher.label = "ui-catcher";
		this.catcher.eventMode = "static";
		this.catcher.hitArea = EVERYWHERE;
		this.catcher.on("globalpointermove", this.drag);
		this.catcher.on("pointerdown", () => void this.root.pointerDown(null));
		this.root.on("escape", () => void this.clip.emitEvent("escape"));
		globalThis.addEventListener?.("keydown", this.keepFocus);
		(this.clip as SymbolInstance & { ui?: Ui }).ui = this;
		this.clip.emitEvent("uiReady", this);
	}

	override onDestroy(): void {
		for (const [clip, b] of [...this.bound]) this.unbind(clip, b);
		this.mute(null);
		this.catcher.destroy();
		globalThis.removeEventListener?.("keydown", this.keepFocus);
		this.wheelOn?.removeEventListener("wheel", this.onWheel);
	}

	override onUpdate(dt: number): void {
		const stage = this.topOf(this.clip);
		if (this.catcher.parent !== stage) stage.addChildAt(this.catcher, 0);
		const canvas = this.canvasNow();
		if (canvas && canvas !== this.wheelOn) {
			this.wheelOn?.removeEventListener("wheel", this.onWheel);
			canvas.addEventListener("wheel", this.onWheel, { passive: true });
			this.wheelOn = canvas;
		}
		for (const [clip, b] of this.bound) this.feed(clip, b);
		this.sync();
		for (const [clip, b] of this.bound) {
			if (b.node instanceof UiDropdown) {
				b.rows?.follow(stage);
				if (b.rows) b.rows.box.visible = b.shown && b.node.open;
			} else b.rows?.follow(clip);
			b.tick?.();
		}
		input.menuOpen = !this.root.wantsGameInput;
		this.root.update(input.ui, dt);
		const top = this.root.top;
		this.mute(top && top !== this.stage && !top.gameInput ? ([...this.bound].find(([, b]) => b.node === top)?.[0] ?? null) : null);
		for (const [clip, b] of this.bound) b.overlay?.place(b.shown ? this.pageBox(clip) : null);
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
				node.value = data.value;
				return node;
			}
			case "key": {
				const node = new UiCapture();
				node.value = String(input.controlwrap.getAllMapping(data.controller)[data.button] ?? "");
				return node;
			}
			case "html":
				return new UiViewer();
			case "dropdown": {
				const node = new UiDropdown();
				node.options = list(data.options);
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
			set("disabled", node.disabled);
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
			} else if (node instanceof UiHoldButton) set("progress", node.progress);
			else if (node instanceof UiTextField) {
				set("current", node.value);
				set("editing", node.editing);
			} else if (node instanceof UiCapture) {
				set("current", node.value);
				set("listening", node.listening);
			} else if (node instanceof UiDropdown) {
				set("current", node.value);
				set("index", node.index);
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
			const over = () => this.root.pointerMove(node);
			const down = (e: FederatedPointerEvent) => {
				this.canvas = (e.nativeEvent?.target as HTMLCanvasElement | null) ?? this.canvas;
				if (!this.root.pointerDown(node)) return;
				this.held = { clip, node };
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
			const host = this.canvasNow()?.parentElement;
			if (host) b.overlay = new HtmlView(node, host, data.source, data.frameHeight, `#${data.textColor}`);
		}
		if (data.role === "list") {
			const template = clip.find("item");
			if (template) b.rows = new Rows(template, { layout: data.layout, columns: data.columns, gap: data.gap });
		}
		if (node instanceof UiDropdown) this.dropdown(clip, node, b, data);
		if (data.role === "scroll" && node instanceof UiGroup) this.scroller(clip, node, b);
		if (node instanceof UiTextField) {
			const host = this.canvasNow()?.parentElement;
			if (host) b.overlay = new TextBox(node, host, `#${data.textColor}`);
		}
		if (node instanceof UiCapture) {
			const cw = input.controlwrap;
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

	/** the entries `setItems` gave a list or a drop-down, once per call */
	private feed(clip: SymbolInstance, b: Bound): void {
		const g = given.get(clip);
		if (!g || g.at === b.itemsAt) return;
		b.itemsAt = g.at;
		if (b.node instanceof UiDropdown) {
			b.node.options = g.items.map(itemLabel);
			return;
		}
		for (const row of b.rows?.set(g.items) ?? []) {
			const rb = this.bound.get(row);
			if (rb) this.unbind(row, rb);
			b.rows?.drop(row);
		}
	}

	/**
	 * A drop-down's open list: a row per option, made from its "option"
	 * instance (Inputs `label`, `focus` = the one the cursor is on, `on` =
	 * the chosen one), drawn above everything while open.
	 */
	private dropdown(clip: SymbolInstance, node: UiDropdown, b: Bound, data: UiData): void {
		const template = clip.find("option");
		if (!template) return;
		const rows = (b.rows = new Rows(template, { layout: "column", columns: 1, gap: data.gap }));
		this.floating.add(rows.box);
		const wired = new WeakSet<SymbolInstance>();
		const show = () => {
			for (const row of rows.set(node.options)) rows.drop(row);
			rows.clips().forEach((row, i) => {
				row.inputs.set("focus", i === node.highlight);
				row.inputs.set("on", i === node.index);
				if (wired.has(row)) return;
				wired.add(row);
				row.eventMode = "static";
				row.cursor = "pointer";
				row.on("pointerover", () => node.point(rows.clips().indexOf(row)));
				row.on("pointertap", () => node.choose(rows.clips().indexOf(row)));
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
		this.held = null;
		this.root.pointerUp(over);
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
	 * The wheel over a scroll view or an HTML view moves it (the innermost
	 * one under the pointer, in the scope on top). Read from the canvas
	 * itself: pixi's own wheel event does not reach the clips' listeners.
	 */
	private readonly onWheel = (e: WheelEvent): void => {
		const canvas = this.canvasNow();
		if (!canvas) return;
		const r = canvas.getBoundingClientRect();
		const k = cssScale(canvas);
		const x = (e.clientX - r.left) / k;
		const y = (e.clientY - r.top) / k;
		let best: { area: number; node: UiGroup | UiViewer } | null = null;
		for (const b of this.bound.values()) {
			const node = b.node;
			if (!b.shown || !(node instanceof UiViewer || (node instanceof UiGroup && node.scroll)) || !this.root.accepts(node)) continue;
			const box = node.box();
			if (!box || x < box.x || y < box.y || x > box.x + box.w || y > box.y + box.h) continue;
			if (!best || box.w * box.h < best.area) best = { area: box.w * box.h, node };
		}
		if (best?.node instanceof UiViewer) best.node.scrollBy(e.deltaY);
		else best?.node.scrollBy(e.deltaX, e.deltaY, true);
	};

	/** a clip's box on the page, in CSS px of the canvas's parent */
	private pageBox(clip: SymbolInstance): { x: number; y: number; w: number; h: number } | null {
		const canvas = this.canvasNow();
		const box = shown(clip, this.topOf(clip)) ? boxOf(clip.find("field") ?? clip) : null;
		if (!canvas || !box || !canvas.width) return null;
		const k = cssScale(canvas);
		return { x: canvas.offsetLeft + box.x * k, y: canvas.offsetTop + box.y * k, w: box.w * k, h: box.h * k };
	}
}
