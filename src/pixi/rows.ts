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

/** the entry a row made from data shows (undefined = not such a row) */
export function itemOf(clip: SymbolInstance): Item | undefined {
	return made.get(clip);
}

/**
 * Rows made from one template instance, one per entry: the template stays
 * hidden, each row is a new instance of its symbol at the template's place
 * plus its index × the template's size. Rows are kept by `itemKey`, so a
 * list that is set again keeps the row objects of the entries it still has.
 *
 * They live in `box`, a plain container (a clip's own layers drop objects
 * they did not place, and a clip whose parent is not a clip ticks by
 * itself); `follow()` keeps `box` drawn where the template's layer is.
 */
export class Rows {
	readonly box = new Container();
	private rows = new Map<string, SymbolInstance>();
	/** the template's size in its layer, measured while it was still shown */
	private readonly size: { w: number; h: number };

	constructor(
		readonly template: SymbolInstance,
		private readonly place: RowLayout
	) {
		this.box.label = "ui-rows";
		const b = template.getLocalBounds();
		this.size = { w: b.width * Math.abs(template.scale.x), h: b.height * Math.abs(template.scale.y) };
		template.visible = false;
	}

	/** in entry order */
	clips(): SymbolInstance[] {
		return [...this.rows.values()];
	}

	/** shows `items`; → the rows no entry has any more (the caller unbinds, then `drop`s them) */
	set(items: readonly Item[]): SymbolInstance[] {
		const before = this.rows;
		const now = new Map<string, SymbolInstance>();
		const t = this.template;
		const w = this.size.w + this.place.gap;
		const h = this.size.h + this.place.gap;
		t.updateLocalTransform();
		const cols = this.place.layout === "grid" ? Math.max(1, this.place.columns) : this.place.layout === "row" ? Infinity : 1;
		items.forEach((item, i) => {
			let key = itemKey(item, i);
			while (now.has(key)) key += "'";
			let row = before.get(key);
			if (!row) {
				row = t.asset.create(t.symbolName);
				row.label = `${t.label}:${key}`;
				this.box.addChild(row);
			}
			now.set(key, row);
			made.set(row, item);
			row.setFromMatrix(t.localTransform);
			row.x += (i % cols) * w;
			row.y += Math.floor(i / cols) * h;
			if (typeof item === "string") row.inputs.set("label", item);
			else for (const [name, value] of Object.entries(item)) if (name !== "id") row.inputs.set(name, value);
		});
		const gone = [...before].filter(([key, row]) => now.get(key) !== row).map(([, row]) => row);
		this.rows = now;
		return gone;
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

