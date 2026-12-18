import test from "node:test";
import assert from "node:assert/strict";
import {
  disclosureRow,
  filingDate,
} from "../src/features/politics/disclosures.js";
import { returnView } from "../src/features/politics/returns.js";
import { estimateReturns } from "../server/politics/returns-model.js";
import { capitolLoading } from "../src/features/politics/loading.js";
import { matchesPerson } from "../src/features/politics/people.js";
import {
  personButton,
  railHeader,
} from "../src/features/politics/people-rail.js";
import { loadingSurface } from "../src/shared/motion.js";
import {
  matchingPeople,
  summarizeDisclosures,
} from "../server/politics/routes.js";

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

const filer = {
  id: "p1",
  name: "Alex Rivers",
  chamber: "senate",
  state: "ME",
  party: "I",
};

test("Capitol places People outside the replaceable disclosure results, ahead of the filters", () => {
  const controls = '<div class="capitol-controls"></div>';
  for (const filters of [{}, { ticker: "ABC" }, { chamber: "house" }]) {
    const page = capitolLoading(filters, controls);
    assert.match(
      page,
      /data-capitol-people.*politician-rail.*<\/section>\s*<div class="capitol-controls"><\/div>\s*<div data-capitol-results.*disclosure-ledger/s,
    );
    assert.equal(page.split(controls).length, 2);
  }
  const profile = capitolLoading({ member: filer.id }, controls);
  assert.match(profile, /data-capitol-people[^>]*hidden/);
  assert.doesNotMatch(profile, /politician-rail/);
  assert.match(profile, /politician-focus.*disclosure-ledger/s);
});

test("People profiles show filtered disclosure counts, legible identities and a neutral zero", () => {
  const { members } = summarizeDisclosures(
    ["buy", "sell", "exchange"].map((side, i) => ({
      member: filer.name,
      memberId: filer.id,
      chamber: filer.chamber,
      party: filer.party,
      state: filer.state,
      side,
      filed: "2026-03-01",
      traded: "2026-02-15",
      ticker: "ABC",
      id: String(i),
    })),
  );
  const [active, other] = matchingPeople(
    [filer, { ...filer, id: "p2", name: "Rae Jones", count: 6 }],
    members,
    {},
  );
  const markup = personButton(active);
  assert.match(markup, /Senate · ME · I/);
  assert.match(markup, /3 disclosures/);
  assert.match(markup, /1 buy · 1 sale · 1 other/);
  assert.match(personButton({ ...filer, count: 1, buys: 1 }), />1 disclosure</);
  assert.match(personButton(other), />0 disclosures</);
  assert.doesNotMatch(personButton(other), /data-tooltip|undefined/);
  assert.match(railHeader(1234), /People <span>1,234<\/span>/);
  assert.match(personButton({ ...filer, count: 1234 }), />1,234 disclosures</);
  assert.match(railHeader(2), /People <span>2<\/span>/);
  assert.match(railHeader(2), /Previous people.*Next people/s);
});

test("Names and portrait paths remain inert and keep an initials fallback", () => {
  const html = personButton({
    ...filer,
    name: "Lee <Smith>",
    id: 'p" onclick="x',
    portrait: '/people/" onload="x',
  });
  assert.match(html, /Lee &lt;Smith&gt;/);
  assert.doesNotMatch(html, /<Smith>| onclick="x| onload="x/);
  assert.match(html, /draggable="false"/);
  assert.match(personButton(filer), /aria-hidden="true"><span>AR<\/span>/);
});

test("People search combines name, state, party, chamber and office in any order", () => {
  assert.equal(matchesPerson(filer, "  ME   RiVers senate "), true);
  assert.equal(matchesPerson(filer, "Independent Alex"), true);
  assert.equal(matchesPerson(filer, "Alex House"), false);
  assert.equal(
    matchesPerson(
      { name: "Casey Jones", office: "Director of Policy" },
      "policy jones",
    ),
    true,
  );
  assert.equal(matchesPerson(filer, " "), true);
});

test("Disclosure dates use the filing day in every time zone", () => {
  assert.equal(filingDate("2026-03-01"), "1 Mar 2026");
  assert.equal(filingDate(null), "—");
});

test("The market loading state leaves the page heading to the workspace", () => {
  const html = loadingSurface("macro");
  assert.match(html, /Loading market indicators/);
  assert.doesNotMatch(html, /<h1/);
});
