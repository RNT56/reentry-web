# Heatmaps in Reentry

Open **Markets → Heatmaps**, or use **Cmd/Ctrl + K** and search for Heatmaps. The signed-in route starts at `#/markets?view=heatmap`. Each map is read-only. Opening, filtering or replaying one never places a trade, edits a portfolio, starts an AI job or publishes content.

## From overview to detail

1. Start with **Sectors**. Select a sector ETF and choose **Explore stocks** to see a sample in that sector. **View sector ETF** takes you back. The observation window and replay offset follow you.
2. On **Stocks**, change between 1, 5 and 21 daily bars. Dots mark exact listings held in the portfolio. Choose **Held** to narrow the current sample. Use **Portfolio** to include holdings outside the sample.
3. Select a group heading to isolate it. Choose the heading again to return. Filter by listing, name or group. Keep **Grouped** for the original layout, or rank the entire selection by highest, lowest, A–Z or Z–A. Ranked tiles use equal space. Tables start with the highest reading first. Select a header again to reverse the order. Numeric sorting uses unrounded values, with unavailable readings last in either direction.
4. Hover or focus to preview a reading. Click or press Enter to pin it. Use arrows to move between nearby tiles, Home or End to jump, and Escape to release a pin. On phones, tap a tile to open its details. Use the map picker on smaller screens to switch views.
5. Use the time slider to inspect earlier observations. Play advances one bar every 850 ms and stops at the latest bar. Pinning pauses playback. The strip, readings, colours and activity sizes follow the selected observation. The slider adapts to the available history for the selected measure and visible listings. A listing may have fewer bars available than its neighbours.
6. Follow the links in the inspector to the original indicator, holding, plan, filing, article category or Globe location. Asset links open the specific listing. Back restores the map route.

The market route keeps the map, measure, group, size mode, held filter, palette, sort order, layout, pinned item and replay offset in the URL fragment. Text filtering is temporary. Private links may contain watchlist, holding or plan identifiers and depot names. A saved link shows the current reader's data and the offset is relative to the newest available bar.

## What a tile measures

| Map | Colour | Size and interpretation |
| --- | --- | --- |
| Stocks | Native price change | 40 selected US listings across 11 sectors. Four activity tiers use estimated dollar turnover at the displayed bar. |
| Sectors | Sector ETF price change | Equal tiles for 11 US sector proxies. Stock samples are independent of ETF constituents and weights. |
| Assets | Native price change | Seven physical commodity benchmarks, the DBA agriculture fund, equity and bond ETFs, currency pairs and crypto. |
| Watchlists | Native price change | All Research assets or the selected list. Known listings use sample sectors, with a fallback to asset type or Other. |
| Portfolio | Unrealized percentage gain or cost share | EUR cost including purchase fees. Positions in separate depots stay separate. Cost shares include unpriced holdings. |
| Buybacks | Target gap or cash share | Cash from open sales. Gap is (ceiling − quote) ÷ quote. A positive gap means the quote is below the plan ceiling. The existing target calculation respects the recorded gain, fee and whole-share setting. |
| Macro | Latest value as a percentage of the observed low-to-high range | Up to 12 or 52 observations per indicator. A high reading describes relative position, without judging economic impact. |
| Globe | Operational status or attached headline count | Equal tiles for hubs grouped by kind. Inspect the source of each status, which may be a curated baseline. |
| Capitol | Purchase count minus sale count, transaction count or filer count | Up to ten leading tickers by disclosures. Counts describe filings, without estimating position sizes. The entry link retains the Capitol filters. |
| Journal | Published editions per topic | Archive-wide coverage. Topics can overlap. Open a topic to read its editions. |

Diverging colours represent negative and positive changes. Blue and amber are available as an alternative. Sequential scales show quantities, and Globe status uses explicit labels. The colour scale saturates at the legend endpoints while labels retain the measured magnitude. A dash and hatching indicate missing observations. A star flags stale series or current prices older than seven days. The table keeps numbers accessible when a label is too long to fit. Crowded or narrow views switch to readable tiles. Power users can expand the map to fullscreen. Reduced motion disables entrance and rearrangement effects.

## Commodity observations

| References | USD unit | Source |
| --- | --- | --- |
| Gold, silver, platinum, palladium (`XAUUSD`, `XAGUSD`, `XPTUSD`, `XPDUSD`) | Troy ounce | [GoldBroker](https://goldbroker.com/charts/gold-price/usd) daily spot closes and a fresh midpoint during open sessions |
| Copper (`CU-CASH`) | Metric tonne | [Westmetall](https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Cu_cash) LME cash settlement |
| Brent and WTI (`BRENT-SPOT`, `WTI-SPOT`) | Barrel | US EIA daily [Europe Brent](https://www.eia.gov/dnav/pet/hist/RBRTED.htm) and [Cushing WTI](https://www.eia.gov/dnav/pet/hist/RWTCD.htm) spot prices |

Check the observation date before comparing markets. Oil releases can lag by several days. Missing publication days are skipped. The charts offer 1M, 3M, 1Y and weekly 5Y histories. Research can convert the same observations to EUR. Historical requests never append the current midpoint. Globe lists these prices separately from futures. Legacy Assets bookmarks for GLD, GC=F, SLV and USO lead to the corresponding spot tile. Actual positions and watchlists keep their original instruments.

## Charts and compact views

Portfolio and Buybacks previews show up to the first 24 relevant records. The Markets range preview and Capitol net-buy preview use the same scales as their maps. Research links to the active list. Globe offers the hub map in **More**. The signed-in Journal links to topic coverage. Public reading and public Globe remain independent of private data.

Under a price, Research or selected strategy chart, expand **Return heatmap** to inspect up to 30 changes between successive visible bars. Hover, tap or focus a cell to see the interval and move the chart marker. Arrow keys move through the grid. Home and End select the first and last change. The chart's interval and displayed currency apply. Chart strips are hidden in chart fullscreen. Strategy scorecards separately tint each path's total return.

## Data flow

- The authenticated `GET /api/heatmaps?symbols=...` route accepts up to eight distinct symbols. At most four workers per batch reuse the market service's cached native three-month history. Only the last 42 daily bars, currency and source are returned. The client requests batches sequentially and cancels pending requests when leaving the route.
- Replay uses the last available daily bars per listing. Markets close on different schedules. The newest bar may still change. Daily price differences exclude distributions. The sample is neither a benchmark return nor a synchronized historical portfolio.
- EUR holdings and buyback maps use the existing quotes endpoint. Cost basis, targets and share counts stay in the workspace. Demo, errored, undated and incompatible quotes are excluded from price calculations. Buybacks also exclude pre-sale quotes.
- Other maps use the existing Research, macro, Globe, Capitol and Journal readers. No new persisted preferences, database changes or third-party credentials are required.
- The catalogue and adapters are in `src/features/heatmaps/`. Unit and integration checks live in `tests/heatmaps.test.js`. For visual checks exercise desktop and mobile layouts, a long label, an empty list, a missing series, keyboard inspection, route changes during loading, replay, table sorting, fullscreen and both colour palettes.
