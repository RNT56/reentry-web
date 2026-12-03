# Opening journal edition

Research cutoff: 15 November 2026. Review deadline: 15 November 2027.

Each manuscript also has a complete German version in its `.de.md` file. German prose, figure captions and labels, scenario passages and source titles are linked through `translations.de` in `edition.json`. The preparation script resolves the German body file into the same translation payload accepted by Studio and validates both languages. These local translations require saving to the corresponding draft or edition before they appear in the live Journal.

All three completed manuscripts are saved in the configured author's live Studio as private draft revision 2. An independent database readback verified the complete bodies, titles, sources, asset associations and scenario passages. Nothing was published. The empty starter draft remains unchanged.

| Article | Central assumption | Conditional value, USD/share | Visuals |
| --- | --- | --- | --- |
| Intel: Better factories should mean better earnings per share | Manufacturing progress improves earnings and cash without dilution absorbing the recovery | 27 to 41 | 5 |
| NVIDIA: Prove continuity, preserve the earnings power | Customer deployment, margins and collections hold through the leadership transition | 205 to 309 | 5 |
| AMD: Scale is valuable when earnings outrun dilution | Repeat production creates operating leverage and profit grows faster than shares | 303 to 465 | 5 |

This directory preserves the original review manuscripts. Later editions of all three articles are public under the same slugs. Rebuilding the review bundle leaves those editions intact.

## Editorial approach

Each article develops one conditional argument: assumptions, causal mechanism, expected outcome, supporting evidence and specific risks. Each has exactly one mapped scenario point. The tone states the consequence decisively while keeping uncertainty in the assumptions explicit. There are no em dashes.

Reported facts link to primary company releases or filings. Management guidance is distinguished from the author's valuation assumptions. Operating activation thresholds are early evidence, not proof of the full annual earnings estimate or the market multiple. NVIDIA's qualifying quarters must end after the leadership transition. AMD includes an explicit bridge from operating margin to its assumed net margin.

## Visuals

Each article contains a causal diagram, a sourced financial chart, a valuation table, a sensitivity chart and a risk table. These are native article media blocks, editable in Studio and included in draft previews. `media.json` retains the validated figure specifications and raw data. Reported, calculated and scenario figures are identified in their metadata and captions.

The historical figures use Intel's foundry operating losses, NVIDIA's revenue and operating cash flow, and AMD's revenue and GAAP operating income. The AMD comparison is indexed to 100 while retaining the original USD-million values in the accessible data table. Sensitivity figures change one valuation variable at a time and are not additional scenario points.

## Mapping and valuation

`edition.json` holds the exact mapped passages, primary Nasdaq asset metadata, evidence conditions, invalidations, source URLs and valuation inputs. The existing article slugs and event keys are preserved. No operating condition is marked verified by this rewrite.

Value equals annual revenue multiplied by normalised net margin, divided by diluted shares, then multiplied by the assumed earnings multiple. Calculations use unrounded values. Stock-based compensation is retained. AMD's ordinary customer-related revenue reductions are also retained. The values are conditional model outputs; no current quote, return percentage or probability is asserted.

The editorial deadline is fixed at 15 November 2027. The application starts `horizonDays` on publication. If publication occurs after the research date, adjust the remaining horizon or revise the manuscript and deadline together. Refresh the evidence first, particularly after NVIDIA's scheduled 17 November release.

## Verification and recovery

A full production SQLite backup was made before the atomic update. The update checked ownership, original content and expected revisions before changing anything. Original manuscripts, original draft rows and the save receipt are retained locally in `/tmp/reentry-editorial-refresh`.

Run the content checks and regenerate the private reading bundle from the repository root:

```sh
node scripts/prepare-journal-edition.mjs
```

The script checks field limits, source references, figure schemas, valuation-table consistency, arithmetic, asset associations, exact passage anchors and the absence of em dashes. It also checks German translation coverage, preserves the figures' numeric data and source URLs, and renders both languages with the same article reader used by Studio. German previews use the `.de.html` suffix. The generated `drafts.json` includes resolved translations for saving through the authoring API. The script does not change the database or publish.

The saved production drafts were separately rendered with the deployed reader and checked on desktop and mobile. All 15 figures rendered, with no page overflow. Tables retain horizontal scrolling on narrow screens.
