import { UiViewer } from "./controls";
import { type Part, type UiControl, type UiGroup, type UiHost, type UiNode, UiScope } from "./node";
import { type Dir, direction, tapped, type UiInput } from "./types";

type Listener = (value: unknown) => void;

/**
 * The scopes that are open, as a stack, and the one cursor. Only the top
 * scope takes input — from the pad, the keys and the pointer alike — so
 * whatever is under an open panel cannot be reached.
 */
export class UiRoot implements UiHost {
	readonly scopes: UiScope[] = [];
	/** layout px a full push of the scroll stick moves the view per millisecond */
	scrollSpeed = 1.08;
	private cursor: UiControl | null = null;
	/** the player has pressed or pointed: until then the cursor is re-seated (reading order) whenever the screen changes */
	touched = false;
	private pointerOn: UiControl | null = null;
	private readonly listeners = new Map<string, Set<Listener>>();

	on(event: "focus" | "escape" | "scopes", listener: Listener): () => void {
		let of = this.listeners.get(event);
		if (!of) this.listeners.set(event, (of = new Set()));
		of.add(listener);
		return () => void of.delete(listener);
	}

	private emit(event: string, value?: unknown): void {
		for (const listener of [...(this.listeners.get(event) ?? [])]) listener(value);
	}

	get top(): UiScope | null {
		return this.scopes[this.scopes.length - 1] ?? null;
	}

	get focus(): UiControl | null {
		return this.cursor;
	}

	/** false while a menu is on top: the game should not act on this frame's input */
	get wantsGameInput(): boolean {
		return this.top?.gameInput ?? true;
	}

	/** is `node` in the scope that takes input now */
	accepts(node: UiNode): boolean {
		return node.scope === this.top && node.live;
	}

	open(scope: UiScope): void {
		if (this.scopes.includes(scope)) return;
		const under = this.top;
		scope.host = this;
		this.scopes.push(scope);
		under?.emit("state");
		scope.emit("state");
		scope.emit("open");
		this.emit("scopes");
		this.treeChanged();
	}

	close(scope: UiScope): void {
		const at = this.scopes.indexOf(scope);
		if (at < 0) return;
		this.scopes.splice(at, 1);
		this.treeChanged();
		scope.host = null;
		scope.emit("state");
		scope.emit("close");
		this.top?.emit("state");
		this.emit("scopes");
	}

	treeChanged(): void {
		if (!this.touched && this.top) {
			const clear = (group: UiGroup): void => {
				group.cursor = null;
				for (const child of group.children) if ("children" in child) clear(child as UiGroup);
			};
			clear(this.top);
			this.setFocus(this.top.enter(null, null));
			return;
		}
		const at = this.cursor;
		if (at && this.accepts(at) && at.focusable()) return;
		this.setFocus(this.top?.enter(null, null) ?? null);
	}

	/** `reveal` false = the pointer put it there: it is in view already, and a view the reader scrolled stays put */
	setFocus(control: UiControl | null, reveal = true): void {
		const from = this.cursor;
		if (from === control) return;
		if (control && !(this.accepts(control) && control.focusable())) return;
		if (from?.modal) from.release();
		this.cursor = control;
		from?.setFocused(false);
		if (this.pointerOn !== control) this.pointerOn = null;
		if (control) {
			for (let child: UiNode = control, group = control.parent; group; child = group, group = group.parent) {
				group.cursor = child;
				if (reveal) group.reveal(control);
			}
			control.setFocused(true);
		}
		this.emit("focus", control);
	}

	/** the control the cursor would move to going `dir` */
	next(dir: Dir): UiControl | null {
		const from = this.cursor;
		if (!from) return this.top?.enter(null, null) ?? null;
		const box = from.box();
		for (let child: UiNode = from, group = from.parent; group; child = group, group = group.parent) {
			const to = group.neighbour(child, dir)?.enter(dir, box);
			if (to) return to;
		}
		return null;
	}

	move(dir: Dir): boolean {
		const to = this.next(dir);
		if (!to || to === this.cursor) return false;
		this.setFocus(to);
		return true;
	}

	/** one frame: `input` from the menu channel, `dt` in milliseconds */
	update(input: UiInput, dt = 1000 / 60): void {
		this.treeChanged();
		if (input.ui_tap.length || input.ui_repeat.length) this.touched = true;
		const at = this.cursor;
		let used = false;
		if (at) {
			used = at.handle(input, { dt, held: input.ui_pressing.includes("confirm") || this.pointerOn === at });
			for (let child: UiNode = at, group = at.parent; group && !used; child = group, group = group.parent) used = group.handle(input, child);
		} else {
			const top: UiGroup | null = this.top;
			if (top) used = top.handle(input, top);
		}
		const dir = used ? null : direction(input);
		if (dir) used = this.move(dir);
		if (!used && tapped(input, "escape")) this.emit("escape");
		const push = input.ui_scroll;
		if (!push || !(push.x || push.y)) return;
		if (this.cursor instanceof UiViewer) this.cursor.scrollBy(push.y * this.scrollSpeed * dt);
		else this.scrollTarget()?.scrollBy(push.x * this.scrollSpeed * dt, push.y * this.scrollSpeed * dt, true);
	}

	/** the innermost view around the cursor whose content does not fit; with no cursor, the first in the top scope */
	private scrollTarget(): UiGroup | null {
		for (let group = this.cursor?.parent ?? null; group; group = group.parent) if (group.scrollable) return group;
		if (this.cursor || !this.top) return null;
		const find = (group: UiGroup): UiGroup | null => {
			if (group.scrollable) return group;
			for (const child of group.shown()) {
				const inside = "children" in child ? find(child as UiGroup) : null;
				if (inside) return inside;
			}
			return null;
		};
		return find(this.top);
	}

	/** the pointer is over `control` (null = over none) */
	pointerMove(control: UiControl | null): void {
		if (control) this.touched = true;
		if (control && !this.cursor?.modal) this.setFocus(control, false);
	}

	/** a press on `control` (null = on nothing of the top scope); false = not taken */
	pointerDown(control: UiControl | null): boolean {
		this.touched = true;
		if (!control || !this.accepts(control) || !control.focusable()) {
			if (this.cursor?.modal) this.cursor.release();
			else if (this.top?.closeOnOutside) this.top.close();
			return false;
		}
		this.setFocus(control, false);
		this.pointerOn = control;
		return true;
	}

	/** the press ends over `control`; on the control it began on, that is a click */
	pointerUp(control: UiControl | null, part?: Part): void {
		const began = this.pointerOn;
		this.pointerOn = null;
		if (began && began === control && this.cursor === began) began.activate(part);
	}
}
