import { Container } from "pixi.js";
import type { SymbolInstance } from "pixi-heresplash";

/** One entry of a list: a text (its label), or values for the row's Inputs; `id` keeps a row the same row when the list changes. */
export type Item = string | Readonly<Record<string, string | number | boolean>>;

export const itemKey = (item: Item, index: number): string => (typeof item === "string" ? item : String(item.id ?? index));

export const itemLabel = (item: Item): string => (typeof item === "string" ? item : String(item.label ?? item.id ?? ""));

export interface RowLayout {
	layout: "column" | "row" | "grid" | "free";
	columns: number;
	gap: number;
}

const made = new WeakMap<SymbolInstance, Item>();

interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** the entry a row made from data shows (undefined = not such a row) */
export function itemOf(clip: SymbolInstance): Item | undefined {
	return made.get(clip);
}

/**
 * Rows made from a template instance, one per entry: the template stays
 * hidden, each row is a new instance of its symbol at the template's
 * place, the rows before it (plus `gap`) further along. An entry with
 * `heading: true` is made from the `heading` template when there is one (a
 * title over the entries after it). Rows are kept by `itemKey`, so a list
 * that is set again keeps the row objects of the entries it still has.
 *
 * They live in `box`, a plain container (a clip's own layers drop objects
 * they did not place, and a clip whose parent is not a clip ticks by
 * itself); `follow()` keeps `box` drawn where the template's layer is.
 */
export class Rows {
	readonly box = new Container();
	private rows = new Map<string, SymbolInstance>();
	/** each template's box in its layer (from its origin), measured while it was still shown */
	private readonly sizes = new Map<SymbolInstance, Box>();

	constructor(
		readonly template: SymbolInstance,
		private readonly place: RowLayout,
		readonly heading: SymbolInstance | null = null
	) {
		this.box.label = "ui-rows";
		for (const t of heading ? [template, heading] : [template]) {
			const b = t.getLocalBounds();
			const [sx, sy] = [Math.abs(t.scale.x), Math.abs(t.scale.y)];
			this.sizes.set(t, { x: b.x * sx, y: b.y * sy, w: b.width * sx, h: b.height * sy });
			t.visible = false;
		}
	}

	/** in entry order */
	clips(): SymbolInstance[] {
		return [...this.rows.values()];
	}

	/** shows `items`; → the rows no entry has any more (the caller unbinds, then `drop`s them) */
	set(items: readonly Item[]): SymbolInstance[] {
		const before = this.rows;
		const now = new Map<string, SymbolInstance>();
		const { layout, columns, gap } = this.place;
		const cell = this.sizes.get(this.template) as Box;
		const cols = layout === "grid" ? Math.max(1, columns) : layout === "row" ? Infinity : 1;
		let along = 0;
		items.forEach((item, i) => {
			const t = this.heading && typeof item !== "string" && item.heading === true ? this.heading : this.template;
			let key = itemKey(item, i);
			while (now.has(key)) key += "'";
			let row = before.get(key);
			if (row?.symbolName !== t.symbolName) row = undefined;
			if (!row) {
				row = t.asset.create(t.symbolName);
				row.label = `${this.template.label}:${key}`;
				this.box.addChild(row);
			}
			now.set(key, row);
			made.set(row, item);
			const size = this.sizes.get(t) as Box;
			// rows of another height (a heading) line up by their edge, not their origin
			if (layout === "grid") this.put(row, (i % cols) * (cell.w + gap), Math.floor(i / cols) * (cell.h + gap));
			else if (layout === "row") this.put(row, along + cell.x - size.x, 0);
			else this.put(row, 0, along + cell.y - size.y);
			along += (layout === "row" ? size.w : size.h) + gap;
			if (typeof item === "string") row.inputs.set("label", item);
			else for (const [name, value] of Object.entries(item)) if (name !== "id") row.inputs.set(name, value);
		});
		const kept = new Set(now.values());
		this.rows = now;
		return [...before.values()].filter((row) => !kept.has(row));
	}

	/** a row where the template is, moved `dx`, `dy` in the template's layer */
	put(row: SymbolInstance, dx: number, dy: number): void {
		this.template.updateLocalTransform();
		row.setFromMatrix(this.template.localTransform);
		row.x += dx;
		row.y += dy;
	}

	/** a row of a "row" layout `offset` places from the template (fractions slide between) */
	slide(row: SymbolInstance, offset: number): void {
		const cell = this.sizes.get(this.template) as Box;
		this.put(row, offset * (cell.w + this.place.gap), 0);
	}

	drop(row: SymbolInstance): void {
		made.delete(row);
		row.destroy({ children: true });
	}

	/** keep `box` (a child of `parent`) where the template's layer is drawn */
	follow(parent: Container): void {
		if (this.box.parent !== parent) parent.addChild(this.box);
		else if (parent.children[parent.children.length - 1] !== this.box) parent.addChild(this.box);
		const layer = this.template.parent;
		if (!layer) return;
		this.box.setFromMatrix(parent.worldTransform.clone().invert().append(layer.worldTransform));
	}

	destroy(): void {
		for (const row of this.rows.values()) this.drop(row);
		this.rows.clear();
		this.box.destroy();
	}
}

