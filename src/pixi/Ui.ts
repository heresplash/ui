import { Container, type EventMode, type FederatedPointerEvent, type FederatedWheelEvent, Rectangle } from "pixi.js";
import * as player from "pixi-heresplash";
import { Behaviour, type SymbolInstance } from "pixi-heresplash";
import { linkTabs, type Rect, unreachable, UiButton, UiCapture, UiControl, UiGroup, UiHoldButton, type UiNode, UiPager, UiRoot, UiScope, UiSelector, UiSlider, UiTextField, UiToggle, UiViewer } from "../core";
import { PLUGIN, type UiData } from "./data";
import { HtmlView } from "./htmlView";
import { input } from "./input";
import { TextBox } from "./textBox";

export * from "../core";
export { type GameInput, type InputSetup, input } from "./input";

interface Bound {
	node: UiNode;
	/** in the tree: its clip is shown. A hidden clip keeps its node — a panel shown again has the values it was left with */
	shown: boolean;
	offs: (() => void)[];
	/** an HTML element laid over where the clip is drawn */
	overlay?: TextBox | HtmlView;
	/** a pager's tab bar, once found */
	bar?: UiGroup;
}

/** the player's own keys (Esc = pause …) are the game's while this plugin runs */
const controlKeys = player as { claimKeys?: (...codes: string[]) => void; releaseKeys?: (...codes: string[]) => void };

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
 * web page that is only read.
 */
export default class Ui extends Behaviour {
	readonly root = new UiRoot();
	/** the main timeline itself: controls placed straight on it */
	readonly stage = new UiScope();
	private readonly bound = new Map<SymbolInstance, Bound>();
	private readonly catcher = new Container();
	/** what a menu on top has switched off for the pointer, and the event mode each had */
	private readonly muted = new Map<Container, EventMode>();
	private held: { clip: SymbolInstance; node: UiControl } | null = null;
	private canvas: HTMLCanvasElement | null = null;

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
		controlKeys.claimKeys?.();
		globalThis.addEventListener?.("keydown", this.keepFocus);
		(this.clip as SymbolInstance & { ui?: Ui }).ui = this;
		this.clip.emitEvent("uiReady", this);
	}

	override onDestroy(): void {
		for (const [clip, b] of [...this.bound]) this.unbind(clip, b);
		this.mute(null);
		this.catcher.destroy();
		controlKeys.releaseKeys?.();
		globalThis.removeEventListener?.("keydown", this.keepFocus);
	}

	override onUpdate(dt: number): void {
		const stage = this.topOf(this.clip);
		if (this.catcher.parent !== stage) stage.addChildAt(this.catcher, 0);
		this.sync();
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
		const walk = (clip: SymbolInstance, group: UiGroup): void => {
			for (const child of clip.clips()) {
				if (!child.visible) continue;
				const data = child.pluginData<UiData>(PLUGIN);
				if (!data) {
					walk(child, group);
					continue;
				}
				seen.add(child);
				const b = this.bound.get(child) ?? this.bind(child, data);
				if (!b.shown) {
					b.shown = true;
					if (b.node instanceof UiScope) this.root.open(b.node);
					else group.add(b.node);
					changed = true;
				}
				if (b.node instanceof UiGroup) walk(child, b.node);
			}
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
			case "group":
			case "tabs":
			case "screen":
			case "panel": {
				const node = data.role === "group" ? new UiGroup() : data.role === "tabs" ? new UiPager() : new UiScope();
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
			const wheel = (e: FederatedWheelEvent) => void node.scrollBy(e.deltaY);
			clip.on("wheel", wheel);
			b.offs.push(() => void clip.off("wheel", wheel));
		}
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
		return b;
	}

	private hide(clip: SymbolInstance, b: Bound): void {
		b.shown = false;
		if (this.held?.clip === clip) this.held = null;
		if (b.node instanceof UiScope) this.root.close(b.node);
		else b.node.detach();
	}

	private unbind(clip: SymbolInstance, b: Bound): void {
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
		for (let at: Container | null = menu; at?.parent; at = at.parent) for (const beside of at.parent.children) if (beside !== at && beside !== this.catcher) off.add(beside);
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

	/** a clip's box on the page, in CSS px of the canvas's parent */
	private pageBox(clip: SymbolInstance): { x: number; y: number; w: number; h: number } | null {
		const canvas = this.canvasNow();
		const box = shown(clip, this.topOf(clip)) ? boxOf(clip.find("field") ?? clip) : null;
		if (!canvas || !box || !canvas.width) return null;
		const k = canvas.clientWidth / canvas.width;
		return { x: canvas.offsetLeft + box.x * k, y: canvas.offsetTop + box.y * k, w: box.w * k, h: box.h * k };
	}
}
