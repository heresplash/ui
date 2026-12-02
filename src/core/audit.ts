import { UiControl, UiGroup, type UiNode, UiTabs } from "./node";
import type { UiRoot } from "./root";
import { DIRS } from "./types";

/**
 * The controls of the top scope a pad cannot reach: every direction (and
 * every tab page) is tried from wherever the cursor is, with the same
 * `UiRoot.next` the player's presses go through. The tree is left as it
 * was found.
 */
export function unreachable(root: UiRoot): UiControl[] {
	const top = root.top;
	if (!top) return [];
	const controls: UiControl[] = [];
	const groups: UiGroup[] = [];
	const collect = (node: UiNode): void => {
		if (node instanceof UiControl) controls.push(node);
		else if (node instanceof UiGroup) {
			groups.push(node);
			node.children.forEach(collect);
		}
	};
	collect(top);
	const tabs = groups.filter((group): group is UiTabs => group instanceof UiTabs);
	const saved = { focus: root.focus, cursors: groups.map((group) => group.cursor), pages: tabs.map((t) => t.index) };
	const quiet = <T>(run: () => T): T => {
		const emits = [...groups, ...controls].map((node) => [node, node.emit] as const);
		for (const [node] of emits) node.emit = () => {};
		try {
			return run();
		} finally {
			for (const [node, emit] of emits) node.emit = emit;
		}
	};

	const seen = new Set<UiControl>();
	const visited = new Set<string>();
	const key = () => `${controls.indexOf(root.focus as UiControl)}|${tabs.map((t) => t.index).join(",")}`;
	const restore = (focus: UiControl | null, pages: number[]) => {
		tabs.forEach((t, i) => t.select(pages[i]));
		root.setFocus(focus);
	};
	quiet(() => {
		root.treeChanged();
		const queue: { focus: UiControl | null; pages: number[] }[] = [{ focus: root.focus, pages: tabs.map((t) => t.index) }];
		while (queue.length) {
			const state = queue.pop() as (typeof queue)[number];
			restore(state.focus, state.pages);
			if (visited.has(key())) continue;
			visited.add(key());
			if (root.focus) seen.add(root.focus);
			const moves: (() => void)[] = [
				...DIRS.map((dir) => () => void (root.focus?.blocks(dir) || root.move(dir))),
				...tabs.filter((t) => t.live).flatMap((t) => [() => t.select(t.index + 1), () => t.select(t.index - 1)]),
			];
			for (const move of moves) {
				restore(state.focus, state.pages);
				move();
				root.treeChanged();
				if (!visited.has(key())) queue.push({ focus: root.focus, pages: tabs.map((t) => t.index) });
			}
		}
		tabs.forEach((t, i) => t.select(saved.pages[i]));
		root.setFocus(saved.focus);
		groups.forEach((group, i) => (group.cursor = saved.cursors[i]));
	});
	return controls.filter((control) => !control.disabled && !seen.has(control));
}
