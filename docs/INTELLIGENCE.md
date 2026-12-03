See [provider model discovery](MODELS.md), [admin operations](ADMIN.md), [macro sources](MACRO.md), [strategy comparisons](STRATEGIES.md), and [source monitoring](SOURCE_MONITORING.md).

# Intelligence: operation and boundaries

## Operator configuration

The existing Docker volume remains authoritative for all accounts and data. The new tables are additive. The portfolio core keeps `PRAGMA user_version=1`; `module_migrations` independently versions intelligence. `module_compatibility.minimum_schema` declares the oldest compatible application schema: additive future steps may keep this floor, but breaking steps must raise it and require a maintenance/rollback plan. Unknown future versions without an explicit compatible floor fail closed. A portfolio-only rollback image can ignore the added tables without rejecting the database.

Set these values in the server’s private `.env` (mode 0600), then recreate the app with the existing Compose project and volume:

```dotenv
# Generate once with: openssl rand -base64 32
AI_MASTER_KEY=<32 random bytes, base64 encoded>
ENABLE_BACKGROUND_JOBS=true
AUTHOR_USERNAMES=<exact existing Reentry username>
AUTHOR_PUBLIC_NAME=RNT
SEC_USER_AGENT=Reentry research operator-contact@example.com
```

No account gains author access automatically. Keep `.env` out of Git. Back up the master key **separately and securely** from SQLite; encrypted user API keys cannot be recovered without it. Do not replace this key during routine deployment. A missing master key disables credential storage; a malformed key prevents startup. A wrong but well-formed key cannot decrypt existing credentials and requires restoring the correct key or reconnecting users’ provider credentials. TLS terminates at the existing Caddy; the application port remains bound to loopback. No email server is needed.

On the configured VPS, the installed Compose file and deployment runner live outside the Git checkout. Update their reviewed copies when their contracts change; a normal Git push updates only the app image. A 60-second shutdown grace allows source retrieval to finish and interrupted provider calls to be recorded. Run one application/worker instance against this SQLite database. Multi-host workers require a dedicated queue and fenced leases; they are not supported by this release.

## Ownership

| Data | Access and payment |
| --- | --- |
| Portfolio, buy-ins, trade records | Existing private account APIs; never included automatically in research prompts |
| Provider keys, preferences, budgets, ledger | Only their authenticated owner; every job uses that owner’s key |
| Sources, notes, briefs, private scenarios | Only their owner; notes are included in that asset’s subsequent research |
| Author draft and AI mappings | Author-only endpoints; private until explicit review and publish |
| Published article edition and its scenario evidence | Explicit public DTO and server-rendered `/journal` pages; no account IDs, private prompts, keys or ledger |
| Reader’s copy of a public scenario | Independent private set with published-edition provenance; revisions create a new private set |

Publication snapshots the article, source references, author name and mapped branches in one transaction. Editing a draft leaves published editions unchanged. Publishing requires the latest draft revision and an explicit reviewed flag. Stale saves fail with 409. Every public branch must point to an exact passage in the article. AI output can never publish or verify an event. Unpublishing hides all editions from public routes while preserving the internal record and any independently created private copies.

Studio draft cards expose a delete control on hover or keyboard focus, and keep it visible on touch devices. Deletion permanently removes a never-published draft, including its stored mappings and source links. The author-only endpoint checks ownership and the current saved revision in a transaction; stale revisions fail with 409. Published and previously published articles retain their edition history and cannot be deleted through this control. Deleting another card preserves unsaved work in the active editor.

The author allowlist grants publishing rights, not access to other users’ accounts. There is no global administrator UI for reading users’ private research or API keys.

## Studio writing and article presentation

An author can start a draft in English or German. Publication requires a title and article text in both languages, with translated source labels and an exact passage in each language for every mapped scenario. The two versions share source URLs, asset identities and scenario values. Readers can switch languages within a published edition.

In Studio, open the language you wrote in and choose **Translate article**. The preview shows the destination language, model and maximum cost under your Account → AI settings. Confirming starts the translation of the saved draft. The worker saves the completed translation directly into the other language and keeps the article private until you review and publish it. You can leave Studio while it runs. If someone edits the saved draft first, Studio keeps that edit and makes the translation result available for review.

New drafts and existing articles share an asset autocomplete. Search by name, symbol or ISIN, then choose a listing with its exchange visible. Arrow keys, Enter and Escape work alongside pointer selection. Unconfirmed primary searches cannot be saved, previewed or sent for AI work; late search responses are discarded. Existing draft symbols remain usable if search is unavailable.

Choose **Companies & assets** for a draft with one primary asset and up to seven related assets. Select **Economies, policy & events** to write about an economy or event without selecting a listing. Selection stores exact provider symbols and descriptive metadata. Draft links and published-edition links live in separate additive tables. Editing a draft never changes public asset associations until a new edition is explicitly published. Journal filters and portfolio article context match both primary and related assets from the published snapshot. Related assets do not inherit the primary asset's price targets. The private research export includes both association tables, and deleting a never-published draft cascades to its asset links.

**Geographic coverage** updates as you enter a title, write in either language, or change the selected listings. Suggestions draw on the article's subject, headings, prose and recognized issuers. Open **Edit coverage** to choose regions or countries yourself. Choosing a country also includes its region. Your selection applies to both languages and can be empty. Preview shows the current draft’s coverage, and publishing saves it with that edition for the reader, archive filters and search.

Studio offers a rich text editor and an editable Markdown source view. Both use the same safe Markdown renderer as published articles: headings, emphasis, lists, block quotes, links, dividers, code and tables. Raw HTML is escaped, unsafe links are rejected, and image syntax displays its description without loading remote images. The toolbar includes table editing, find and replace, word count, reading time and undo/redo. Save remains explicit, with optimistic revision checks; saving preserves the active editor and its undo history. Mapped passages can match visible text across Markdown emphasis.

**Preview** renders the current unsaved draft through the published-article template in a private desktop or mobile viewport. It does not save, publish, create an edition or expose a public URL. Incomplete mappings and source rows are omitted with a visible warning. Preview pages are marked noindex and use the author-only, no-store API.

The writing partner uses the author's configured text model, credentials, consent and spending limits. Articles, paragraphs, theories, theses, assumptions, scenarios, rewrites, grammar checks and structure reviews are editable prompt presets. Switching presets preserves edits within the current editor session; Reset restores only the selected prompt. Custom prompts are also supported. Return as independently chooses drafted text or corrections and advice. The default direction requests one central idea, separate competing theses, explicit assumptions and no em dashes. Voice and target length can be adjusted for each task.

Picking an asset automatically attaches stored knowledge for that exact listing and the selected related listings. Context includes the author's notes, collected sources, completed research, private scenario maps and observations, saved chart annotations, related articles and the stored recent public disclosure feed. Private data stays scoped to the author. Prior AI interpretations, author assumptions, published analysis and source evidence retain distinct labels, dates and provenance. Historical disclosure archive shards are not expanded. Context is read-only and bounded to 36,000 excerpt characters, prioritizing the primary asset while covering available categories. The panel shows included and available record counts, omissions and shortened excerpts. It never includes provider credentials, another user's private research or holding quantities and cost bases.

Review full request shows the complete model instructions, asset context and response schema without creating a paid task. The editable prompt supplies the task instruction; additional visible instructions define output format and evidence handling. A context hash prevents dispatch if stored evidence changed after preview. Jobs save the exact prompt and context snapshot, which can be inspected from the result. Late preview responses are discarded when the draft, prompt or asset selection changes.

Writing jobs also preserve the exact unsaved text, selected passage, title, source references, current scenario mappings and saved revision. Unlike source collection, writing does not browse or fetch linked pages: links alone are references, while stored excerpts are supplied evidence with their recorded dates. Authors must check generated claims. Writing snapshots accept up to 40,000 characters without the research mapper's 18,000-character truncation; generated content is bounded to 30,000 characters and the existing provider output ceiling.

Suggestions remain separate until the author explicitly appends, inserts or replaces text. Grammar and structure checks return anchored proposed corrections and advice, not an implicit rewrite. Changed text blocks stale applications; ambiguous quotes require manual review. Writing can never publish or create scenario mappings. Tasks, cancellation, history, usage accounting, queue recovery and provider failures use the existing durable job pipeline. Draft revision, provider settings and budget are rechecked before dispatch. Reported usage is retained even when a response fails validation.

Published articles and previews share heading navigation, formatted tables, passage links and a once-per-passage word reveal on scroll. Text is visible before JavaScript runs. The reading toolbar's reduced-motion preference persists locally, and the operating system's reduced-motion setting always takes precedence. Selection and keyboard focus cancel active text animations.

## Data connectors

Portfolio holdings are resolved across every depot and deduplicated by symbol, excluding demo holdings. They appear in the owner's Research list without creating a manual research preference or enabling scheduled AI. `server/intelligence/portfolio-sources.js` independently collects their public evidence when `ENABLE_BACKGROUND_JOBS=true`, including for accounts without a provider key and while paid AI is paused. Existing portfolios are scanned on worker startup; portfolio saves queue new holdings. Symbols and asset names go to the existing public connectors; quantities and buy-in prices do not.

Collection state is persisted in the additive `source_refresh_states` table. Successful collections refresh after six hours; partial collections retry after thirty minutes; failures back off from five minutes to six hours. The worker processes two assets per tick with fair scheduling across owners. At most four unique upstream collections run together, with a bounded waiting queue and in-flight deduplication. Existing stored evidence survives connector failures. Removing a holding stops its automatic refresh while retaining its evidence and any independently saved research preference. Startup with background jobs disabled creates the additive table without changing existing durable rows, preserving deployment canary checks.

Private source APIs include collection status and provider coverage. The Sources panel refreshes active collections without rebuilding the chart or closing an article the user is reading. No source refresh creates an AI job, reserves a budget, or invokes Gemini/Claude. Paid research remains an explicit action or an existing opted-in schedule.

The separate source-monitor scheduler can review changed evidence when an owner enables **Watch sources** for that asset. It reads stored evidence, compares against a frozen prior review, and creates private, cited branch suggestions through the same budgeted AI queue. Free connector collection alone never enables this paid watch. Published article trees are excluded, and model suggestions do not create verified observations.

| Connector | Data | Coverage/limits |
| --- | --- | --- |
| Yahoo Finance | Exact listing search, quotes, FX, history, related-ticker headlines | Unofficial endpoints; may change, throttle or be delayed. Headline metadata is explicitly distinguished from full article text. Existing adapter is replaceable. |
| SEC EDGAR | Exact US ticker-to-CIK mapping, recent filing metadata and selected US-GAAP XBRL facts | Real operator contact required. Requests share a bounded queue with at least 160 ms between starts. Foreign/non-SEC instruments may have no match. Facts retain units, form, start/end and filing dates; they are not presented as comparable TTM figures. |
| GDELT | Company-name-matched news discovery | Availability and entity coverage vary. Name matching can miss aliases; evidence requires review. An outage is shown as partial coverage. |
| Manual source text | Private notes/excerpts with optional HTTPS source reference | No arbitrary URL fetch or hidden crawl. Up to 200 notes/account, 15,000 characters each; only the latest three notes for an asset enter a research run. |
| RNT articles | Author text mapped into explicit conditional branches | Mapping uses a frozen draft revision; the UI rejects applying a stale mapping over an edited draft. |

Outbound connector hosts are fixed in code. Redirects are rejected, responses and request durations bounded, in-flight work deduplicated, and cache size limited. Partial failures do not invent facts or erase a portfolio. The model is never allowed to choose fetch destinations, call tools, run code, trade, or obtain credentials. Provider adapters receive only the assembled research prompt. Private portfolio quantities and cost basis are outside this boundary.

Job snapshots preserve the exact selected evidence, provenance, collection times, model, prompt version and source IDs. Inputs are bounded: up to 18 sources, excerpts for long text, and the first 18,000 characters of long articles. Fundamentals and filings take priority over extra headlines. Truncation is carried into the brief’s limitations. Source-ID validation proves provenance, not factual correctness; the UI labels AI claims and interpretations accordingly. Sentiment describes the supplied sample, not overall market sentiment or a calibrated trading score. News, filings, event feeds and fundamentals are not guaranteed to cover every asset or event.

## AI provider contract

Reentry discovers text models using the direct Gemini, Claude and OpenAI APIs and the connected account's key. Provider keys are encrypted with AES-256-GCM, random nonces, and authenticated data bound to the owning user and provider. Read endpoints expose the available model catalog and only the credential fingerprint and update time. Keys and prompts are omitted from logs. Key rotation refreshes the account's catalog and retains its historical usage ledger.

Requests use fixed HTTPS destinations, no redirects, an 8,192-token output ceiling, a bounded prompt and a 90-second provider deadline. No billable search tools, batch mode, paid cache creation or provider-selected arbitrary model names are requested. Structured JSON is checked again locally for sizes, types, ranges, dates, exact article passages and valid source references. Unknown model routing or unrecognized token/tool accounting retains a reservation for manual reconciliation instead of assigning a misleading zero cost.

Current API contracts/prices were checked on 2026-11-14:

- [Gemini pricing](https://aistudio.google.com/docs/pricing), [generateContent reference](https://aistudio.google.com/api-reference/generate-content).
- [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing), [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs), [Messages API](https://platform.claude.com/docs/en/api/messages/create), API version `2026-10-21`.
- [SEC APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), [GDELT DOC API](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/).

Discovered model rates come from [Models.dev](https://models.dev/). Reentry retains reviewed rates for legacy selections and applies published context tiers when settling usage. A successful discovery restricts calls to models available to that key. Newly discovered models without current rate data are unavailable for dispatch. BYOC credentials may need paid-tier access or provider-specific model permissions.

## Cost ledger and job lifecycle

All amounts use integer USD microdollars. Each paid request receives a transactional reservation based on a conservative UTF-8 input bound, schema overhead and the output ceiling. Reservations count against both the per-run and UTC-calendar-month account limits. Outstanding/unconfirmed holds carry across month boundaries. Default limits are $5/month and $0.25/run. Users may change their own caps; outside-provider usage cannot be limited by Reentry.

```mermaid
flowchart LR
 A[Owner opt-in + own key] --> B[Persist idempotent job]
 B --> C[Collect bounded evidence]
 C --> D[Atomically reserve budget]
 D --> E[Mark dispatched before network call]
 E --> F[Record reported usage]
 F --> G[Validate structured result]
 G --> H[Private brief or author mapping]
 E --> I[Ambiguous response]
 I --> J[Retain hold / owner reconciliation]
```

Input, cached input, cache writes, output/reasoning tokens, reported usage, provider request ID, actual response model, price snapshot and estimated amount are retained. Valid usage is charged to the ledger even if output is refused, truncated or fails validation. A confirmed pre-generation rejection releases the reservation. A timeout, lost connection, invalid usage response or interrupted post-dispatch worker keeps an unconfirmed hold. **No automatic retry occurs after dispatch.** An expired pre-dispatch lease fails safely without a model call. Job cancellation only cancels queued work; deleting a key or disabling AI cancels queued calls, not already dispatched work.

Ledger amounts are **list-price estimates**, not provider invoices. Free credits, account discounts, taxes, prepaid balances and calls made outside Reentry are not observable using ordinary BYOC keys. Reconciliation requires the owner to check the provider receipt, enter the confirmed amount and record an audit note. Underestimated reservations disable further AI for that account; the actual reported usage still appears. The settings ledger shows 500 recent entries; full research export includes every stored ledger row. Use provider-side spending controls as the external billing boundary.

One bounded worker claims persisted jobs. Each account has at most two queued/running jobs, forty new jobs per 24 hours, fifty research assets and five hundred scenario sets. Scheduling is opt-in per asset (6–168 hours). A full queue postpones a scheduled attempt instead of skipping the whole interval. Paid runs stop when the account budget or configured provider fails; the latest job records the reason. Disabling the worker leaves jobs durable. Deployment canaries explicitly disable it and have no network access.

## Scenario evidence

Scenario sets preserve the thesis date, condition, target range, currency, horizon, invalidation and provenance. Private revisions are independent; published branches are edited only by publishing another article edition. Quotes are sampled about every fifteen minutes, converted from quote subunits once, and compared only in the matching listing currency. Old qualifying price hits are fetched independently of the recent-display window so they cannot disappear when new samples arrive.

A branch requires a human-verified condition before its price range counts as observed. AI can suggest source-linked condition matches for review; a headline never automatically becomes a verified event. Verification requires a source URL, event time and explicit confirmation. Occurrence and knowledge time are separate. Retractions preserve an audit trail and historical knowledge evaluation. A later invalidation cannot erase an already observed outcome, and events after the thesis deadline do not rewrite it. Quotes are samples, not a complete intraday tape: gaps, stale quotes, splits and missed touches require interpretation. The current UI shows present state plus evidence and immutable editions; a full interactive historical replay and corporate-action adjustment system remain separate future work.

## Validation and backup

Run `npm run check`, `npm test`, `npm run build`, and `python3 -m unittest discover -s tests -p 'test_*.py'`. Fake-provider integration tests exercise ownership, ciphertext binding, reservation races, ambiguous failures, lease recovery, idempotency, scheduled runs, provider errors, publication, escaping and scenario chronology. Local browser QA uses a disposable database and simulated model calls. Paid live-model verification requires a user-entered key; never substitute a shared operator key or fabricate a successful provider response.

Automatic deployment backs up SQLite, preflights the candidate on an isolated copy, and compares **all existing durable table fields** (including keys, costs and articles). New empty tables/columns are allowed; destructive mutation needs separate migration review. Failure restores the prior image without restoring an old database over current writes. Preserve the master key, take encrypted off-server backups, and periodically test restoration to an isolated environment. SQLite backups alone do not preserve the separate master key. Public article snapshots and private research exports omit provider secrets.
