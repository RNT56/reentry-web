# Interface system

Shared field geometry, validation and dialogs live in `src/styles/controls.css`. The workspace layout and navigation establish the reading edge and viewport offsets. The final appearance and workflow styles in `src/style.css` apply the palettes and responsive feature layouts. Shared typography and touch sizes are defined in `src/styles/components.css`. Amount fields inside `.input-wrap` use the numeric field scale. Mobile form fields retain a 16px text size.

The header exposes a labeled native appearance selector on the account screen, in the workspace, in the public Journal and in the calculator. The bootstrap applies the saved palette before paint. Use role-based colors from `src/styles/themes.css` for component text, surfaces and graphics. The dark values remain the component defaults. See the [interface overhaul](UI-OVERHAUL.md) for the appearance preview and workflow inventory.

`installControls()` progressively enhances single-select fields with a select-only combobox. The native select remains the form value and validation source. Options use textContent, not HTML. Pointer selection, arrow keys, Home/End, type-ahead, Enter, Escape and Tab are supported. Popovers float above dialogs, choose the available side of the field, and close on outside focus, scrolling, resizing or dialog dismissal. Browsers without the Popover API keep styled native selects. Multiple/listbox selects and `data-native` selects are left native.

Dynamic option markup, disabled states, required fields and validation attributes are observed. Dispatch a `change` event after changing a select's value programmatically. Do not find submit actions with `form.querySelector('button')`: enhanced selects contain non-submit buttons. Use an explicit submit selector or stable action hook.

## Account entry

`src/shared/auth-screen.js` renders the same account layout on first load, on private deep links and after sign-out. `src/features/identity/session.js` hydrates the form and changes the fields in place. Sign in, Create account and recovery share one heading, appearance picker and public navigation. Switching modes retains the username and clears secret fields. On wide screens the illustration stays mounted while the form changes. At narrower widths the form has the full column.

## Surface hierarchy

Give a workspace one reading edge. Group related rows with headings and fine rules. Use a stronger surface for an interactive plot, a selected row, a floating menu or a dialog. Keep actions next to the value or selection they affect. A retry or empty state should take only the room its message and action need.

## Scrolling decisions

| Surface | Desktop | Mobile |
| --- | --- | --- |
| App navigation | Sticky compact header | Sticky identity/actions; bottom navigation with safe areas |
| Portfolio | Sticky holdings rail; bounded list; planner identity retained | One document scroll with a compact holdings picker and a target dock when the active planner target is offscreen |
| Research | Sticky tab rail and active ticker; bounded source sidebar | Compact sticky tab rail; content scrolls in the document |
| Strategies | Parameters and charts scroll together | Two-column inputs; full-width Compare action |
| Markets | Sticky category rail; selected chart stays beside the indicator list on wide, tall screens | Categories stay accessible; chart and indicators share document scroll |
| Studio | Article rail and writing actions stay accessible; article text expands | Horizontal article picker; content and writing actions scroll with the document |
| Settings / Owner | Document scroll; long ledgers scroll inside a bounded table with retained headings | Document scroll; tables retain horizontal exploration |
| Public article | Compact reading bar; bounded section rail | Reading bar; section links scroll horizontally in normal flow |
| Dialogs | Fixed title/close controls; content scrolls inside; action row retained | Same structure, sized to the dynamic viewport |

Short viewports release secondary sticky surfaces. The on-screen keyboard suppresses bottom navigation and target dock. Reduced-motion preferences disable decorative transitions. Scroll offsets account for retained navigation so focused fields and anchors remain visible.

## Verification

Check sign-in on both the homepage and a private research link. Try closed registration, a rejected password, recovery key confirmation, recovery and sign-out. Verify that focus follows the current form. Check the public calculator in both languages and the fallback notices with no legal configuration.

Exercise settings changes, dependent model menus, asset entry, strategy currency changes and modal dropdowns after changing shared controls. Check 320px/390px mobile and desktop widths, keyboard selection and Escape, long content, form submission, viewport resizing and route changes. Use synthetic local data for edits and publication previews.
