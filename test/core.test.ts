import { describe, expect, it } from "vitest";
import { linkTabs, NO_INPUT, type Rect, UiButton, UiCapture, UiDropdown, UiGroup, UiHoldButton, type UiInput, UiPager, UiRoot, UiScope, UiScroll, UiSelector, UiSlider, UiTabs, UiTextField, UiToggle, UiViewer, unreachable } from "../src/core";

const tap = (...buttons: string[]): UiInput => ({ ui_tap: buttons, ui_pressing: buttons, ui_repeat: [] });
const hold = (...buttons: string[]): UiInput => ({ ui_tap: [], ui_pressing: buttons, ui_repeat: [] });

function button(name: string, rect?: Rect): UiButton {
	const b = new UiButton();
	b.name = name;
	if (rect) b.rect = () => rect;
	return b;
}

function screen(layout: UiGroup["layout"], ...names: string[]) {
	const root = new UiRoot();
	const scope = new UiScope();
	scope.layout = layout;
	const buttons = names.map((name) => scope.add(button(name)));
	root.open(scope);
	return { root, scope, buttons };
}

const at = (root: UiRoot) => root.focus?.name;

describe("lists", () => {
	it("seats the cursor on the first control and walks a column", () => {
		const { root } = screen("column", "a", "b", "c");
		expect(at(root)).toBe("a");
		root.update(tap("down"));
		root.update(tap("down"));
		expect(at(root)).toBe("c");
		root.update(tap("down"));
		expect(at(root)).toBe("c");
		root.update(tap("right"));
		expect(at(root)).toBe("c");
	});

	it("skips what is disabled and wraps when the group loops", () => {
		const { root, scope, buttons } = screen("column", "a", "b", "c");
		buttons[1].disabled = true;
		scope.loop = true;
		root.update(tap("down"));
		expect(at(root)).toBe("c");
		root.update(tap("down"));
		expect(at(root)).toBe("a");
	});

	it("moves the cursor off a control that becomes disabled", () => {
		const { root, buttons } = screen("column", "a", "b");
		buttons[0].disabled = true;
		expect(at(root)).toBe("b");
	});

	it("walks a grid, and from above a short last row lands on its last cell", () => {
		const { root, scope } = screen("grid", "a", "b", "c", "d", "e");
		scope.columns = 3;
		root.update(tap("right"));
		root.update(tap("right"));
		expect(at(root)).toBe("c");
		root.update(tap("right"));
		expect(at(root)).toBe("c");
		root.update(tap("down"));
		expect(at(root)).toBe("e");
		root.update(tap("left"));
		expect(at(root)).toBe("d");
		root.update(tap("up"));
		expect(at(root)).toBe("a");
	});

	it("goes into a nested row and back out to the same place", () => {
		const { root, scope } = screen("column", "top");
		const row = scope.add(new UiGroup());
		row.layout = "row";
		row.add(button("left"));
		row.add(button("right"));
		scope.add(button("bottom"));
		root.update(tap("down"));
		expect(at(root)).toBe("left");
		root.update(tap("right"));
		expect(at(root)).toBe("right");
		root.update(tap("down"));
		expect(at(root)).toBe("bottom");
		root.update(tap("up"));
		expect(at(root)).toBe("right");
	});
});

describe("free placement", () => {
	it("moves to the nearest control in the pressed direction", () => {
		const root = new UiRoot();
		const scope = new UiScope();
		scope.layout = "free";
		scope.add(button("nw", { x: 0, y: 0, w: 40, h: 20 }));
		scope.add(button("ne", { x: 200, y: 5, w: 40, h: 20 }));
		scope.add(button("sw", { x: 10, y: 100, w: 40, h: 20 }));
		scope.add(button("far", { x: 400, y: 300, w: 40, h: 20 }));
		root.open(scope);
		root.update(tap("right"));
		expect(at(root)).toBe("ne");
		root.update(tap("left"));
		root.update(tap("down"));
		expect(at(root)).toBe("sw");
		root.update(tap("left"));
		expect(at(root)).toBe("sw");
		expect(unreachable(root)).toEqual([]);
		expect(at(root)).toBe("sw");
	});
});

describe("scopes", () => {
	it("gives a panel every input and hands the cursor back when it closes", () => {
		const { root, buttons } = screen("column", "a", "b");
		root.update(tap("down"));
		const pressed: string[] = [];
		buttons[1].on("press", () => pressed.push("b"));
		const panel = new UiScope();
		panel.closeOnCancel = true;
		const ok = panel.add(button("ok"));
		ok.on("press", () => pressed.push("ok"));
		root.open(panel);
		expect(at(root)).toBe("ok");
		expect(buttons[1].focused).toBe(false);
		expect(root.wantsGameInput).toBe(false);
		root.update(tap("up"));
		root.update(tap("confirm"));
		expect(pressed).toEqual(["ok"]);
		expect(root.pointerDown(buttons[0])).toBe(false);
		root.pointerUp(buttons[0]);
		root.pointerMove(buttons[0]);
		expect(at(root)).toBe("ok");
		expect(pressed).toEqual(["ok"]);
		root.update(tap("cancel"));
		expect(root.top).not.toBe(panel);
		expect(at(root)).toBe("b");
	});

	it("reports escape nobody used", () => {
		const { root } = screen("column", "a");
		let escapes = 0;
		root.on("escape", () => escapes++);
		root.update(tap("escape"));
		expect(escapes).toBe(1);
	});

	it("closes on a press outside when asked to", () => {
		const { root } = screen("column", "a");
		const panel = new UiScope();
		panel.closeOnOutside = true;
		panel.add(button("ok"));
		root.open(panel);
		root.pointerDown(null);
		expect(root.scopes.length).toBe(1);
		expect(at(root)).toBe("a");
	});
});

describe("pointer", () => {
	it("focuses on hover and clicks on release over the same control", () => {
		const { root, buttons } = screen("column", "a", "b");
		let presses = 0;
		buttons[1].on("press", () => presses++);
		root.pointerMove(buttons[1]);
		expect(at(root)).toBe("b");
		root.pointerDown(buttons[1]);
		root.update(NO_INPUT);
		expect(buttons[1].pressed).toBe(true);
		root.pointerUp(buttons[0]);
		expect(presses).toBe(0);
		root.pointerDown(buttons[1]);
		root.pointerUp(buttons[1]);
		expect(presses).toBe(1);
	});
});

describe("controls", () => {
	it("toggles, and keeps one of a set on", () => {
		const { root, scope } = screen("row");
		scope.pick = "one";
		const [a, b] = [scope.add(new UiToggle()), scope.add(new UiToggle())];
		a.name = "a";
		b.name = "b";
		const picks: unknown[] = [];
		scope.on("change", (i) => picks.push(i));
		root.update(tap("confirm"));
		expect([a.checked, b.checked]).toEqual([true, false]);
		root.update(tap("confirm"));
		expect(a.checked).toBe(true);
		root.update(tap("right"));
		root.update(tap("confirm"));
		expect([a.checked, b.checked]).toEqual([false, true]);
		expect(picks).toEqual(["a", "b"]);
		expect([scope.picked, scope.value]).toEqual([1, "b"]);
	});

	it("gives a group's value, and switches off everything inside a disabled group", () => {
		const { root, scope } = screen("column");
		const group = scope.add(new UiGroup());
		const boxes = ["easy", "normal", "hard"].map((name) => {
			const t = group.add(new UiToggle());
			t.name = name;
			return t;
		});
		const after = scope.add(button("after"));
		const heard: unknown[] = [];
		group.on("change", (v) => heard.push(v));
		boxes[0].set(true);
		boxes[2].set(true);
		expect(group.value).toEqual(["easy", "hard"]);
		group.pick = "one";
		group.value = "normal";
		expect(group.value).toBe("normal");
		expect(boxes.map((t) => t.checked)).toEqual([false, true, false]);
		expect(heard).toEqual([["easy"], ["easy", "hard"], "normal"]);
		const states: boolean[] = [];
		boxes[1].on("state", () => states.push(boxes[1].enabled));
		group.disabled = true;
		expect(states).toEqual([false]);
		expect(at(root)).toBe("after");
		root.update(tap("up"));
		expect(at(root)).toBe("after");
		expect(root.pointerDown(boxes[0])).toBe(false);
		expect(unreachable(root)).toEqual([]);
		group.disabled = false;
		root.update(tap("up"));
		expect(at(root)).toBe("normal");
		expect(after.enabled).toBe(true);
	});

	it("keeps left and right for a slider and a selector", () => {
		const { root, scope } = screen("row");
		const slider = scope.add(new UiSlider());
		const selector = scope.add(new UiSelector());
		selector.options = ["low", "high"];
		slider.step = 0.25;
		root.update(tap("right"));
		root.update({ ui_tap: [], ui_pressing: ["right"], ui_repeat: ["right"] });
		expect(slider.value).toBe(0.5);
		expect(root.focus).toBe(slider);
		root.setFocus(selector);
		root.update(tap("left"));
		expect(selector.value).toBe("high");
		selector.options = ["high", "ultra"];
		expect(selector.index).toBe(0);
		expect(unreachable(root)).toEqual([slider]);
	});

	it("opens a drop-down that owns the input until it closes", () => {
		const { root, scope } = screen("column");
		const drop = scope.add(new UiDropdown());
		scope.add(button("below"));
		drop.options = ["a", "b", "c"];
		root.update(tap("down"));
		expect(at(root)).toBe("below");
		root.update(tap("up"));
		root.update(tap("confirm"));
		expect(drop.open).toBe(true);
		root.update(tap("down"));
		root.update(tap("down"));
		expect(root.focus).toBe(drop);
		root.update(tap("confirm"));
		expect([drop.open, drop.value]).toEqual([false, "c"]);
		root.update(tap("confirm"));
		root.update(tap("up"));
		root.update(tap("cancel"));
		expect([drop.open, drop.value]).toEqual([false, "c"]);
		drop.activate();
		root.pointerDown(null);
		expect(drop.open).toBe(false);
	});

	it("chooses several options of a multiple drop-down, and skips past its headings", () => {
		const { root, scope } = screen("column");
		const drop = scope.add(new UiDropdown());
		drop.multiple = true;
		drop.options = [
			{ label: "Fire", group: "Magic" },
			{ label: "Ice", group: "Magic" },
			{ label: "Sword", group: "Melee" },
		];
		drop.value = "Ice, Nope";
		expect([drop.values, drop.groups]).toEqual([["Ice"], ["Magic", "Magic", "Melee"]]);
		const heard: unknown[] = [];
		drop.on("change", (v) => heard.push(v));
		root.update(tap("confirm"));
		expect([drop.open, drop.highlight]).toEqual([true, 1]);
		root.update(tap("down"));
		root.update(tap("confirm"));
		root.update(tap("up"));
		root.update(tap("confirm"));
		expect(drop.open).toBe(true);
		expect([drop.values, drop.value]).toEqual([["Sword"], "Sword"]);
		root.update(tap("cancel"));
		expect([drop.open, drop.values]).toEqual([false, ["Sword"]]);
		expect(heard).toEqual([["Ice", "Sword"], ["Sword"]]);
		drop.options = ["Sword", "Bow"];
		expect([drop.values, drop.index, drop.chosen(0)]).toEqual([["Sword"], 0, true]);
	});

	it("turns a selector by its arrows and its options when clicked", () => {
		const { root, scope } = screen("row");
		const selector = scope.add(new UiSelector());
		selector.options = ["a", "b", "c"];
		root.pointerDown(selector);
		root.pointerUp(selector, "left");
		expect(selector.value).toBe("c");
		root.pointerDown(selector);
		root.pointerUp(selector, 1);
		expect(selector.value).toBe("b");
		root.pointerDown(selector);
		root.pointerUp(selector);
		expect(selector.value).toBe("c");
	});

	it("offers suggestions while typing; up / down walk them, confirm takes one", () => {
		const { root, scope } = screen("column");
		const field = scope.add(new UiTextField());
		field.suggestions = ["Japan", "Taiwan", "Thailand", "Netherlands"];
		expect(field.matches).toEqual([]);
		root.update(tap("confirm"));
		expect(field.matches.length).toBe(4);
		field.type("tha");
		expect(field.matches).toEqual(["Thailand"]);
		field.type("an");
		expect(field.matches).toEqual(["Japan", "Taiwan", "Thailand", "Netherlands"]);
		field.type("lan");
		expect(field.matches).toEqual(["Thailand", "Netherlands"]);
		root.update(tap("down"));
		root.update(tap("down"));
		root.update(tap("down"));
		expect(field.highlight).toBe(1);
		root.update(tap("up"));
		root.update(tap("confirm"));
		expect([field.editing, field.value]).toEqual([false, "Thailand"]);
		field.edit();
		field.type("taiwan");
		expect(field.matches).toEqual([]);
		root.update(tap("confirm"));
		expect([field.editing, field.value]).toEqual([false, "taiwan"]);
	});

	it("keeps a multi-line text on cancel", () => {
		const { root, scope } = screen("column");
		const field = scope.add(new UiTextField());
		field.multiline = true;
		root.update(tap("confirm"));
		field.type("line 1\nline 2");
		root.update(tap("cancel"));
		expect([field.editing, field.value]).toEqual([false, "line 1\nline 2"]);
	});

	it("types into a text field only between confirm and commit / cancel", () => {
		const { root, scope } = screen("column");
		const field = scope.add(new UiTextField());
		scope.add(button("below"));
		field.value = "ab";
		const events: string[] = [];
		for (const e of ["edit", "end", "commit", "cancel"]) field.on(e, () => events.push(e));
		root.update(tap("confirm"));
		field.type("abc");
		root.update(tap("down"));
		expect(root.focus).toBe(field);
		root.update(tap("cancel"));
		expect(field.value).toBe("ab");
		root.update(tap("confirm"));
		field.type("xyz");
		root.update(tap("confirm"));
		expect(field.value).toBe("xyz");
		expect(events).toEqual(["edit", "end", "cancel", "edit", "end", "commit"]);
		field.edit();
		field.type("moved");
		root.update(NO_INPUT);
		root.pointerDown(scope.children[1] as UiButton);
		expect([field.editing, field.value, at(root)]).toEqual([false, "moved", "below"]);
	});

	it("fires a hold button once, after the hold", () => {
		const { root, scope } = screen("column");
		const b = scope.add(new UiHoldButton());
		b.seconds = 0.1;
		let presses = 0;
		b.on("press", () => presses++);
		root.update(tap("confirm"), 50);
		expect(b.progress).toBeCloseTo(0.5);
		root.update(NO_INPUT, 50);
		expect([presses, b.progress]).toEqual([0, 0]);
		for (let i = 0; i < 5; i++) root.update(hold("confirm"), 50);
		expect(presses).toBe(1);
	});

	it("waits for the host in a capture control", () => {
		const { root, scope } = screen("column");
		const key = scope.add(new UiCapture());
		scope.add(button("below"));
		root.update(tap("confirm"));
		root.update(tap("down"));
		expect([key.listening, root.focus]).toEqual([true, key]);
		key.resolve("KeyW");
		expect([key.listening, key.value]).toEqual([false, "KeyW"]);
	});
});

describe("tabs", () => {
	function tabbed() {
		const root = new UiRoot();
		const scope = new UiScope();
		const bar = scope.add(new UiGroup());
		bar.layout = "row";
		bar.pick = "one";
		const toggles = [bar.add(new UiToggle()), bar.add(new UiToggle())];
		const tabs = scope.add(new UiTabs());
		const pages = ["one", "two"].map((name) => {
			const page = tabs.add(new UiGroup());
			page.add(button(`${name}-a`));
			page.add(button(`${name}-b`));
			return page;
		});
		linkTabs(bar, tabs);
		root.open(scope);
		return { root, toggles, tabs, pages };
	}

	it("turns pages with the shoulder buttons and keeps the bar in step", () => {
		const { root, toggles, tabs } = tabbed();
		root.update(tap("down"));
		expect(at(root)).toBe("one-a");
		root.update(tap("nextTab"));
		expect([tabs.index, toggles[1].checked, at(root)]).toEqual([1, true, "two-a"]);
		root.update(tap("up"));
		expect(root.focus).toBe(toggles[1]);
		root.update(tap("left"));
		root.update(tap("confirm"));
		expect(tabs.index).toBe(0);
	});

	it("finds every page's controls reachable, and one cut off by a slider not", () => {
		const { root, pages } = tabbed();
		expect(unreachable(root)).toEqual([]);
		pages[1].layout = "row";
		pages[1].add(new UiSlider(), 1);
		expect(unreachable(root).map((c) => c.name)).toEqual(["two-b"]);
	});
});

describe("scroll", () => {
	it("follows the cursor, and leaves the view where the reader put it", () => {
		const root = new UiRoot();
		const scope = new UiScope();
		const list = scope.add(new UiGroup());
		list.scroll = new UiScroll(
			() => ({ x: 0, y: 0, w: 100, h: 100 }),
			() => ({ w: 100, h: 400 })
		);
		const scroll = list.scroll;
		for (let i = 0; i < 10; i++) list.add(button(`r${i}`)).rect = () => ({ x: 0, y: i * 40 - scroll.y, w: 100, h: 40 });
		root.open(scope);
		root.update(tap("down"));
		root.update(tap("down"));
		expect(scroll.y).toBe(20);
		expect(unreachable(root)).toEqual([]);
		expect(scroll.y).toBe(20);
		root.update({ ...NO_INPUT, ui_scroll: { x: 0, y: 1 } }, 100);
		expect(scroll.y).toBeCloseTo(128);
		root.update(NO_INPUT);
		expect(scroll.y).toBeCloseTo(128);
		root.pointerMove(list.children[9] as UiButton);
		expect(scroll.y).toBeCloseTo(128);
		root.update(tap("up"));
		expect(scroll.y).toBe(260);
		root.update({ ...NO_INPUT, ui_scroll: { x: 0, y: 1 } }, 10000);
		expect(scroll.y).toBe(300);
	});
});

describe("pages the host shows", () => {
	it("turn with the shoulder buttons and with their tab bar", () => {
		const root = new UiRoot();
		const scope = new UiScope();
		const pager = scope.add(new UiPager());
		pager.pages = 3;
		const bar = pager.add(new UiGroup());
		bar.layout = "row";
		bar.pick = "one";
		const toggles = [0, 1, 2].map(() => bar.add(new UiToggle()));
		linkTabs(bar, pager);
		const seen: unknown[] = [];
		pager.on("change", (i) => seen.push(i));
		root.open(scope);
		root.update(tap("nextTab"));
		root.update(tap("prevTab"));
		root.update(tap("prevTab"));
		expect([pager.index, toggles[2].checked, seen]).toEqual([2, true, [1, 0, 2]]);
		root.update(tap("right"));
		root.update(tap("confirm"));
		expect(pager.index).toBe(1);
	});
});

describe("a viewer", () => {
	it("scrolls with up / down and lets the cursor go at either end", () => {
		const root = new UiRoot();
		const scope = new UiScope();
		scope.add(button("above"));
		const viewer = scope.add(new UiViewer());
		scope.add(button("below"));
		viewer.view = () => ({ w: 100, h: 100 });
		viewer.content = () => ({ w: 100, h: 200 });
		root.open(scope);
		root.update(tap("down"));
		expect(root.focus).toBe(viewer);
		root.update(tap("down"));
		root.update(tap("down"));
		expect([viewer.offset, viewer.ratio, root.focus]).toEqual([100, 1, viewer]);
		root.update(tap("down"));
		expect(at(root)).toBe("below");
		root.update(tap("up"));
		root.update({ ...NO_INPUT, ui_scroll: { x: 0, y: -1 } }, 50);
		expect(viewer.offset).toBeCloseTo(46);
		expect(unreachable(root)).toEqual([]);
	});
});
