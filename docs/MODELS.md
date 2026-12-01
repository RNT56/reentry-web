# Provider model discovery

Open **Account → AI & spending** and connect a Gemini, Claude, or OpenAI API key. Reentry queries that provider with the account's own key and lists compatible text models newest first. The same settings apply to the owner account. **Refresh models** checks for changes, and opening settings refreshes catalogs checked more than an hour ago.

The picker uses provider capabilities and public model metadata to filter for text output and structured JSON. A model becomes selectable when Reentry has published token rates for it. If access to the saved model changes, choose another model in settings. Existing model choices and the historical usage ledger survive a restart.

Reentry reserves the bounded input and output cost before dispatch, including applicable cache writes. Rates are list-price estimates. A model with a higher output rate may require a higher explicitly selected per-run cap. Separate Studio image settings apply to image generation.

Provider references for [Gemini models](https://aistudio.google.com/api-reference/models), [Claude models](https://platform.claude.com/docs/en/api/models/list), and [OpenAI models](https://developers.openai.com/api/reference/resources/models/methods/list). Public capability and rate metadata comes from [Models.dev](https://models.dev/).
