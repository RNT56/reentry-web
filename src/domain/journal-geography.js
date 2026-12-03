export const journalRegions = Object.freeze({
  "north-america": "North America",
  "central-south-america": "Central & South America",
  europe: "Europe",
  asia: "Asia",
  africa: "Africa",
  oceania: "Oceania",
  global: "Global",
});

const germanRegions = Object.freeze({
  "north-america": "Nordamerika",
  "central-south-america": "Mittel- & Südamerika",
  europe: "Europa",
  asia: "Asien",
  africa: "Afrika",
  oceania: "Ozeanien",
  global: "Global",
});

export const journalRegionsFor = (language = "en") =>
  language === "de" ? germanRegions : journalRegions;

// ISO 3166-1 codes, grouped using UN M49. The Americas are split into Northern
// America and Latin America/Caribbean, so Mexico belongs to Central/South America.
// Antarctica has a country filter, with no implied region from this taxonomy.
// https://unstats.un.org/unsd/methodology/m49/overview
const countryGroups = {
  "north-america": "BM CA GL PM US",
  "central-south-america":
    "AG AI AR AW BB BL BO BQ BR BS BV BZ CL CO CR CU CW DM DO EC FK GD GF GP GS GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PR PY SR SV SX TC TT UY VC VE VG VI",
  europe:
    "AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA",
  asia: "AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE",
  africa:
    "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW IO KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TF TG TN TZ UG YT ZA ZM ZW",
  oceania:
    "AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS",
  "": "AQ",
};

// These aliases supplement the platform's English/German country display names.
// Short ISO codes remain valid filter values but never become inference keywords.
const countryAliases = {
  US: [
    "United States of America",
    "US",
    "USA",
    "U.S.",
    "U.S.A.",
    "American",
    "amerikanisch",
    "US-amerikanisch",
    "Vereinigte Staaten von Amerika",
  ],
  GB: [
    "UK",
    "U.K.",
    "Britain",
    "Great Britain",
    "British",
    "Großbritannien",
    "Grossbritannien",
    "britisch",
  ],
  GE: ["Republic of Georgia", "country of Georgia", "Georgian", "georgisch"],
  JO: ["Hashemite Kingdom of Jordan", "Jordanian", "jordanisch"],
  TD: ["Republic of Chad", "Chadian", "tschadisch"],
  CA: ["Canadian", "kanadisch"],
  MX: ["Mexican", "mexikanisch"],
  BR: ["Brazilian", "brasilianisch"],
  AR: ["Argentinian", "Argentine", "argentinisch"],
  CL: ["Chilean", "chilenisch"],
  CN: [
    "People's Republic of China",
    "PRC",
    "Chinese",
    "chinesisch",
    "Volksrepublik China",
  ],
  TW: ["Taiwanese", "taiwanisch"],
  HK: ["Hong Kong", "Hongkong"],
  MO: ["Macau", "Macao"],
  JP: ["Japanese", "japanisch"],
  KR: ["Republic of Korea", "South Korean", "südkoreanisch", "Suedkorea"],
  KP: [
    "Democratic People's Republic of Korea",
    "North Korean",
    "nordkoreanisch",
  ],
  IN: ["Indian", "indisch"],
  DE: ["German", "deutsch"],
  FR: ["French", "französisch"],
  ES: ["Spanish", "spanisch"],
  IT: ["Italian", "italienisch"],
  NL: ["Dutch", "niederländisch", "Holland"],
  CH: ["Swiss", "schweizerisch"],
  AT: ["Austrian", "österreichisch"],
  PL: ["Polish", "polnisch"],
  RU: ["Russian Federation", "Russian", "russisch", "Russische Föderation"],
  UA: ["Ukrainian", "ukrainisch"],
  TR: ["Turkey", "Türkiye", "Turkiye", "Turkish", "türkisch"],
  CZ: [
    "Czech Republic",
    "Czech",
    "Tschechien",
    "Tschechische Republik",
    "tschechisch",
  ],
  AE: ["UAE", "United Arab Emirates", "VAE", "Vereinigte Arabische Emirate"],
  SA: ["Saudi", "Saudi Arabian", "saudisch"],
  IL: ["Israeli", "israelisch"],
  IR: ["Iranian", "iranisch"],
  EG: ["Egyptian", "ägyptisch"],
  ZA: ["South African", "südafrikanisch"],
  NG: ["Nigerian", "nigerianisch"],
  AU: ["Australian", "australisch"],
  NZ: ["New Zealander", "neuseeländisch"],
  CI: ["Ivory Coast", "Cote d'Ivoire", "Côte d'Ivoire", "Elfenbeinküste"],
  CD: ["Democratic Republic of the Congo", "DR Congo", "DR Kongo"],
  CG: ["Republic of the Congo", "Congo Republic", "Republik Kongo"],
  SZ: ["Swaziland", "Swasiland"],
  MM: ["Burma", "Birma"],
  TL: ["East Timor", "Osttimor"],
  CV: ["Cape Verde", "Kap Verde"],
  VA: ["Vatican", "Holy See", "Vatikan", "Heiliger Stuhl"],
};

const names = {
  en: new Intl.DisplayNames(["en"], { type: "region" }),
  de: new Intl.DisplayNames(["de"], { type: "region" }),
};

export const journalCountries = Object.freeze(
  Object.fromEntries(
    Object.entries(countryGroups).flatMap(([region, codes]) =>
      codes.split(" ").map((code) => [
        code,
        Object.freeze({
          region,
          en: names.en.of(code),
          de: names.de.of(code),
          aliases: Object.freeze(countryAliases[code] || []),
        }),
      ]),
    ),
  ),
);

export const journalCountryName = (code, language = "en") =>
  journalCountries[code]?.[language === "de" ? "de" : "en"] || code;

export function validateJournalGeography(
  value,
  { includeCountryRegions = true } = {},
) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Choose Journal regions and countries from the list.");
  const { regions = [], countries = [] } = value;
  if (
    !Array.isArray(regions) ||
    regions.length > Object.keys(journalRegions).length ||
    regions.some(
      (region) =>
        typeof region !== "string" || !Object.hasOwn(journalRegions, region),
    ) ||
    !Array.isArray(countries) ||
    countries.length > Object.keys(journalCountries).length ||
    countries.some(
      (country) =>
        typeof country !== "string" ||
        !Object.hasOwn(journalCountries, country),
    )
  )
    throw new Error("Choose Journal regions and countries from the list.");
  const selectedRegions = new Set(regions);
  if (includeCountryRegions)
    for (const country of countries) {
      const region = journalCountries[country].region;
      if (region) selectedRegions.add(region);
    }
  return {
    regions: Object.keys(journalRegions).filter((region) =>
      selectedRegions.has(region),
    ),
    countries: [...new Set(countries)].sort(),
  };
}

const regionAliases = {
  "north-america": [
    "North America",
    "North American",
    "Nordamerika",
    "nordamerikanisch",
  ],
  "central-south-america": [
    "Central America",
    "Middle America",
    "Middle American",
    "South America",
    "Latin America",
    "Latin American",
    "Caribbean",
    "LATAM",
    "Mittelamerika",
    "Südamerika",
    "Lateinamerika",
    "Karibik",
    "lateinamerikanisch",
    "südamerikanisch",
  ],
  europe: [
    "Europe",
    "European",
    "Europa",
    "europäisch",
    "European Union",
    "Europäische Union",
    "Eurozone",
    "Euro area",
    "Euroraum",
  ],
  asia: [
    "Asia",
    "Asian",
    "Asien",
    "asiatisch",
    "Middle East",
    "Naher Osten",
    "Nahost",
    "East Asia",
    "Southeast Asia",
    "Südostasien",
    "Ostasien",
  ],
  africa: ["Africa", "African", "Afrika", "afrikanisch"],
  oceania: ["Oceania", "Oceanian", "Ozeanien", "ozeanisch"],
  global: [
    "Global economy",
    "Global economic",
    "Global markets",
    "Global trade",
    "Global supply chains",
    "Global energy",
    "Global conflict",
    "Global events",
    "Global inflation",
    "Global monetary",
    "Worldwide inflation",
    "World economy",
    "World trade",
    "Weltwirtschaft",
    "Weltmarkt",
    "Welthandel",
    "globale Wirtschaft",
    "globale Märkte",
    "globaler Handel",
    "globale Lieferketten",
    "globale Energie",
    "globale Konflikte",
    "globale Ereignisse",
    "globale Inflation",
  ],
};

// Headquarters of issuers in the existing archive, verified against their own
// contact/IR pages in December 2026. A trading venue or ISIN does not establish
// editorial geography. Ambiguous symbols require the issuer's name as well.
const issuerCountries = {
  NVDA: "US", // https://www.nvidia.com/en-us/contact/
  INTC: "US", // https://www.intc.com/filings-reports/all-sec-filings
  AMD: "US", // https://www.amd.com/en/corporate/locations.html
  ARM: "GB", // https://www.arm.com/company/contact-us
  MSFT: "US", // https://www.microsoft.com/en-us/investor/contact-information
  PLTR: "US", // https://www.palantir.com/contact
  MSTR: "US", // https://www.strategy.com/legal/privacy-policy
  TSLA: "US", // https://ir.tesla.com/contact-us
  ORCL: "US", // https://www.oracle.com/corporate/contact/field-offices/
  WDAY: "US", // https://www.workday.com/en-us/company/about-workday/contact-us.html
  MRVL: "US", // https://investor.marvell.com/company-information
  AAOI: "US", // https://ao-inc.com/contact-us/
  LITE: "US", // https://www.lumentum.com/en/about-us/office-locations
  QBTS: "US", // https://www.dwavequantum.com/company/about-d-wave/
};

const normalize = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
function contains(subject, keyword) {
  const normalized = normalize(keyword);
  if (subject.includes(" " + normalized + " ")) return true;
  // German subject headings use inflected adjectives and possessive country names.
  const endings = /(?:isch|deutsch)$/.test(normalized)
    ? ["e", "en", "er", "es", "em"]
    : ["s"];
  return endings.some((ending) =>
    subject.includes(" " + normalized + ending + " "),
  );
}
const ambiguousCountryWords = new Set([
  "georgia",
  "turkey",
  "jordan",
  "chad",
  "jersey",
]);

// Match longer country names first so “Equatorial Guinea” and “British Indian
// Ocean Territory” do not also attribute the article to Guinea, Britain or India.
const countryKeywords = Object.entries(journalCountries)
  .flatMap(([code, country]) =>
    [...new Set([country.en, country.de, ...country.aliases])]
      .filter(
        (keyword) =>
          normalize(keyword).length > 3 &&
          !["American", "amerikanisch"].includes(keyword) &&
          !ambiguousCountryWords.has(normalize(keyword)),
      )
      .map((keyword) => [code, normalize(keyword)]),
  )
  .sort((a, b) => b[1].length - a[1].length)
  .map(([code, keyword]) => [
    code,
    new RegExp(
      " " +
        keyword +
        (/(?:isch|deutsch)$/.test(keyword) ? "(?:e|en|er|es|em)?" : "s?") +
        (keyword === "indian" ? "(?! ocean )" : "") +
        "(?= )",
      "g",
    ),
  ]);

export function inferJournalGeography({
  symbol,
  title,
  sections = [],
  assets = [],
} = {}) {
  const headings = sections.map((section) => section.text || "");
  const subjectText = [title, ...headings].filter(Boolean).join(" ");
  const subject = " " + normalize(subjectText) + " ";
  const countries = new Set();
  const regions = new Set();
  for (const asset of [{ symbol }, ...assets]) {
    const country = issuerCountries[asset.symbol];
    if (country) countries.add(country);
    const issuer = [asset.name, title].join(" ");
    if (asset.symbol === "ANT" && /\b(anthropic|claude)\b/i.test(issuer))
      countries.add("US"); // https://ipo.anthropic.com/documents/us/prospectus.pdf
    if (
      asset.symbol === "SPCX" &&
      /\b(spacex|space exploration)\b/i.test(issuer)
    )
      countries.add("US"); // https://ir.spacex.com/faqs-and-contact/
  }
  let countrySubject = subject;
  for (const [code, pattern] of countryKeywords) {
    const remainder = countrySubject.replace(pattern, " ");
    if (remainder !== countrySubject) countries.add(code);
    countrySubject = remainder;
  }
  if (
    /(?:^|[^A-Za-z])(?:US|USA|U\.S\.(?:A\.)?)(?=$|[^A-Za-z])/.test(subjectText)
  )
    countries.add("US");
  if (/(?:^|[^A-Za-z])(?:UK|U\.K\.)(?=$|[^A-Za-z])/.test(subjectText))
    countries.add("GB");
  if (/\b(?:UAE|VAE)\b/.test(subjectText)) countries.add("AE");
  if (/(?:^|[^A-Za-z])(?:EU|E\.U\.)(?=$|[^A-Za-z])/.test(subjectText))
    regions.add("europe");
  for (const [region, keywords] of Object.entries(regionAliases))
    if (keywords.some((keyword) => contains(subject, keyword)))
      regions.add(region);
  return validateJournalGeography({
    regions: [...regions],
    countries: [...countries],
  });
}

export function geographyTerms(geography, language = "en") {
  const value = validateJournalGeography(geography);
  const labels = journalRegionsFor(language);
  return [
    ...value.regions.flatMap((region) => [
      labels[region],
      journalRegions[region],
      germanRegions[region],
      ...(region === "central-south-america"
        ? ["Latin America", "Lateinamerika", "LATAM"]
        : []),
      ...(region === "global" ? ["worldwide", "weltweit"] : []),
    ]),
    ...value.countries.flatMap((code) => {
      const country = journalCountries[code];
      return [country.en, country.de, ...country.aliases];
    }),
  ].join(" ");
}
