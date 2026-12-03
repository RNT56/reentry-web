// Verified issuer headquarters and exact provider listings, checked December 2026.
// A US depositary receipt keeps the issuer's geography. These additions apply to
// new editorial inference, while published editions retain their stored coverage.
const issuers = [
  // https://global.toyota/en/company/profile/overview/
  // https://global.toyota/en/faq/
  {
    symbols: ["TM", "7203.T"],
    country: "JP",
    name: /\btoyota\b/i,
    confirm: ["TM"],
  },
  // https://www.tsmc.com/english/aboutTSMC/business_contacts
  // https://investor.tsmc.com/english/faq
  {
    symbols: ["TSM", "2330.TW"],
    country: "TW",
    name: /\b(tsmc|taiwan semiconductor)\b/i,
  },
  // https://www.asml.com/en/contact-us
  // https://www.investor.asml.com/share-information
  { symbols: ["ASML", "ASML.AS"], country: "NL", name: /\basml\b/i },
  // https://www.sap.com/about/company/corporate-factsheet.html
  // https://www.sap.com/investors/en/resources/faq.html
  {
    symbols: ["SAP", "SAP.DE"],
    country: "DE",
    name: /\bsap\b/i,
    confirm: ["SAP"],
  },
  // https://www.sec.gov/Archives/edgar/data/1119639/000129281426002168/pbrform20f_2025.htm
  // https://www.investidorpetrobras.com.br/en/investor-services/individual-investor/common-questions/
  {
    symbols: ["PBR", "PBR-A", "PETR3.SA", "PETR4.SA"],
    country: "BR",
    name: /\b(petrobras|petr[oó]leo brasileiro)\b/i,
    confirm: ["PBR"],
  },
  // https://www.naspers.com/~/media/Files/N/Naspers-Corp-V2/AR2024/FY2024-AR2024.pdf
  // https://www.naspers.com/investors/shareholder-centre.aspx
  { symbols: ["NPN.JO", "NPSNY"], country: "ZA", name: /\bnaspers\b/i },
  // https://www.bhp.com/what-we-do/global-locations/offices
  // https://www.bhp.com/-/media/documents/investors/annual-reports/2024/240827_bhpannualreport2024
  {
    symbols: ["BHP", "BHP.AX", "BHP.L", "BHG.JO"],
    country: "AU",
    name: /\b(bhp|broken hill proprietary)\b/i,
  },
];

export function journalIssuerCountry({ symbol, name, title, assetType } = {}) {
  if (typeof symbol !== "string") return undefined;
  if (assetType && !["EQUITY", "OTHER"].includes(assetType)) return undefined;
  const listing = symbol.toUpperCase();
  const issuer = issuers.find((entry) => entry.symbols.includes(listing));
  if (!issuer) return undefined;
  const identity =
    typeof name === "string" && name.toUpperCase() !== listing ? name : "";
  if (identity && !issuer.name.test(identity)) return undefined;
  if (
    issuer.confirm?.includes(listing) &&
    !issuer.name.test(identity || title || "")
  )
    return undefined;
  return issuer.country;
}
