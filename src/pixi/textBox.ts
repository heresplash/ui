import type { UiTextField } from "../core";

export interface PageBox {
	x: number;
	y: number;
	w: number;
	h: number;
	/** CSS px per stage unit */
	k: number;
}

export type TextKind = "line" | "password" | "multiline";

/** stage px of a multi-line text; one line is sized by the box */
const LINES_FONT = 18;

/**
 * The real text box of a text field, laid over the place the field is
 * drawn. It is there all the time the field is on stage (so the text, the
 * caret and the system keyboard are the browser's own) and takes the
 * pointer and the keys only while the field is being typed in.
 */
export class TextBox {
	readonly el: HTMLInputElement | HTMLTextAreaElement;
	private readonly offs: (() => void)[];

	constructor(
		private readonly field: UiTextField,
		host: HTMLElement,
		{ color, kind, placeholder }: { color: string; kind: TextKind; placeholder: string }
	) {
		const doc = host.ownerDocument;
		const lines = kind === "multiline";
		const el = (this.el = lines ? doc.createElement("textarea") : doc.createElement("input"));
		if (el instanceof HTMLInputElement) el.type = kind === "password" ? "password" : "text";
		el.tabIndex = -1;
		el.autocomplete = kind === "password" ? "current-password" : "off";
		el.spellcheck = false;
		el.placeholder = placeholder;
		el.className = "hs-ui-text";
		Object.assign(el.style, { position: "absolute", margin: "0", padding: lines ? "0.35em 0.5em" : "0 0.4em", border: "0", outline: "0", background: "transparent", boxSizing: "border-box", font: "600 16px system-ui, sans-serif", color, caretColor: color, resize: "none", overflow: lines ? "auto" : "", lineHeight: lines ? "1.35" : "" });
		placeholderLook(doc);
		host.appendChild(el);
		const keys = (e: KeyboardEvent) => {
			if (!field.editing) return;
			// the keys are the text's: the menu must not move behind what is typed
			e.stopPropagation();
			const offered = field.matches.length;
			if ((e.key === "ArrowDown" || e.key === "ArrowUp") && offered) field.point(field.highlight + (e.key === "ArrowDown" ? 1 : -1));
			else if (e.key === "Enter" && (!lines || e.ctrlKey || e.metaKey)) {
				if (field.highlight >= 0) field.take(field.highlight);
				else field.commit();
			} else if (e.key === "Tab") field.commit();
			else if (e.key === "Escape") field.cancel();
			else return;
			e.preventDefault();
		};
		const win = doc.defaultView as Window;
		win.addEventListener("keydown", keys, true);
		const typed = () => field.type(el.value);
		const blur = () => field.commit();
		el.addEventListener("input", typed);
		el.addEventListener("blur", blur);
		this.offs = [
			() => win.removeEventListener("keydown", keys, true),
			field.on("edit", () => {
				el.focus();
				if (!lines) el.select();
			}),
			field.on("end", () => el.blur()),
			field.on("state", () => this.show()),
		];
		this.show();
	}

	private show(): void {
		const { el, field } = this;
		if (el.value !== field.value) el.value = field.value;
		el.maxLength = field.maxLength;
		el.readOnly = !field.editing;
		el.style.pointerEvents = field.editing ? "auto" : "none";
	}

	/** where the field is drawn now, in the host element's CSS px */
	place(box: PageBox | null): void {
		const s = this.el.style;
		s.display = box ? "" : "none";
		if (!box) return;
		s.left = `${box.x}px`;
		s.top = `${box.y}px`;
		s.width = `${box.w}px`;
		s.height = `${box.h}px`;
		s.fontSize = `${this.el instanceof HTMLTextAreaElement ? LINES_FONT * box.k : box.h * 0.55}px`;
	}

	destroy(): void {
		for (const off of this.offs) off();
		this.el.remove();
	}
}

/** a placeholder is the text's own colour, faint (`::placeholder` has no inline style) */
function placeholderLook(doc: Document): void {
	if (doc.getElementById("hs-ui-text-style")) return;
	const style = doc.createElement("style");
	style.id = "hs-ui-text-style";
	style.textContent = ".hs-ui-text::placeholder{color:inherit;opacity:.45}";
	doc.head.appendChild(style);
}
