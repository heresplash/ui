import { ControlWrap, type Input, type InputGroup, type mappingGroup } from "controlwrap";
import { Ticker } from "pixi.js";

export interface InputSetup {
	/** the game's own buttons: "hit", "jump" … */
	buttons?: string[];
	/** how many analog sticks the game reads */
	analog?: 0 | 1 | 2;
	/** one per keyboard player: direction / button → `KeyboardEvent.code` */
	keyboards?: mappingGroup[];
	/** button → pad button ("a", "x", "leftshoulder" …) */
	gamepad?: mappingGroup;
	/** the game buttons that also mean confirm / cancel in menus */
	menu?: { confirm?: string; cancel?: string };
}

const WASD: mappingGroup = { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD" };

/**
 * The keyboard and every pad, read once per screen refresh:
 *
 *   import { input } from "./ui/Ui";
 *   input.setup({ buttons: ["hit"], keyboards: [{ up: "KeyW", down: "KeyS", hit: "KeyF" }], gamepad: { hit: "a" } });
 *   const pad = input.player(0);          // a keyboard player (0–3) or a pad (100–103)
 *   if (pad?.button?.hit.just) …
 *
 * While a menu is on top the players' input is empty, so a game needs no
 * "is a menu open" test of its own.
 */
export class GameInput {
	/** set by the UI: a menu is on top */
	menuOpen = false;
	private ready = false;
	private at = -1;
	private group: InputGroup | null = null;

	get controlwrap(): ControlWrap {
		if (!this.ready) this.setup({});
		return ControlWrap.getInstance();
	}

	setup(setup: InputSetup): void {
		const cw = ControlWrap.getInstance();
		const ui_pair: Record<string, string> = {};
		if (setup.menu?.confirm) ui_pair.confirm = setup.menu.confirm;
		if (setup.menu?.cancel) ui_pair.cancel = setup.menu.cancel;
		const keyboards = setup.keyboards?.length ? setup.keyboards : [WASD];
		if (this.ready) cw.dispose();
		this.ready = true;
		ControlWrap.getInstance().wrappedInit({
			requirement: { direction: { dpad: false, analog: setup.analog ?? 0 }, button: setup.buttons ?? [], ui_pair },
			defaultGamePadmapping: setup.gamepad ?? {},
			defaultKeyboardmappings: keyboards,
		});
		this.group = null;
	}

	/** everything pressed this screen refresh */
	get frame(): InputGroup {
		const tick = Ticker.shared.lastTime;
		if (!this.group || tick !== this.at) {
			this.at = tick;
			this.group = this.controlwrap.update(this.menuOpen);
		}
		return this.group;
	}

	/** the menu channel: every device, as up / down / left / right / confirm / cancel … */
	get ui(): Input {
		return this.frame.ui;
	}

	/** one player's input this frame by controller id — keyboard players 0–3, pads 100–103; undefined = not there, or a menu is open */
	player(id: number): Input | undefined {
		return this.frame.player[id];
	}

	get players(): Record<number, Input> {
		return this.frame.player;
	}
}

export const input = new GameInput();
