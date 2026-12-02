import { UiControl } from "./node";
import { type Dir, direction, type Frame, horizontal, type Size, tapped, type UiInput } from "./types";

/** confirm, or a click, fires "press". */
export class UiButton extends UiControl {
	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		if (!tapped(input, "confirm")) return false;
		this.emit("press");
		return true;
	}

	override activate(): void {
		this.emit("press");
	}
}

/** Fires "press" only after being held for `seconds`; a tap does nothing. */
export class UiHoldButton extends UiControl {
	seconds = 1;
	private filled = 0;
	/** let go since it last fired */
	private armed = true;

	/** 0..1 while it fills */
	get progress(): number {
		return this.filled;
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		const before = this.filled;
		if (!frame.held) {
			this.filled = 0;
			this.armed = true;
		} else if (this.armed) {
			this.filled = Math.min(1, this.filled + frame.dt / (this.seconds * 1000));
			if (this.filled >= 1) {
				this.filled = 0;
				this.armed = false;
				this.emit("press");
			}
		}
		if (this.filled !== before) this.emit("state");
		return frame.held || tapped(input, "confirm");
	}

	override setFocused(on: boolean): void {
		if (!on) this.filled = 0;
		super.setFocused(on);
	}
}

/** A number between `min` and `max`; left / right change it. */
export class UiSlider extends UiControl {
	min = 0;
	max = 1;
	step = 0.1;
	private at = 0;

	get value(): number {
		return this.at;
	}
	set value(value: number) {
		const snapped = this.step > 0 ? this.min + Math.round((value - this.min) / this.step) * this.step : value;
		const to = Math.min(this.max, Math.max(this.min, Number(snapped.toFixed(6))));
		if (to === this.at) return;
		this.at = to;
		this.emit("state");
		this.emit("change", to);
	}

	/** 0..1 along the track */
	get ratio(): number {
		return this.max > this.min ? (this.at - this.min) / (this.max - this.min) : 0;
	}
	set ratio(ratio: number) {
		this.value = this.min + ratio * (this.max - this.min);
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		const dir = direction(input);
		if (!dir || !this.keeps(dir)) return false;
		this.value = this.at + (dir === "right" ? this.step : -this.step);
		return true;
	}

	override keeps(dir: Dir): boolean {
		return horizontal(dir);
	}
}

/** One of a few options, shown one at a time; left / right (or confirm) walk them. */
export class UiSelector extends UiControl {
	loop = true;
	private list: readonly string[] = [];
	private at = 0;

	get options(): readonly string[] {
		return this.list;
	}
	/** the chosen option stays chosen when the new list still has it */
	set options(options: readonly string[]) {
		const kept = options.indexOf(this.value);
		this.list = options;
		if (kept >= 0) this.at = kept;
		else {
			this.at = 0;
			this.emit("change", this.value);
		}
		this.emit("state");
	}

	get index(): number {
		return this.at;
	}
	set index(index: number) {
		const n = this.list.length;
		if (!n) return;
		const to = this.loop ? ((index % n) + n) % n : Math.min(Math.max(0, index), n - 1);
		if (to === this.at) return;
		this.at = to;
		this.emit("state");
		this.emit("change", this.value);
	}

	get value(): string {
		return this.list[this.at] ?? "";
	}
	set value(value: string) {
		const at = this.list.indexOf(value);
		if (at >= 0) this.index = at;
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		const dir = direction(input);
		if (dir && this.keeps(dir)) this.index = this.at + (dir === "right" ? 1 : -1);
		else if (tapped(input, "confirm")) this.index = this.at + 1;
		else return false;
		return true;
	}

	override activate(): void {
		this.index = this.at + 1;
	}

	override keeps(dir: Dir): boolean {
		return horizontal(dir);
	}
}

/**
 * One of a list that opens. Closed, it claims no direction, so it can sit
 * in a row beside other controls; open, every input is its own.
 */
export class UiDropdown extends UiControl {
	private list: readonly string[] = [];
	private at = 0;
	private isOpen = false;
	private lit = 0;

	get options(): readonly string[] {
		return this.list;
	}
	set options(options: readonly string[]) {
		const kept = options.indexOf(this.value);
		this.list = options;
		this.isOpen = false;
		if (kept >= 0) this.at = kept;
		else {
			this.at = 0;
			this.emit("change", this.value);
		}
		this.emit("state");
	}

	get index(): number {
		return this.at;
	}
	get value(): string {
		return this.list[this.at] ?? "";
	}
	set value(value: string) {
		const at = this.list.indexOf(value);
		if (at >= 0) this.choose(at);
	}

	get open(): boolean {
		return this.isOpen;
	}
	/** the option the cursor is on while open */
	get highlight(): number {
		return this.lit;
	}

	override get modal(): boolean {
		return this.isOpen;
	}

	override release(): void {
		this.setOpen(false);
	}

	setOpen(open: boolean): void {
		if (this.isOpen === open || (open && !this.list.length)) return;
		this.isOpen = open;
		this.lit = this.at;
		this.emit("state");
		this.emit(open ? "open" : "close");
	}

	/** the pointer is over option `index` */
	point(index: number): void {
		if (!this.isOpen || index === this.lit || index < 0 || index >= this.list.length) return;
		this.lit = index;
		this.emit("state");
	}

	/** take option `index` and close */
	choose(index: number): void {
		if (index < 0 || index >= this.list.length) return;
		const changed = index !== this.at;
		this.at = index;
		if (changed) this.emit("change", this.value);
		if (this.isOpen) this.setOpen(false);
		else if (changed) this.emit("state");
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		if (!this.isOpen) {
			if (!tapped(input, "confirm")) return false;
			this.setOpen(true);
			return true;
		}
		const dir = direction(input);
		if (dir === "up" || dir === "down") this.point((this.lit + (dir === "down" ? 1 : this.list.length - 1)) % this.list.length);
		else if (tapped(input, "confirm")) this.choose(this.lit);
		else if (tapped(input, "cancel") || tapped(input, "escape")) this.setOpen(false);
		return true;
	}

	override activate(): void {
		this.setOpen(!this.isOpen);
	}
}

/**
 * A line of text. The cursor landing on it only selects it; confirm (or a
 * click) starts the typing, and from then until it is committed or
 * cancelled the keyboard belongs to the text. The host owns the real
 * text box: it listens for "edit" / "end" and calls `type`, `commit`,
 * `cancel`.
 */
export class UiTextField extends UiControl {
	maxLength = 64;
	private text = "";
	private before = "";
	private typing = false;

	get value(): string {
		return this.text;
	}
	set value(value: string) {
		const to = value.slice(0, this.maxLength);
		if (to === this.text) return;
		this.text = to;
		this.emit("state");
		this.emit("change", to);
	}

	get editing(): boolean {
		return this.typing;
	}

	override get modal(): boolean {
		return this.typing;
	}

	override release(): void {
		this.commit();
	}

	edit(): void {
		if (this.typing || this.disabled) return;
		this.typing = true;
		this.before = this.text;
		this.emit("state");
		this.emit("edit");
	}

	/** what the host's text box holds now */
	type(value: string): void {
		if (this.typing) this.value = value;
	}

	commit(): void {
		if (!this.end()) return;
		this.emit("commit", this.text);
	}

	cancel(): void {
		if (!this.end()) return;
		this.value = this.before;
		this.emit("cancel", this.text);
	}

	private end(): boolean {
		if (!this.typing) return false;
		this.typing = false;
		this.emit("state");
		this.emit("end");
		return true;
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		if (!this.typing) {
			if (!tapped(input, "confirm")) return false;
			this.edit();
			return true;
		}
		if (tapped(input, "confirm")) this.commit();
		else if (tapped(input, "cancel") || tapped(input, "escape")) this.cancel();
		return true;
	}

	override activate(): void {
		this.edit();
	}
}

/**
 * Waits for something only the host can read — the next key or pad
 * button, for a "change this control" row. confirm starts the wait
 * ("listen"); the host answers with `resolve(text)` or `stop()`.
 */
export class UiCapture extends UiControl {
	private text = "";
	private waiting = false;

	get value(): string {
		return this.text;
	}
	set value(value: string) {
		if (value === this.text) return;
		this.text = value;
		this.emit("state");
	}

	get listening(): boolean {
		return this.waiting;
	}

	override get modal(): boolean {
		return this.waiting;
	}

	override release(): void {
		this.stop();
	}

	listen(): void {
		if (this.waiting || this.disabled) return;
		this.waiting = true;
		this.emit("state");
		this.emit("listen");
	}

	resolve(value: string): void {
		if (!this.waiting) return;
		this.waiting = false;
		this.text = value;
		this.emit("state");
		this.emit("change", value);
	}

	stop(): void {
		if (!this.waiting) return;
		this.waiting = false;
		this.emit("state");
		this.emit("stop");
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		if (this.waiting) return true;
		if (!tapped(input, "confirm")) return false;
		this.listen();
		return true;
	}

	override activate(): void {
		this.listen();
	}
}

/**
 * A window onto something taller than itself that is only read — a page
 * of text, a picture. With the cursor on it, up / down move the view; at
 * either end the cursor goes on to the next control. The scroll stick
 * (`ui_scroll`) and the host's wheel move it too.
 */
export class UiViewer extends UiControl {
	/** layout px one press of up / down moves */
	step = 60;
	view: () => Size | null = () => null;
	content: () => Size | null = () => null;
	private at = 0;

	/** how far down the view is, layout px */
	get offset(): number {
		return this.at;
	}

	get limit(): number {
		const view = this.view();
		const content = this.content();
		return view && content ? Math.max(0, content.h - view.h) : 0;
	}

	/** 0..1 down the content */
	get ratio(): number {
		const limit = this.limit;
		return limit ? this.at / limit : 0;
	}

	/** true = it moved */
	scrollBy(dy: number): boolean {
		const to = Math.min(this.limit, Math.max(0, this.at + dy));
		if (to === this.at) return false;
		this.at = to;
		this.emit("state");
		this.emit("scroll", to);
		return true;
	}

	override keeps(dir: Dir): boolean {
		return (dir === "up" && this.at > 0) || (dir === "down" && this.at < this.limit);
	}

	override blocks(): boolean {
		return false;
	}

	override handle(input: UiInput, frame: Frame): boolean {
		super.handle(input, frame);
		const dir = direction(input);
		if (!dir || !this.keeps(dir)) return false;
		this.scrollBy(dir === "down" ? this.step : -this.step);
		return true;
	}
}
