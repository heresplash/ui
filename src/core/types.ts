export type Dir = "up" | "down" | "left" | "right";

export const DIRS: readonly Dir[] = ["up", "down", "left", "right"];

/** One frame of menu input. controlwrap's `Input` fits as it is. */
export interface UiInput {
	ui_tap: readonly string[];
	ui_pressing: readonly string[];
	ui_repeat: readonly string[];
	ui_scroll?: { x: number; y: number };
}

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Size {
	w: number;
	h: number;
}

/** What a control is told every frame it has the cursor. */
export interface Frame {
	/** milliseconds since the last frame */
	dt: number;
	/** confirm is down, or the pointer is held on the control */
	held: boolean;
}

export const NO_INPUT: UiInput = { ui_tap: [], ui_pressing: [], ui_repeat: [] };

export const tapped = (input: UiInput, button: string): boolean => input.ui_tap.includes(button);

/** A direction this frame: a fresh press or a held one repeating. */
export function direction(input: UiInput): Dir | null {
	for (const dir of DIRS) if (input.ui_tap.includes(dir) || input.ui_repeat.includes(dir)) return dir;
	return null;
}

export const horizontal = (dir: Dir): boolean => dir === "left" || dir === "right";

export const forward = (dir: Dir): boolean => dir === "down" || dir === "right";
