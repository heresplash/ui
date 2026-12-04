import type { Layout } from "../core";

export const PLUGIN = "ui";

export type Role = "button" | "toggle" | "slider" | "selector" | "hold" | "text" | "key" | "dropdown" | "html" | "group" | "list" | "scroll" | "tabs" | "screen" | "panel";

/** The plugin's fields, as an export carries them (every field filled in). */
export interface UiData {
	role: Role;
	label: string;
	value: string;
	disabled: boolean;
	options: string;
	multiple: boolean;
	show: "one" | "all" | "peek";
	min: number;
	max: number;
	step: number;
	seconds: number;
	placeholder: string;
	textKind: "line" | "password" | "multiline";
	maxLength: number;
	textColor: string;
	source: string;
	frameHeight: number;
	button: string;
	controller: number;
	layout: Layout;
	columns: number;
	gap: number;
	loop: boolean;
	pickOne: boolean;
	closeOnCancel: boolean;
	closeOnOutside: boolean;
	gameInput: boolean;
}
