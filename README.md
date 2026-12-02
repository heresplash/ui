# pixi-heresplash-ui

Game UI for HereSplash animations: buttons, toggles, sliders, selectors,
text fields, key rows, menus and panels that work the same from a
keyboard, a gamepad (through [controlwrap](https://github.com/Hocti/controlwrap))
and the pointer. It is an editor plugin: a document that does not enable
it carries none of it.

- A symbol that uses the plugin is a control, a group or a scope
  (Properties › Object › UI › Role).
- What the cursor does to it arrives as the symbol's **Inputs** (`focus`,
  `down`, `on`, `ratio`, `current` …); how the symbol shows that — binds,
  a state machine, three nested clips — is the symbol's own business.
- What the player does comes out as clip events: `clip.on("press", …)`,
  `clip.on("change", (e) => e.value)`.
- A screen or panel is open while its instance is visible; only the one on
  top takes input.
- A game reads its players from the same source:
  `import { input } from "./ui/Ui"`.

`pnpm build` writes `dist/plugin/` — import that folder (or a zip of it)
in the editor's Plugins panel. Worked examples: `../demos/ui-controls`,
`ui-menus`, `ui-pong`.
