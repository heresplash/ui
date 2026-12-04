import { type Dir, type Frame, forward, horizontal, type Rect, type Size, tapped, type UiInput } from "./types";

type Listener = (value: unknown) => void;

/** What a scope asks of the root that shows it. */
export interface UiHost {
	readonly top: UiScope | null;
	close(scope: UiScope): void;
	/** nodes were added, removed, hidden or disabled */
	treeChanged(): void;
}

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** how far two boxes are apart on one axis; 0 when they overlap there */
function gap(a: Rect, b: Rect, axis: "x" | "y"): number {
	const [a0, a1, b0, b1] = axis === "x" ? [a.x, a.x + a.w, b.x, b.x + b.w] : [a.y, a.y + a.h, b.y, b.y + b.h];
	return Math.max(0, b0 - a1, a0 - b1);
}

/** the box in `list` best reached from `from` by going `dir`; lower = better, null = not that way */
function spatialScore(from: Rect, to: Rect, dir: Dir): number | null {
	const a = centre(from);
	const b = centre(to);
	const along = horizontal(dir) ? b.x - a.x : b.y - a.y;
	const ahead = forward(dir) ? along : -along;
	if (ahead <= 0.5) return null;
	const aside = gap(from, to, horizontal(dir) ? "y" : "x");
	const offCentre = Math.abs(horizontal(dir) ? b.y - a.y : b.x - a.x);
	if (aside > 0 && offCentre > ahead * 2) return null;
	return ahead + aside * 3 + offCentre * 0.01;
}

function nearest(list: UiNode[], from: Rect | null, axis: "x" | "y"): UiNode | undefined {
	if (!from) return undefined;
	const at = centre(from)[axis];
	let best: UiNode | undefined;
	let bestD = Infinity;
	for (const node of list) {
		const box = node.box();
		if (!box) continue;
		const d = Math.abs(centre(box)[axis] - at);
		if (d < bestD) [best, bestD] = [node, d];
	}
	return best;
}

/** the first in reading order: the top-most row, then the left-most in it */
function topLeft(list: UiNode[]): UiNode | undefined {
	let best: UiNode | undefined;
	let bestBox: Rect | null = null;
	for (const node of list) {
		const box = node.box();
		if (!box) continue;
		const above = bestBox && box.y + box.h / 2 < bestBox.y;
		const sameRow = bestBox && Math.abs(box.y - bestBox.y) < Math.min(box.h, bestBox.h) / 2;
		if (!bestBox || above || (sameRow && box.x < bestBox.x)) [best, bestBox] = [node, box];
	}
	return best;
}

export abstract class UiNode {
	name = "";
	parent: UiGroup | null = null;
	/** where the host draws it, in a space shared by the whole scope */
	rect: (() => Rect | null) | null = null;
	private off = false;
	private readonly listeners = new Map<string, Set<Listener>>();

	on(event: string, listener: Listener): () => void {
		let of = this.listeners.get(event);
		if (!of) this.listeners.set(event, (of = new Set()));
		of.add(listener);
		return () => void of.delete(listener);
	}

	emit(event: string, value?: unknown): void {
		for (const listener of [...(this.listeners.get(event) ?? [])]) listener(value);
	}

	get disabled(): boolean {
		return this.off;
	}
	/** a disabled group switches off everything inside it */
	set disabled(off: boolean) {
		if (this.off === off) return;
		this.off = off;
		const tell = (node: UiNode): void => {
			node.emit("state");
			if (node instanceof UiGroup) for (const child of node.children) tell(child);
		};
		tell(this);
		this.scope?.host?.treeChanged();
	}

	/** not disabled, and no group it is in is */
	get enabled(): boolean {
		for (let node: UiNode | null = this; node; node = node.parent) if (node.off) return false;
		return true;
	}

	get scope(): UiScope | null {
		for (let node: UiNode | null = this; node; node = node.parent) if (node instanceof UiScope) return node;
		return null;
	}

	/** in a scope, and every group above shows it (not on a tab page that is away) */
	get live(): boolean {
		let node: UiNode = this;
		while (!(node instanceof UiScope)) {
			if (!node.parent?.shown().includes(node)) return false;
			node = node.parent;
		}
		return true;
	}

	box(): Rect | null {
		return this.rect?.() ?? null;
	}

	detach(): void {
		this.parent?.remove(this);
	}

	/** can the cursor rest here, or somewhere inside */
	abstract focusable(): boolean;
	/** the control the cursor lands on when it comes in going `dir` from `from` (null = placed, not moved) */
	abstract enter(dir: Dir | null, from: Rect | null): UiControl | null;
}

/** A leaf the cursor rests on. */
export class UiControl extends UiNode {
	private hasFocus = false;
	private isDown = false;

	get focused(): boolean {
		return this.hasFocus;
	}
	get pressed(): boolean {
		return this.isDown;
	}

	/** every input is this control's alone right now (an open drop-down, a text being typed) */
	get modal(): boolean {
		return false;
	}
	/** leave the modal state: the cursor is going elsewhere */
	release(): void {}

	/** a direction this control uses itself, so the cursor cannot leave that way */
	keeps(_dir: Dir): boolean {
		return this.modal;
	}

	/** a direction the cursor can NEVER leave by (`keeps` may be for now only: a view not yet at its end) */
	blocks(dir: Dir): boolean {
		return this.keeps(dir);
	}

	focusable(): boolean {
		return this.enabled;
	}

	enter(): UiControl | null {
		return this.focusable() ? this : null;
	}

	/** one frame with the cursor here; true = the input was used, nothing above sees it */
	handle(_input: UiInput, frame: Frame): boolean {
		this.setPressed(frame.held);
		return false;
	}

	/** a pointer click; `part` = what of it was hit: "left" / "right" (a selector's arrows), or the index of a row made from its options */
	activate(_part?: Part): void {}

	/** called by the root only */
	setFocused(on: boolean): void {
		if (this.hasFocus === on) return;
		this.hasFocus = on;
		if (!on) this.isDown = false;
		this.emit("state");
		this.emit(on ? "focus" : "blur");
	}

	protected setPressed(on: boolean): void {
		if (this.isDown === on) return;
		this.isDown = on;
		this.emit("state");
	}
}

export type Layout = "column" | "row" | "grid" | "free";

export type Part = "left" | "right" | number;

/** A view onto content larger than itself. */
export class UiScroll {
	x = 0;
	y = 0;
	/** the reader moved the view: the cursor does not pull it back until it really moves */
	byReader = false;
	constructor(
		/** the window, in the scope's space */
		readonly view: () => Rect | null,
		readonly content: () => Size | null
	) {}
}

export class UiGroup extends UiNode {
	readonly children: UiNode[] = [];
	layout: Layout = "column";
	/** grid only */
	columns = 1;
	/** the cursor leaving one end comes back at the other */
	loop = false;
	/** "one" = exactly one toggle inside is on (radio buttons, a tab bar, a button group) */
	pick: "none" | "one" = "none";
	/** the child the cursor was in last */
	cursor: UiNode | null = null;
	scroll: UiScroll | null = null;

	add<T extends UiNode>(node: T, at = this.children.length): T {
		node.parent?.remove(node);
		node.parent = this;
		this.children.splice(at, 0, node);
		this.scope?.host?.treeChanged();
		return node;
	}

	remove(node: UiNode): void {
		const at = this.children.indexOf(node);
		if (at < 0) return;
		const host = this.scope?.host;
		this.children.splice(at, 1);
		node.parent = null;
		if (this.cursor === node) this.cursor = null;
		host?.treeChanged();
	}

	order(compare: (a: UiNode, b: UiNode) => number): void {
		this.children.sort(compare);
	}

	/** the children the cursor can be in now */
	shown(): UiNode[] {
		return this.children;
	}

	focusable(): boolean {
		return this.enabled && this.shown().some((child) => child.focusable());
	}

	/** the checked toggle, as an index of `children` (-1 = none) */
	get picked(): number {
		return this.children.findIndex((child) => child instanceof UiToggle && child.checked);
	}

	/** the names of the toggles inside that are on; a pick-one group: the one name ("" = none) */
	get value(): string | string[] {
		const on = this.children.filter((child) => child instanceof UiToggle && child.checked).map((child) => child.name);
		return this.pick === "one" ? (on[0] ?? "") : on;
	}
	/** switches on the toggles named (one name, or several) and off the others */
	set value(value: string | readonly string[]) {
		const names = typeof value === "string" ? [value] : value;
		for (const child of this.children) if (child instanceof UiToggle && !(this.pick === "one" && !names.includes(child.name))) child.set(names.includes(child.name));
	}

	/** input a control inside did not use; `from` = the child it came up through */
	handle(_input: UiInput, _from: UiNode): boolean {
		return false;
	}

	/** the sibling the cursor moves to from `child` going `dir`; null = not in this group */
	neighbour(child: UiNode, dir: Dir): UiNode | null {
		const list = this.shown();
		const at = list.indexOf(child);
		if (at < 0) return null;
		const add = forward(dir) ? 1 : -1;
		if (this.layout === "free") {
			const from = child.box();
			return from ? this.spatial(list, child, from, dir) : this.walk(list, at, add, 0, list.length);
		}
		if (this.layout === "grid") {
			const cols = Math.max(1, this.columns);
			const row = Math.floor(at / cols) * cols;
			if (horizontal(dir)) return this.walk(list, at, add, row, Math.min(row + cols, list.length));
			for (let i = at + add * cols; i >= 0 && i < list.length; i += add * cols) if (list[i].focusable()) return list[i];
			const lastRow = Math.floor((list.length - 1) / cols) * cols;
			// under a cell of the row before a short last row there is nothing: the last cell is the one below
			return add > 0 && row < lastRow && at + cols >= list.length ? this.walk(list, list.length, -1, lastRow, list.length) : null;
		}
		return horizontal(dir) === (this.layout === "row") ? this.walk(list, at, add, 0, list.length) : null;
	}

	/** from index `at`, step by `add` inside [lo, hi) to the next child the cursor can rest in */
	private walk(list: UiNode[], at: number, add: number, lo: number, hi: number): UiNode | null {
		const span = hi - lo;
		for (let i = at + add, tries = 0; tries < span; i += add, tries++) {
			if (i < lo || i >= hi) {
				if (!this.loop) return null;
				i = lo + ((((i - lo) % span) + span) % span);
			}
			if (i === at) return null;
			if (list[i].focusable()) return list[i];
		}
		return null;
	}

	private spatial(list: UiNode[], child: UiNode, from: Rect, dir: Dir): UiNode | null {
		let best: UiNode | null = null;
		let bestScore = Infinity;
		for (const node of list) {
			const box = node === child ? null : node.box();
			if (!box || !node.focusable()) continue;
			const score = spatialScore(from, box, dir);
			if (score !== null && score < bestScore) [best, bestScore] = [node, score];
		}
		return best;
	}

	enter(dir: Dir | null, from: Rect | null): UiControl | null {
		if (this.disabled) return null;
		const list = this.shown().filter((child) => child.focusable());
		if (!list.length) return null;
		const kept = this.pick === "one" ? this.children[this.picked] : this.cursor;
		const last = kept && list.includes(kept) ? kept : undefined;
		// into a pick-one group (radio buttons, a tab bar) the cursor lands on the one that is on
		let pick: UiNode | undefined;
		if (this.pick === "one" && last) pick = last;
		else if (dir === null) pick = last ?? (this.layout === "free" ? topLeft(list) : undefined);
		else if (this.layout === "free") pick = (from && this.closest(list, from)) ?? last;
		else if (this.layout === "grid") {
			const all = this.shown();
			const cols = Math.max(1, this.columns);
			const lastRow = Math.floor((all.length - 1) / cols);
			const edge = list.filter((child) => {
				const i = all.indexOf(child);
				if (horizontal(dir)) return forward(dir) ? i % cols === 0 : i % cols === cols - 1 || i === all.length - 1;
				return Math.floor(i / cols) === (forward(dir) ? 0 : lastRow);
			});
			const side = edge.length ? edge : list;
			pick = (last && side.includes(last) ? last : undefined) ?? nearest(side, from, horizontal(dir) ? "y" : "x") ?? side[0];
		} else if (horizontal(dir) === (this.layout === "row")) pick = forward(dir) ? list[0] : list[list.length - 1];
		else pick = last ?? nearest(list, from, this.layout === "row" ? "x" : "y");
		return (pick ?? list[0]).enter(dir, from);
	}

	private closest(list: UiNode[], from: Rect): UiNode | undefined {
		const a = centre(from);
		let best: UiNode | undefined;
		let bestD = Infinity;
		for (const node of list) {
			const box = node.box();
			if (!box) continue;
			const b = centre(box);
			const d = Math.hypot(b.x - a.x, b.y - a.y);
			if (d < bestD) [best, bestD] = [node, d];
		}
		return best;
	}

	/** does the content not fit the view */
	get scrollable(): boolean {
		const view = this.scroll?.view();
		const content = this.scroll?.content();
		return !!view && !!content && (content.w > view.w + 0.5 || content.h > view.h + 0.5);
	}

	/** move the view; true = it moved */
	scrollBy(dx: number, dy: number, byReader = false): boolean {
		const s = this.scroll;
		const view = s?.view();
		const content = s?.content();
		if (!s || !view || !content) return false;
		const x = Math.min(Math.max(0, s.x + dx), Math.max(0, content.w - view.w));
		const y = Math.min(Math.max(0, s.y + dy), Math.max(0, content.h - view.h));
		if (byReader) s.byReader = true;
		if (x === s.x && y === s.y) return false;
		s.x = x;
		s.y = y;
		this.emit("scroll", { x, y });
		return true;
	}

	/** bring a node inside into the view (the cursor moved onto it) */
	reveal(node: UiNode): void {
		const view = this.scroll?.view();
		const box = node.box();
		if (!this.scroll || !view || !box) return;
		this.scroll.byReader = false;
		const out = (lo: number, size: number, viewLo: number, viewSize: number) => (lo < viewLo ? lo - viewLo : Math.max(0, Math.min(lo - viewLo, lo + size - viewLo - viewSize)));
		this.scrollBy(out(box.x, box.w, view.x, view.w), out(box.y, box.h, view.y, view.h));
	}
}

/** Pages of which one is shown; the shoulder buttons turn them. */
export class UiTabs extends UiGroup {
	private at = 0;
	override loop = true;

	get index(): number {
		return this.at;
	}

	select(index: number): void {
		const n = this.children.length;
		if (!n) return;
		const to = this.loop ? ((index % n) + n) % n : Math.min(Math.max(0, index), n - 1);
		if (to === this.at) return;
		this.at = to;
		this.emit("change", to);
		this.scope?.host?.treeChanged();
	}

	override shown(): UiNode[] {
		const page = this.children[this.at];
		return page ? [page] : [];
	}

	override neighbour(): UiNode | null {
		return null;
	}

	override handle(input: UiInput): boolean {
		const turn = (tapped(input, "nextTab") ? 1 : 0) - (tapped(input, "prevTab") ? 1 : 0);
		if (!turn) return false;
		this.select(this.at + turn);
		return true;
	}
}

/**
 * Pages the HOST shows one at a time (a timeline's sections, say): this
 * only keeps which one, and turns it with the shoulder buttons. Its
 * children are whatever the host has on the page shown.
 */
export class UiPager extends UiGroup {
	pages = 1;
	private at = 0;
	override loop = true;

	get index(): number {
		return this.at;
	}

	select(index: number): void {
		const n = Math.max(1, this.pages);
		const to = this.loop ? ((index % n) + n) % n : Math.min(Math.max(0, index), n - 1);
		if (to === this.at) return;
		this.at = to;
		this.emit("state");
		this.emit("change", to);
	}

	override handle(input: UiInput): boolean {
		const turn = (tapped(input, "nextTab") ? 1 : 0) - (tapped(input, "prevTab") ? 1 : 0);
		if (!turn) return false;
		this.select(this.at + turn);
		return true;
	}
}

/** A root the cursor never leaves: a screen, or a panel opened over one. */
export class UiScope extends UiGroup {
	host: UiHost | null = null;
	/** cancel / escape closes it */
	closeOnCancel = false;
	/** a pointer press on nothing of it closes it */
	closeOnOutside = false;
	/** the game underneath keeps its input while this is on top (a HUD); false = a menu */
	gameInput = false;

	get active(): boolean {
		return this.host?.top === this;
	}

	close(): void {
		this.host?.close(this);
	}

	override handle(input: UiInput): boolean {
		if (!this.closeOnCancel || !(tapped(input, "cancel") || tapped(input, "escape"))) return false;
		this.emit("cancel");
		this.close();
		return true;
	}
}

/** On or off. Inside a group with `pick = "one"` it is one of a set. */
export class UiToggle extends UiControl {
	private isOn = false;

	get checked(): boolean {
		return this.isOn;
	}
	set checked(on: boolean) {
		this.set(on);
	}

	/** the group it is in hears "change" with its new `value` (a pick-one group once, with the one now on) */
	set(on: boolean): void {
		if (this.isOn === on) return;
		const group = this.parent;
		this.isOn = on;
		this.emit("state");
		this.emit("change", on);
		if (!group) return;
		if (group.pick === "one") {
			if (!on) return;
			for (const other of group.children) if (other !== this && other instanceof UiToggle) other.set(false);
		}
		group.emit("change", group.value);
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		if (!tapped(input, "confirm")) return false;
		this.activate();
		return true;
	}

	override activate(): void {
		this.set(this.parent?.pick === "one" ? true : !this.isOn);
	}
}

/** A tab bar (a `pick = "one"` group) and its pages turn together. */
export function linkTabs(bar: UiGroup, tabs: UiTabs | UiPager): void {
	const toggles = () => bar.children.filter((child): child is UiToggle => child instanceof UiToggle);
	toggles()[tabs.index]?.set(true);
	bar.on("change", () => tabs.select(toggles().indexOf(bar.children[bar.picked] as UiToggle)));
	tabs.on("change", (index) => toggles()[index as number]?.set(true));
}
