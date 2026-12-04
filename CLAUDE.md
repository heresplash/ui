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
| `plugin/` | `plugin.json` (the fields, Properties › Object › UI) and `library.json` (the template symbols the plugin brings; WRITTEN by `pnpm build:library`, never by hand). |
| `templates/kit.mjs` | the template symbols, DRAWN through the editor's commands (`buildKit(ed)`), and what a build script needs (`enablePlugin(ed)` → the templates' ids, `tools(ed)`: `place`, `placeOn` a page, `pages`, `inputs`, `binds`, `ui`). |
| `test/` | vitest for the core. |

- `pnpm check` = type check (core alone, then all) + tests. `pnpm build` →
  `dist/plugin/` (what the editor imports; `scripts/Ui.js` has the core
  and controlwrap bundled in). After a change in `templates/kit.mjs`:
  `HM05_URL=<editor dev server> pnpm build:library`, then `pnpm build`.
- gamepad_standardizer's five per-OS controller tables are kept OUT of the
  bundle (`scripts/build.mjs` `noBundledTables`, owner 2026-12-02): its
  default mode downloads SDL_GameControllerDB from GitHub the first time a
  non-standard pad is plugged in and caches it. Never `configureDB({mode:
  "bundled"})` here.
- The editor side this needs is on hm05 branch `feat/ui-kit` until merged:
  plugins carrying Library symbols (`plugin.json` "library",
  `window.hm05.libraryItems`). Pause = controlwrap's `escape` (Esc and a
  pad's Start), which reaches the game as the clip event `escape` when no
  menu used it; nothing claims keys (a game does not use the player's
  "Player controls" entry).
- Types of `pixi-heresplash` / `pixi.js` / `controlwrap` come from the
  checkouts beside this repo (`tsconfig.json` `paths`); controlwrap is
  bundled from `../../hocti_projects/domgameonline/libs/controlwrap`
  (`CONTROLWRAP=<repo>` to change) because npm only has 1.3.3.
- **The contract with a symbol is its Inputs**, nothing else: `focus`,
  `down`, `disabled` (also when a group it is in is), `on`, `ratio`,
  `current`, `index`, `count`, `offset` (a peek selector's rows),
  `progress`, `editing`, `listening`, `active`, `open`, `scrollable`,
  `label` (+ any field of a data entry); triggers `click`, `changed`.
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
- Roles beyond the single controls: **tabs** = `UiPager`, one page per
  section of the symbol's own timeline (the entry script stops the clip
  there; a pick-one group right inside is its tab bar, `linkTabs`);
  **html** = `UiViewer` + `htmlView.ts` (markup or an iframe, overlaid,
  never interactive). Tab is `preventDefault`ed: the browser walking its
  focus off the page would stop every key.
- Scripts read / write any control or group by its clip: `valueOf`,
  `setValue`, `setDisabled`, `setItems` (module functions; a write before
  the UI saw the clip waits in a WeakMap, `feed` applies it). The entry
  script binds every shown clip in its own `onCreate`, so scene scripts
  bound after it (enabling the plugin puts it first) read values at once.
  A group's `value` = the names of its toggles that are on (pick one: the
  one name); its clip hears `change` with it. A disabled group switches
  off everything inside (`UiNode.enabled` walks up); entering a pick-one
  group lands on the one that is on.
- Forms: **text** `textKind` line / password / multiline (`textarea`;
  cancel keeps the text), `placeholder`, suggestions = `options` or
  `setItems`, shown while typing as floating rows from its `option`
  instance (taken on pointer DOWN: the press blurs the text box).
  **dropdown** `multiple` (confirm switches, stays open), groups in
  `options` (`"Melee: a, b; Magic: c"`) shown from its `heading`
  instance. **selector** `show` one / all / peek: all / peek make rows
  from its `option` instance (`Rows.slide` places peek rows each frame);
  a press on its `left` / `right` instance or a row is a `Part` passed to
  `activate`. An HTML overlay under an open floating list is hidden while
  the list is open. Row templates sit on eye-hidden layers in the kit
  (out of sight while editing, still exported).
- Data (`rows.ts`): **list** = rows made from its `item` instance, one per
  entry of `setItems(clip, entries)` (module function, read once per call),
  kept by `itemKey` (`id`, or the text) so the cursor survives new data;
  `itemOf(row)`. **dropdown** = `UiDropdown`, options from the field or
  `setItems`; its open rows (from its `option` instance) float at the top
  of the stage (`Ui.floating`, never muted). Rows live in a plain
  container (`Rows.box`): a clip's layer holders drop objects they did not
  place, and a clip whose parent is not a clip ticks by itself.
- **scroll** = a `UiGroup` with a `UiScroll`: `view` is hidden and a
  `Graphics` rectangle its size masks `content` — pixi only lets the
  pointer through a mask whose own hit test says so, and a clip has none.
  Its box (`node.rect`) is the window, not the content.
- The pointer: hover / press focus never scroll a view (`setFocus(c,
  false)`). The wheel is read from the canvas DOM event (`onWheel`, the
  innermost scroll / html view under it): pixi's wheel event never reached
  the clips' listeners. Overlays and the wheel convert with `cssScale`
  (pixi's units are CSS px when the canvas is at the screen's ratio).
- Until the player first presses or points (`UiRoot.touched`), the cursor
  is re-seated in reading order whenever the screen changes, so the first
  selection does not depend on which clip was found first.
- Demos = the proof: `../demos/ui-controls`, `ui-menus`, `ui-pong`,
  `ui-tabs`, `ui-lists`, `ui-forms` (`cd ../demos/_tools && node ../ui-<x>/build.mjs`; each plays
  the preview with the keyboard and asserts). After a change in `src/pixi`
  or `templates`: build, then rebuild the six.
- Not built yet: drawing the text box /
  HTML view INTO the canvas (HTML-in-canvas: still an origin trial; today
  both are overlays, always in front, sized in CSS px), fields shown only
  for their role (needs a plugin-format change in hm05).
