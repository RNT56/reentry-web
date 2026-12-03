# Reentry interface overhaul

Implemented 3 December 2026. Each workspace now keeps its selected subject, current state and next action together. Direct links and browser history carry the subject through research, trading, reading and account settings.

## Appearance

Choose **Dark**, **Light** or **Paper** from the header. The same control is available before sign-in and on the public Journal. The browser remembers the choice, applies it before the first paint and synchronizes it across open tabs. Changing appearance keeps the current form, chart and reading position in place.

Dark is the default. Light uses cool neutral surfaces and deep green accents. Paper uses warm ivory surfaces, ink-colored rules and serif type for major titles and long-form reading. Financial figures retain tabular numerals. Each palette covers chart series, trade direction, status, focus, selection, overlays, fullscreen and article previews.

![The same Intel position in Dark, Light and Paper at a 390-pixel viewport.](appearance-modes.webp)

## Workspace changes

| Workspace | What changed |
| --- | --- |
| Portfolio | Position value is the primary amount. Shares, last price, invested amount and quote coverage are labeled. Expand valuation coverage to inspect individual prices and take the relevant refresh or manual-estimate action. Manage position groups purchases, settings and removal. |
| Sale planning and Buybacks | An estimate shows quantity, price, fees, tax, available cash and the target. Recording the sale confirms execution details and creates a receipt. The open buyback leads to an actual quantity, price, fee and date, followed by the completed share change. |
| Research and watchlists | Evidence brings together collection coverage, source freshness and watch status. Collect sources, Run brief and Watch scenarios show their distinct scopes. The paid workflow identifies its model, budget and applicable maximum before submission. The asset picker distinguishes list membership from visibility in All assets and supports Undo. |
| Analysis and Scenarios | The chart toolbar precedes the plot. Range, currency, chart type, Log scale, Fit, Fullscreen and Help are available with the chart. Saved slots and sync status sit beside its name. Marks support precise numeric editing, and local recovery handles conflicting saves. On a phone, chart gestures can be enabled explicitly. Scenario review shows the condition, cited change, deadline and range, with separate actions to verify the condition or acknowledge the update. |
| Strategies | Parameters remain open across comparisons. The result identifies the applied capital, fee, spread and returned currency. Selected paths display cash, shares, costs and drawdown. Distinct patterns identify series, and a failed refresh keeps the previous comparison available with Retry. |
| Markets | The category, indicator picker and chart follow the same series. Inspecting an observation shows its date, unit and prior reading. Source details and a local refresh action stay with the data. Browser Back restores the previous investigation. |
| Capitol | The compact disclosure ledger keeps filer, instrument, action, original amount band and filing date visible on phones. Expand a filing for its owner, transaction date, disclosure lag and official document. Follow its filer, asset or modeled performance and return to the same filtered record. Performance places the period, assumption, priced coverage and methodology with the result. |
| Journal | Public and signed-in archives show filters, active query and result count together. Returning from an edition retains the query. Readers can use passage links, focus mode and the mapped claim’s edition and source provenance, then open a private copy of its scenario. |
| Studio and media | Draft state stays beside Save and Preview. An explicit publication review shows the public title, text, listings, sources and scenario map. Editing tools retain the passage selection and editor mode. Inserted media has an inline preview and renders in the reviewed edition. Generated content identifies its scope and applicable spend. |
| Account, identity and Owner | Account shows effective defaults, backup replacement counts, password and session consequences, AI connections, model and spending limits. Failed saves preserve editable values and offer Retry beside the action. Owner prioritizes operational exceptions, groups diagnostics and confirms queue cancellation with its actual result. Account provides a return link to the originating workspace. |

## Shared interaction details

- Navigation names each destination and marks the active workspace and section. Account is labeled on phones. Horizontal section rails reveal the selected item when selection or viewport width changes.
- Shared typography uses 14–16px for common body and control text, 12–13px for supporting detail and an 11px reference for constrained plot labels. Selected controls use text, borders, patterns or icons alongside color.
- Drawers enter from their visible edge. Mobile sheets enter from below and desktop panels from the side. Focus, reduced-motion changes, viewport changes and replacement surfaces can cancel obsolete motion. Close returns focus to the opener.
- Dialogs retain their title and close action while the body scrolls. Short viewports release secondary sticky regions. Coarse-pointer controls have enlarged targets, and chart Help explains how to return to page scrolling.
- **Close help** keeps a fullscreen chart open. In WebKit, pressing Escape can leave native fullscreen and dismiss Help together. The chart restores focus to its expand control.
- Portfolio sync, chart autosave, research runs, comparisons, account saves and operational actions show feedback in context. Local recovery keeps available data or the user's pending inputs visible.

## Verification

The local acceptance fixtures use synthetic holdings, filings, quotes, evidence, editions and service responses. They exercise success and recovery through the ordinary browser controls. The interface checks include phone and desktop layouts, keyboard navigation, reduced motion, browser history and appearance persistence.

The reference journeys cover signing in to a research deep link, recording and completing a buyback, editing a saved chart, deciding a monitored change, repeating a strategy comparison, inspecting a historical indicator, following a disclosure, reading a mapped edition, editing and reviewing a draft, and changing account defaults. Regression tests also cover the underlying calculations, permissions, queue state, publication provenance and concurrent saves.

| Check | Result |
| --- | --- |
| Route and appearance sweep | 120 combinations across the three appearances and phone or desktop layouts. The sweep found zero page overflows, JavaScript errors or appearance mismatches. |
| End-to-end journeys | All ten reference journeys passed on local fixtures. Coverage included an actual chart revision conflict with both versions retained, review and publication of a test edition, private scenario copying, backup export and restore, virtual passkey registration and removal, and cancellation of queued test jobs. |
| Navigation | The header and navigation fit at 13 widths from 320 to 1440px. Cross-tab changes, the keyboard skip link, destination-load Retry and return from Account to a selected workspace were exercised in the browser. |
| Initial chart view | At 390 × 844px, the Research chart toolbar and the full plot fit above bottom navigation. The plot occupied y510–729px on the populated test listing. At 1440 × 950px it occupied y431–773px. |
| Accessibility | Seven populated workspaces in each appearance passed targeted axe checks for contrast, accessible names, labels and duplicate IDs. Separate computed-color checks covered 1,839 visible enabled text instances, including SVG labels and gradient surfaces. |
| Reflow and keyboard | 44 checks covered a 720 × 450 CSS viewport equivalent to 200% browser zoom, a doubled root font size and two short viewport sizes. Focused controls, form submission and fullscreen exit were reachable. These checks used browser viewport emulation. |
| Application tests | All 505 tests passed, including valuation coverage, scenario deadlines, drawing controls, account changes, disclosure navigation and edition provenance. |
