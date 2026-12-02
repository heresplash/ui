import type { UiViewer } from "../core";
import type { PageBox } from "./textBox";

/**
 * HTML that is only looked at — a page of rules, credits, a web page in a
 * frame — clipped to the place a viewer is drawn and moved by the
 * viewer's scroll. It takes no pointer and no keys, and nothing in it can
 * be selected: the control under it does the scrolling.
 */
export class HtmlView {
	readonly el: HTMLDivElement;
	private readonly inner: HTMLElement;
	private readonly offs: (() => void)[];

	constructor(viewer: UiViewer, host: HTMLElement, source: string, frameHeight: number, color: string) {
		const doc = host.ownerDocument;
		const el = (this.el = doc.createElement("div"));
		Object.assign(el.style, { position: "absolute", overflow: "hidden", pointerEvents: "none", userSelect: "none", color, font: "15px/1.5 system-ui, sans-serif" });
		// markup starts with a tag; anything else is the address of a page
		if (source.trim().startsWith("<")) {
			this.inner = doc.createElement("div");
			this.inner.innerHTML = source;
		} else {
			const frame = doc.createElement("iframe");
			frame.src = source;
			frame.tabIndex = -1;
			Object.assign(frame.style, { border: "0", width: "100%", height: `${frameHeight}px`, display: "block" });
			this.inner = frame;
		}
		el.appendChild(this.inner);
		host.appendChild(el);
		viewer.view = () => ({ w: el.clientWidth, h: el.clientHeight });
		viewer.content = () => ({ w: this.inner.scrollWidth, h: this.inner.offsetHeight });
		this.offs = [viewer.on("scroll", (y) => (this.inner.style.transform = `translateY(${-(y as number)}px)`))];
	}

	place(box: PageBox | null): void {
		const s = this.el.style;
		s.display = box ? "" : "none";
		if (!box) return;
		s.left = `${box.x}px`;
		s.top = `${box.y}px`;
		s.width = `${box.w}px`;
		s.height = `${box.h}px`;
	}

	destroy(): void {
		for (const off of this.offs) off();
		this.el.remove();
	}
}
