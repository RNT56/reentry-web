import test from "node:test";
import assert from "node:assert/strict";
import { disclosureRow } from "../src/features/politics/disclosures.js";
import { returnView } from "../src/features/politics/returns.js";
import { estimateReturns } from "../server/politics/returns-model.js";

const filing = {
  id: "record/with special characters",
  memberId: "member-1",
  member: "Example Filer",
  chamber: "house",
  party: "D",
  state: "CA",
  ticker: "ABC",
  asset: "ABC Corporation <Class A>",
  side: "buy",
  type: "Purchase",
  owner: "Spouse",
  traded: "2026-01-02",
  filed: "2026-02-01",
  lag: 30,
  low: 1001,
  high: 15000,
  amount: "$1,001 – $15,000",
  url: "https://example.com/official-filing",
};

test("the disclosure ledger keeps the original band, instrument and filing date in its collapsed row", () => {
  const html = disclosureRow(filing);
  const collapsed = html.slice(
    0,
    html.indexOf('<div class="disclosure-detail"'),
  );
  assert.match(collapsed, /\$1,001 – \$15,000/);
  assert.match(collapsed, /ABC Corporation &lt;Class A&gt;/);
  assert.match(collapsed, /datetime="2026-02-01"/);
  assert.match(collapsed, /Example Filer/);
  assert.match(collapsed, />Buy<\/span>/);
  assert.match(collapsed, /aria-expanded="false"/);
  assert.ok(html.includes('id="filing-' + encodeURIComponent(filing.id) + '"'));
  assert.ok(
    html.includes(
      'aria-controls="filing-' + encodeURIComponent(filing.id) + '"',
    ),
  );
});

test("expanded filing provenance retains owner, transaction date, disclosure lag and official document", () => {
  const html = disclosureRow(filing, true);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /Transaction date/);
  assert.match(html, /30 days after transaction/);
  assert.match(html, /Spouse/);
  assert.match(html, /href="https:\/\/example.com\/official-filing"/);
  assert.match(
    html,
    /target="_blank" rel="noopener noreferrer">Official document/,
  );
  const unknown = disclosureRow({
    ...filing,
    ticker: null,
    amount: null,
    low: null,
    high: null,
    lag: null,
  });
  assert.match(unknown, /Not specified/);
  assert.match(unknown, /Lag unavailable/);
  assert.doesNotMatch(unknown, /NaN|undefinedd|nulld/);
});

test("return methodology exposes exclusions and benchmark assumptions in readable content", () => {
  const result = estimateReturns(
    [
      {
        ...filing,
        asset: "ABC Corporation",
        assetType: "ST",
        low: 1000,
        high: 5000,
      },
      { ...filing, id: "unsupported", assetType: "Stock Option" },
    ],
    new Map([
      [
        "ABC",
        {
          currency: "USD",
          name: "ABC Corporation",
          points: [
            { date: "2026-01-02", close: 10 },
            { date: "2026-11-13", close: 20 },
          ],
        },
      ],
    ]),
    {
      salary: {
        annual: 174000,
        year: 2026,
        role: "Representative",
        source: "https://example.com/salary",
      },
    },
    Date.parse("2026-11-15T12:00:00Z"),
  );
  const html = returnView(result, "high");
  assert.match(html, /<h3>Estimate<\/h3>/);
  assert.match(html, /<h3>Benchmark<\/h3>/);
  assert.match(html, /<h3>Gaps<\/h3>/);
  assert.match(html, /1 of 2 disclosures are priced; 1 are excluded/);
  assert.match(html, /Upper amount bands/);
  assert.match(html, /Missing daily valuations remain gaps/);
  assert.match(html, /Realized gain · estimate/);
  assert.match(html, /Unrealized gain · estimate/);
});
