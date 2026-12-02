import type { UiTextField } from "../core";

export interface PageBox {
	x: number;
	y: number;
	w: number;
	h: number;
}

/**
 * The real text box of a text field, laid over the place the field is
 * drawn. It is there all the time the field is on stage (so the text, the
 * caret and the system keyboard are the browser's own) and takes the
 * pointer and the keys only while the field is being typed in.
 */
export class TextBox {
	readonly el: HTMLInputElement;
	private readonly offs: (() => void)[];

	constructor(
		private readonly field: UiTextField,
		host: HTMLElement,
		color: string
	) {
		const el = (this.el = host.ownerDocument.createElement("input"));
		el.type = "text";
		el.tabIndex = -1;
		el.autocomplete = "off";
		el.spellcheck = false;
		Object.assign(el.style, { position: "absolute", margin: "0", padding: "0 0.4em", border: "0", outline: "0", background: "transparent", boxSizing: "border-box", font: "600 16px system-ui, sans-serif", color, caretColor: color });
		host.appendChild(el);
		const stop = (e: KeyboardEvent) => {
			if (!field.editing) return;
			// the keys are the text's: the menu must not move behind what is typed
			e.stopPropagation();
			if (e.key === "Enter") field.commit();
			else if (e.key === "Escape") field.cancel();
			else return;
			e.preventDefault();
		};
		const win = host.ownerDocument.defaultView as Window;
		win.addEventListener("keydown", stop, true);
		const typed = () => field.type(el.value);
		const blur = () => field.commit();
		el.addEventListener("input", typed);
		el.addEventListener("blur", blur);
		this.offs = [
			() => win.removeEventListener("keydown", stop, true),
			field.on("edit", () => {
				el.focus();
				el.select();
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
		s.fontSize = `${box.h * 0.55}px`;
	}

	destroy(): void {
		for (const off of this.offs) off();
		this.el.remove();
	}
}
