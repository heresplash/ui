import { type Part, UiControl } from "./node";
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

	/** a click: on its left arrow the option before, on an option that one, else the next */
	override activate(part?: Part): void {
		if (typeof part === "number") this.index = part;
		else this.index = this.at + (part === "left" ? -1 : 1);
	}

	override keeps(dir: Dir): boolean {
		return horizontal(dir);
	}
}

/** An option of a drop-down; `group` = the heading it is listed under ("" = none). */
export interface UiOption {
	label: string;
	group: string;
}

/**
 * One of a list that opens — or, `multiple`, any number of it. Closed, it
 * claims no direction, so it can sit in a row beside other controls;
 * open, every input is its own: up / down walk the options (headings are
 * skipped), confirm takes one (multiple: switches it, and the list stays
 * open), cancel closes.
 */
export class UiDropdown extends UiControl {
	multiple = false;
	private list: readonly UiOption[] = [];
	private at = 0;
	private picked = new Set<number>();
	private isOpen = false;
	private lit = 0;

	get options(): readonly string[] {
		return this.list.map((option) => option.label);
	}
	/** the chosen stay chosen when the new list still has them */
	set options(options: readonly (string | UiOption)[]) {
		const before = this.values;
		this.list = options.map((option) => (typeof option === "string" ? { label: option, group: "" } : option));
		this.isOpen = false;
		const labels = this.options;
		if (this.multiple) {
			this.picked = new Set(before.map((label) => labels.indexOf(label)).filter((i) => i >= 0));
			if (this.picked.size !== before.length) this.emit("change", this.values);
		} else {
			const kept = labels.indexOf(before[0] ?? "");
			this.at = Math.max(0, kept);
			if (kept < 0) this.emit("change", this.value);
		}
		this.emit("state");
	}

	/** the heading each option is under */
	get groups(): readonly string[] {
		return this.list.map((option) => option.group);
	}

	/** the chosen option (multiple: the first chosen, -1 = none) */
	get index(): number {
		return this.multiple ? (this.chosenIndexes[0] ?? -1) : this.at;
	}

	get chosenIndexes(): number[] {
		return this.multiple ? [...this.picked].sort((a, b) => a - b) : this.list.length ? [this.at] : [];
	}

	chosen(index: number): boolean {
		return this.multiple ? this.picked.has(index) : index === this.at;
	}

	/** the chosen options' labels, in list order */
	get values(): string[] {
		return this.chosenIndexes.map((i) => this.list[i].label);
	}
	set values(values: readonly string[]) {
		const labels = this.options;
		const to = values.map((label) => labels.indexOf(label)).filter((i) => i >= 0);
		if (!this.multiple) {
			if (to.length) this.choose(to[0]);
			return;
		}
		const next = new Set(to);
		if (next.size === this.picked.size && [...next].every((i) => this.picked.has(i))) return;
		this.picked = next;
		this.emit("state");
		this.emit("change", this.values);
	}

	/** what it shows closed: the chosen label (multiple: the chosen labels, comma separated) */
	get value(): string {
		return this.multiple ? this.values.join(", ") : (this.list[this.at]?.label ?? "");
	}
	set value(value: string) {
		this.values = this.multiple ? value.split(",").map((part) => part.trim()) : [value];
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
		this.lit = Math.max(0, this.index);
		this.emit("state");
		this.emit(open ? "open" : "close");
	}

	/** the pointer is over option `index` */
	point(index: number): void {
		if (!this.isOpen || index === this.lit || index < 0 || index >= this.list.length) return;
		this.lit = index;
		this.emit("state");
	}

	/** take option `index` and close; multiple: switch it, and stay open */
	choose(index: number): void {
		if (index < 0 || index >= this.list.length) return;
		if (this.multiple) {
			if (!this.picked.delete(index)) this.picked.add(index);
			this.lit = this.isOpen ? index : this.lit;
			this.emit("state");
			this.emit("change", this.values);
			return;
		}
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
		const n = this.list.length;
		if (dir === "up" || dir === "down") this.point((this.lit + (dir === "down" ? 1 : n - 1)) % n);
		else if (tapped(input, "confirm")) this.choose(this.lit);
		else if (tapped(input, "cancel") || tapped(input, "escape")) this.setOpen(false);
		return true;
	}

	override activate(): void {
		this.setOpen(!this.isOpen);
	}
}

/**
 * A text. The cursor landing on it only selects it; confirm (or a click)
 * starts the typing, and from then until it is committed or cancelled the
 * keyboard belongs to the text. The host owns the real text box: it
 * listens for "edit" / "end" and calls `type`, `commit`, `cancel`.
 *
 * While it is typed, the `suggestions` that have the text in them are
 * offered (`matches`, the ones starting with it first): up / down walk
 * them, confirm takes the one the cursor is on.
 */
export class UiTextField extends UiControl {
	maxLength = 64;
	/** several lines: cancel keeps what was typed (one key must not throw a long text away) */
	multiline = false;
	suggestions: readonly string[] = [];
	maxSuggestions = 6;
	private text = "";
	private before = "";
	private typing = false;
	private lit = -1;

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
		if (this.typing || !this.enabled) return;
		this.typing = true;
		this.before = this.text;
		this.emit("state");
		this.emit("edit");
	}

	/** what the host's text box holds now */
	type(value: string): void {
		if (!this.typing) return;
		const lit = this.lit;
		this.lit = -1;
		if (value !== this.text) this.value = value;
		else if (lit !== -1) this.emit("state");
	}

	/** the suggestions offered now: only while typing, and none when the text is the one match */
	get matches(): string[] {
		if (!this.typing || !this.suggestions.length) return [];
		const typed = this.text.trim().toLowerCase();
		const hits = this.suggestions.filter((s) => s.toLowerCase().includes(typed));
		hits.sort((a, b) => Number(!a.toLowerCase().startsWith(typed)) - Number(!b.toLowerCase().startsWith(typed)));
		if (hits.length === 1 && hits[0].toLowerCase() === typed) return [];
		return hits.slice(0, this.maxSuggestions);
	}

	/** the suggestion the cursor is on (-1 = on the text) */
	get highlight(): number {
		return this.lit;
	}

	/** put the cursor on suggestion `index` (-1 = back on the text) */
	point(index: number): void {
		const to = Math.min(this.matches.length - 1, Math.max(-1, index));
		if (to === this.lit) return;
		this.lit = to;
		this.emit("state");
	}

	/** suggestion `index` becomes the text, and the typing ends */
	take(index: number): void {
		const pick = this.matches[index];
		if (pick === undefined) return;
		this.lit = -1;
		this.value = pick;
		this.commit();
	}

	commit(): void {
		if (!this.end()) return;
		this.emit("commit", this.text);
	}

	cancel(): void {
		if (this.multiline) return this.commit();
		if (!this.end()) return;
		this.value = this.before;
		this.emit("cancel", this.text);
	}

	private end(): boolean {
		if (!this.typing) return false;
		this.typing = false;
		this.lit = -1;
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
		const dir = direction(input);
		if ((dir === "up" || dir === "down") && this.matches.length) this.point(this.lit + (dir === "down" ? 1 : -1));
		else if (tapped(input, "confirm")) {
			if (this.lit >= 0) this.take(this.lit);
			else this.commit();
		} else if (tapped(input, "cancel") || tapped(input, "escape")) this.cancel();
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
		if (this.waiting || !this.enabled) return;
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
