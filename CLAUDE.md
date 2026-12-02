# ui (agent signpost)

The HereSplash UI kit: menus and controls a keyboard, a gamepad or the
pointer drives, loaded only by documents that use it (an editor
**plugin**, `plugin/plugin.json`). Web only — game engines have their own
UI; nothing here is ported to `../runtimes`. The navigation rules were
learnt from the owner's `domgameui` (read, not imported) and rewritten.

| Folder | What |
| --- | --- |
| `src/core/` | THE navigation logic. Pure TypeScript: no DOM, no pixi, no controlwrap (`tsconfig.core.json` has no DOM lib and its own `rootDir`, so an import from outside fails the type check). Tree = `UiScope` › `UiGroup` › `UiControl`; `UiRoot` = the stack of open scopes + the one cursor. |
| `src/pixi/` | the plugin's entry script for pixi-heresplash (`Ui.ts`): clips ↔ nodes, Inputs in, clip events out, the pointer, the text box; `input.ts` = controlwrap read once per frame (`import { input } from "./ui/Ui"` in a game script). |
| `plugin/plugin.json` | the plugin's fields (Properties › Object › UI). |
| `templates/kit.mjs` | the template symbols, DRAWN through the editor's commands (`buildKit(ed)`); the demos call it. |
| `test/` | vitest for the core. |

- `pnpm check` = type check (core alone, then all) + tests. `pnpm build` →
  `dist/plugin/` (what the editor imports; `scripts/Ui.js` has the core
  and controlwrap bundled in).
- Types of `pixi-heresplash` / `pixi.js` / `controlwrap` come from the
  checkouts beside this repo (`tsconfig.json` `paths`); controlwrap is
  bundled from `../../hocti_projects/domgameonline/libs/controlwrap`
  (`CONTROLWRAP=<repo>` to change) because npm only has 1.3.3.
- **The contract with a symbol is its Inputs**, nothing else: `focus`,
  `down`, `disabled`, `on`, `ratio`, `current`, `index`, `progress`,
  `editing`, `listening`, `active`, `label`; triggers `click`, `changed`.
  An Input a symbol does not have is skipped. Never name one `value`: in a
  bind that word means "what the timeline says".
- **A scope is open while its clip is visible**; hidden clips keep their
  nodes (a panel shown again has its values). Only `UiRoot.top` takes
  input; under a menu everything beside its clip is switched off for the
  pointer (`Ui.mute`). The stage (`app.stage`) is never made interactive:
  that changes what its children's hit tests answer.
- A control that uses left / right itself (slider, selector) says so in
  `keeps(dir)`; `unreachable(root)` walks the real moves and lists the
  controls a pad cannot get to. The demos fail their build on any.
- Demos = the proof: `../demos/ui-controls`, `ui-menus`, `ui-pong`
  (`cd ../demos/_tools && node ../ui-<x>/build.mjs`; each plays the
  preview with the keyboard and asserts). After a change in `src/pixi` or
  `templates`: `pnpm build`, then rebuild the three.
- Not built yet: tabs / scroll / drop-down in the pixi entry (the core has
  them, tested), lists filled from data, templates carried BY the plugin
  (the editor's plugins cannot hold Library symbols yet — the demos draw
  the kit), HTML-in-canvas drawing of the text box.
