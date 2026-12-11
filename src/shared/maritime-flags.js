import { esc } from "./format.js";

// Complete ITU Maritime Identification Digits (MID -> ISO 3166-1 alpha-2)
// Covers all active global maritime flag registries and coastal states.
const MID_TO_ISO = {
  201: "AL", 202: "AD", 203: "AT", 204: "PT", 205: "BE", 206: "BY", 207: "BG",
  209: "CY", 210: "CY", 211: "DE", 212: "CY", 213: "GE", 214: "MD", 215: "MT",
  216: "AM", 218: "DE", 219: "DK", 220: "DK", 224: "ES", 225: "ES", 226: "FR",
  227: "FR", 228: "FR", 229: "MT", 230: "FI", 231: "FO", 232: "GB", 233: "GB",
  234: "GB", 235: "GB", 236: "GI", 237: "GR", 238: "HR", 239: "GR", 240: "GR",
  241: "GR", 242: "MA", 243: "HU", 244: "NL", 245: "NL", 246: "NL", 247: "IT",
  248: "MT", 249: "MT", 250: "IE", 251: "IS", 252: "LI", 253: "LU", 254: "MC",
  255: "PT", 256: "MT", 257: "NO", 258: "NO", 259: "NO", 261: "PL", 262: "ME",
  263: "PT", 264: "RO", 265: "SE", 266: "SE", 267: "SK", 268: "SM", 269: "CH",
  270: "CZ", 271: "TR", 272: "UA", 273: "RU", 274: "MK", 275: "LV", 276: "EE",
  277: "LT", 278: "SI", 279: "RS",
  301: "AI", 303: "US", 304: "AG", 305: "AG", 306: "CW", 307: "AW", 308: "BS",
  309: "BS", 310: "BM", 311: "BS", 312: "BZ", 314: "BB", 316: "CA", 319: "KY",
  321: "CR", 323: "CU", 325: "DM", 327: "DO", 329: "FR", 330: "GD", 331: "GL",
  332: "GT", 334: "HN", 336: "HT", 338: "US", 339: "JM", 341: "KN", 343: "LC",
  345: "MX", 347: "FR", 348: "MS", 350: "NI", 351: "PA", 352: "PA", 353: "PA",
  354: "PA", 355: "PA", 356: "PA", 357: "PA", 358: "PR", 359: "SV", 361: "FR",
  362: "TT", 364: "TC", 366: "US", 367: "US", 368: "US", 369: "US", 370: "PA",
  371: "PA", 372: "PA", 373: "PA", 374: "PA", 375: "VC", 376: "VC", 377: "VC",
  378: "VG", 379: "VI",
  401: "AF", 403: "SA", 405: "BD", 408: "BH", 410: "BT", 412: "CN", 413: "CN",
  414: "CN", 416: "TW", 417: "LK", 419: "IN", 422: "IR", 423: "AZ", 425: "IQ",
  428: "IL", 431: "JP", 432: "JP", 434: "TM", 436: "KZ", 437: "UZ", 438: "JO",
  440: "KR", 441: "KR", 443: "PS", 445: "KP", 447: "KW", 450: "LB", 451: "KG",
  453: "MO", 455: "MV", 457: "MN", 459: "NP", 461: "OM", 463: "PK", 466: "QA",
  468: "SY", 470: "AE", 471: "AE", 472: "TJ", 473: "YE", 475: "YE", 477: "HK",
  478: "BA",
  501: "FR", 503: "AU", 506: "MM", 508: "BN", 510: "FM", 511: "PW", 512: "NZ",
  514: "KH", 515: "KH", 516: "AU", 518: "CK", 520: "FJ", 523: "AU", 525: "ID",
  529: "KI", 531: "LA", 533: "MY", 536: "US", 538: "MH", 540: "FR", 542: "NU",
  544: "NR", 546: "FR", 548: "PH", 550: "TL", 553: "PG", 555: "PN", 557: "SB",
  559: "US", 561: "WS", 563: "SG", 564: "SG", 565: "SG", 566: "SG", 567: "TH",
  570: "TO", 572: "TV", 574: "VN", 576: "VU", 577: "VU", 578: "FR",
  601: "ZA", 603: "AO", 605: "DZ", 607: "FR", 608: "GB", 609: "BI", 610: "BJ",
  611: "BW", 612: "CF", 613: "CM", 615: "CG", 616: "KM", 617: "CV", 618: "FR",
  619: "CI", 620: "KM", 621: "DJ", 622: "EG", 624: "ET", 625: "ER", 626: "GA",
  627: "GH", 629: "GM", 630: "GW", 631: "GQ", 632: "GN", 633: "BF", 634: "KE",
  635: "FR", 636: "LR", 637: "LR", 638: "SS", 642: "LY", 644: "LS", 645: "MU",
  647: "MG", 649: "ML", 650: "MZ", 654: "MR", 655: "MW", 656: "NE", 657: "NG",
  659: "NA", 660: "FR", 661: "RW", 662: "SD", 663: "SN", 664: "SC", 665: "SH",
  666: "SO", 667: "SL", 668: "ST", 669: "SZ", 670: "TD", 671: "TG", 672: "TN",
  674: "TZ", 675: "UG", 676: "CD", 677: "TZ", 678: "ZM", 679: "ZW",
  701: "AR", 710: "BR", 720: "BO", 725: "CL", 730: "CO", 735: "EC", 740: "FK",
  745: "FR", 750: "GY", 755: "PY", 760: "PE", 765: "SR", 770: "UY", 775: "VE",
};

const ISO_TO_NAME = {
  AE: "UAE", AG: "Antigua & Barbuda", AL: "Albania", AO: "Angola", AR: "Argentina",
  AT: "Austria", AU: "Australia", AW: "Aruba", AZ: "Azerbaijan", BB: "Barbados",
  BD: "Bangladesh", BE: "Belgium", BG: "Bulgaria", BH: "Bahrain", BM: "Bermuda",
  BN: "Brunei", BR: "Brazil", BS: "Bahamas", BZ: "Belize", CA: "Canada",
  CH: "Switzerland", CI: "Cote d'Ivoire", CK: "Cook Islands", CL: "Chile",
  CM: "Cameroon", CN: "China", CO: "Colombia", CR: "Costa Rica", CU: "Cuba",
  CV: "Cape Verde", CW: "Curacao", CY: "Cyprus", CZ: "Czechia", DE: "Germany",
  DJ: "Djibouti", DK: "Denmark", DM: "Dominica", DO: "Dominican Republic",
  DZ: "Algeria", EC: "Ecuador", EE: "Estonia", EG: "Egypt", ES: "Spain",
  ET: "Ethiopia", FI: "Finland", FJ: "Fiji", FO: "Faroe Islands", FR: "France",
  GA: "Gabon", GB: "United Kingdom", GE: "Georgia", GH: "Ghana", GI: "Gibraltar",
  GL: "Greenland", GR: "Greece", GT: "Guatemala", GW: "Guinea-Bissau",
  HK: "Hong Kong", HN: "Honduras", HR: "Croatia", HU: "Hungary", ID: "Indonesia",
  IE: "Ireland", IL: "Israel", IM: "Isle of Man", IN: "India", IQ: "Iraq",
  IR: "Iran", IS: "Iceland", IT: "Italy", JM: "Jamaica", JO: "Jordan",
  JP: "Japan", KE: "Kenya", KH: "Cambodia", KM: "Comoros", KN: "St Kitts & Nevis",
  KP: "North Korea", KR: "South Korea", KW: "Kuwait", KY: "Cayman Islands",
  KZ: "Kazakhstan", LB: "Lebanon", LK: "Sri Lanka", LR: "Liberia", LT: "Lithuania",
  LU: "Luxembourg", LV: "Latvia", LY: "Libya", MA: "Morocco", MC: "Monaco",
  MD: "Moldova", ME: "Montenegro", MH: "Marshall Islands", MM: "Myanmar",
  MN: "Mongolia", MO: "Macao", MT: "Malta", MU: "Mauritius", MV: "Maldives",
  MX: "Mexico", MY: "Malaysia", MZ: "Mozambique", NG: "Nigeria", NL: "Netherlands",
  NO: "Norway", NZ: "New Zealand", OM: "Oman", PA: "Panama", PE: "Peru",
  PG: "Papua New Guinea", PH: "Philippines", PK: "Pakistan", PL: "Poland",
  PT: "Portugal", PW: "Palau", QA: "Qatar", RO: "Romania", RS: "Serbia",
  RU: "Russia", SA: "Saudi Arabia", SC: "Seychelles", SD: "Sudan", SE: "Sweden",
  SG: "Singapore", SI: "Slovenia", SK: "Slovakia", SL: "Sierra Leone",
  SN: "Senegal", SY: "Syria", TG: "Togo", TH: "Thailand", TN: "Tunisia",
  TO: "Tonga", TR: "Turkey", TT: "Trinidad & Tobago", TV: "Tuvalu", TW: "Taiwan",
  TZ: "Tanzania", UA: "Ukraine", US: "United States", UY: "Uruguay",
  VC: "St Vincent & Grenadines", VE: "Venezuela", VG: "British Virgin Islands",
  VN: "Vietnam", VU: "Vanuatu", YE: "Yemen", ZA: "South Africa",
};

const ALIAS_TO_ISO = {
  UK: "GB",
  USA: "US",
  PAN: "PA",
  LBR: "LR",
  MHL: "MH",
  SGP: "SG",
  HKG: "HK",
  MLT: "MT",
  BHS: "BS",
  GRC: "GR",
  CHN: "CN",
  JPN: "JP",
  CYP: "CY",
  NOR: "NO",
  GBR: "GB",
  DEU: "DE",
  NLD: "NL",
  DNK: "DK",
  ITA: "IT",
  FRA: "FR",
  KOR: "KR",
  RUS: "RU",
  IND: "IN",
  IDN: "ID",
  TUR: "TR",
  SAU: "SA",
  ARE: "AE",
  QAT: "QA",
  PANAMA: "PA",
  LIBERIA: "LR",
  "MARSHALL ISLANDS": "MH",
  SINGAPORE: "SG",
  "HONG KONG": "HK",
  MALTA: "MT",
  BAHAMAS: "BS",
  GREECE: "GR",
  CHINA: "CN",
  JAPAN: "JP",
  CYPRUS: "CY",
  NORWAY: "NO",
  "UNITED KINGDOM": "GB",
  "UNITED STATES": "US",
  GERMANY: "DE",
  NETHERLANDS: "NL",
  DENMARK: "DK",
  ITALY: "IT",
  FRANCE: "FR",
  "SOUTH KOREA": "KR",
  RUSSIA: "RU",
  INDIA: "IN",
  INDONESIA: "ID",
  TURKEY: "TR",
  FINLAND: "FI",
  SWEDEN: "SE",
  SPAIN: "ES",
  PORTUGAL: "PT",
  MADEIRA: "PT",
};

// ── Compact Vector SVG Flag Primitives (viewBox 0 0 21 15) ───────────────────

const h2 = (c1, c2) =>
  `<rect width="21" height="7.5" fill="${c1}"/><rect y="7.5" width="21" height="7.5" fill="${c2}"/>`;
const v2 = (c1, c2) =>
  `<rect width="10.5" height="15" fill="${c1}"/><rect x="10.5" width="10.5" height="15" fill="${c2}"/>`;
const h3 = (c1, c2, c3, mid = "") =>
  `<rect width="21" height="5" fill="${c1}"/><rect y="5" width="21" height="5" fill="${c2}"/><rect y="10" width="21" height="5" fill="${c3}"/>${mid}`;
const v3 = (c1, c2, c3, mid = "") =>
  `<rect width="7" height="15" fill="${c1}"/><rect x="7" width="7" height="15" fill="${c2}"/><rect x="14" width="7" height="15" fill="${c3}"/>${mid}`;
const nordic = (bg, outer, inner = "") =>
  `<rect width="21" height="15" fill="${bg}"/>` +
  `<rect x="6" width="3.4" height="15" fill="${outer}"/><rect y="5.8" width="21" height="3.4" fill="${outer}"/>` +
  (inner
    ? `<rect x="6.9" width="1.6" height="15" fill="${inner}"/><rect y="6.7" width="21" height="1.6" fill="${inner}"/>`
    : "");

const unionJack = (scale = 1) => {
  const inner =
    `<rect width="21" height="15" fill="#012169"/>` +
    `<path d="M0,0 L21,15 M21,0 L0,15" stroke="#fff" stroke-width="3"/>` +
    `<path d="M0,0 L21,15 M21,0 L0,15" stroke="#c8102e" stroke-width="1.3"/>` +
    `<path d="M10.5,0 V15 M0,7.5 H21" stroke="#fff" stroke-width="5"/>` +
    `<path d="M10.5,0 V15 M0,7.5 H21" stroke="#c8102e" stroke-width="2.8"/>`;
  return scale === 1 ? inner : `<g transform="scale(${scale})">${inner}</g>`;
};

const ensign = (bg, badge = "") =>
  `<rect width="21" height="15" fill="${bg}"/>${unionJack(0.5)}${badge}`;

const star5 = (cx, cy, r, fill = "#fff") => {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = (-Math.PI / 2) + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.42;
    pts.push(`${(cx + Math.cos(a) * rad).toFixed(2)},${(cy + Math.sin(a) * rad).toFixed(2)}`);
  }
  return `<polygon points="${pts.join(" ")}" fill="${fill}"/>`;
};

const FLAG_SVG_BODIES = {
  // Top Global Maritime Registries & Flags of Convenience
  PA:
    `<rect width="21" height="15" fill="#fff"/>` +
    `<rect x="10.5" width="10.5" height="7.5" fill="#d21034"/>` +
    `<rect y="7.5" width="10.5" height="7.5" fill="#005293"/>` +
    star5(5.25, 3.85, 2.05, "#005293") +
    star5(15.75, 11.35, 2.05, "#d21034"),
  LR:
    `<rect width="21" height="15" fill="#bf0a30"/>` +
    `<path d="M0,2.05H21M0,4.77H21M0,7.5H21M0,10.23H21M0,12.95H21" stroke="#fff" stroke-width="1.36"/>` +
    `<rect width="8.4" height="6.82" fill="#002868"/>` +
    star5(4.2, 3.45, 2.1, "#fff"),
  MH:
    `<rect width="21" height="15" fill="#003893"/>` +
    `<polygon points="0,15 21,1.6 21,6.2 0,15" fill="#dd7500"/>` +
    `<polygon points="0,15 21,6.2 21,9.5 0,15" fill="#fff"/>` +
    `<circle cx="5.2" cy="4.9" r="1.45" fill="#fff"/>` +
    `<path d="M5.2,1.6 V8.2 M1.9,4.9 H8.5 M2.8,2.5 L7.6,7.3 M7.6,2.5 L2.8,7.3" stroke="#fff" stroke-width="0.68"/>`,
  HK:
    `<rect width="21" height="15" fill="#de2910"/>` +
    `<g fill="#fff" transform="translate(10.5 7.5)">` +
    `<ellipse cy="-2.7" rx="1.15" ry="2.2"/><ellipse cy="-2.7" rx="1.15" ry="2.2" transform="rotate(72)"/>` +
    `<ellipse cy="-2.7" rx="1.15" ry="2.2" transform="rotate(144)"/><ellipse cy="-2.7" rx="1.15" ry="2.2" transform="rotate(216)"/>` +
    `<ellipse cy="-2.7" rx="1.15" ry="2.2" transform="rotate(288)"/></g>` +
    `<circle cx="10.5" cy="7.5" r="0.9" fill="#de2910"/>`,
  SG:
    h2("#ef3340", "#fff") +
    `<circle cx="5.1" cy="3.75" r="2.45" fill="#fff"/><circle cx="6.0" cy="3.75" r="2.1" fill="#ef3340"/>` +
    star5(7.1, 2.4, 0.62) + star5(8.4, 3.3, 0.62) + star5(7.9, 4.75, 0.62) + star5(6.3, 4.75, 0.62) + star5(5.8, 3.3, 0.62),
  MT:
    v2("#fff", "#cf142b") +
    `<path d="M2.6,1.6 H4.2 V2.7 H5.3 V4.3 H4.2 V5.4 H2.6 V4.3 H1.5 V2.7 H2.6 Z" fill="#c7cbd1" stroke="#cf142b" stroke-width="0.35"/>`,
  BS:
    h3("#00abc9", "#fae042", "#00abc9") +
    `<polygon points="0,0 9.6,7.5 0,15" fill="#111"/>`,
  GR:
    `<rect width="21" height="15" fill="#0d5eaf"/>` +
    `<path d="M0,2.5H21M0,5.83H21M0,9.17H21M0,12.5H21" stroke="#fff" stroke-width="1.67"/>` +
    `<rect width="8.33" height="8.33" fill="#0d5eaf"/>` +
    `<rect x="3.33" width="1.67" height="8.33" fill="#fff"/><rect y="3.33" width="8.33" height="1.67" fill="#fff"/>`,
  CN:
    `<rect width="21" height="15" fill="#de2910"/>` +
    star5(4.0, 4.1, 2.2, "#ffde00") +
    star5(7.6, 1.9, 0.68, "#ffde00") + star5(8.9, 3.2, 0.68, "#ffde00") +
    star5(8.9, 5.1, 0.68, "#ffde00") + star5(7.6, 6.4, 0.68, "#ffde00"),
  JP:
    `<rect width="21" height="15" fill="#fff"/><circle cx="10.5" cy="7.5" r="4.3" fill="#bc002d"/>`,
  CY:
    `<rect width="21" height="15" fill="#fff"/>` +
    `<path d="M6.4,8.2 L8.3,6.3 L11.4,6.1 L14.8,4.6 L13.1,7.5 L11.8,8.7 L9.2,9.2 Z" fill="#d47600"/>` +
    `<path d="M7.3,10.7 Q10.5,12.7 13.7,10.7" fill="none" stroke="#4e6a32" stroke-width="1.15" stroke-linecap="round"/>`,
  NO: nordic("#ba0c2f", "#fff", "#00205b"),
  GB: unionJack(1),
  IM:
    `<rect width="21" height="15" fill="#cf142b"/>` +
    `<g stroke="#f5c542" stroke-width="1.5" stroke-linecap="round" fill="none">` +
    `<path d="M10.5,7.5 L10.5,3.8 L13.0,3.8"/><path d="M10.5,7.5 L13.7,9.4 L12.4,11.6"/><path d="M10.5,7.5 L7.3,9.4 L6.0,7.2"/></g>`,
  KY: ensign("#012169", `<circle cx="15.8" cy="8.2" r="2.2" fill="#d4af37"/><rect x="14.5" y="6.8" width="2.6" height="2.4" rx="0.6" fill="#006b3f"/>`),
  BM: ensign("#cf142b", `<rect x="14.3" y="5.8" width="3.2" height="3.8" rx="0.7" fill="#fff" stroke="#006b3f" stroke-width="0.6"/>`),
  VG: ensign("#012169", `<rect x="14.6" y="6.2" width="2.8" height="3.4" rx="0.6" fill="#006b3f" stroke="#f5c542" stroke-width="0.5"/>`),
  GI:
    `<rect width="21" height="10" fill="#fff"/><rect y="10" width="21" height="5" fill="#da000c"/>` +
    `<path d="M7.6,10 V5.5 H8.8 V7 H9.9 V4.8 H11.1 V7 H12.2 V5.5 H13.4 V10 Z" fill="#da000c"/>` +
    `<rect x="10.1" y="10" width="0.8" height="2.8" fill="#f5c542"/>`,
  AG:
    `<rect width="21" height="15" fill="#ce1126"/>` +
    `<polygon points="0,0 21,0 10.5,15" fill="#111"/>` +
    `<polygon points="4.1,5.9 16.9,5.9 10.5,15" fill="#0072c6"/>` +
    `<polygon points="6.8,9.7 14.2,9.7 10.5,15" fill="#fff"/>` +
    `<circle cx="10.5" cy="5.9" r="2.2" fill="#fcd116"/>`,
  PT:
    `<rect width="8.4" height="15" fill="#006600"/><rect x="8.4" width="12.6" height="15" fill="#ff0000"/>` +
    `<circle cx="8.4" cy="7.5" r="2.8" fill="#ffda2d"/><rect x="7.1" y="6.0" width="2.6" height="3.0" rx="0.8" fill="#da291c" stroke="#fff" stroke-width="0.45"/>`,
  DK: nordic("#c8102e", "#fff"),
  IT: v3("#009246", "#fff", "#ce2b37"),
  DE: h3("#111", "#dd0000", "#ffce00"),
  NL: h3("#ae1c28", "#fff", "#21468b"),
  FR: v3("#002395", "#fff", "#ed2939"),
  US:
    `<rect width="21" height="15" fill="#b22234"/>` +
    `<path d="M0,1.73H21M0,4.04H21M0,6.35H21M0,8.65H21M0,10.96H21M0,13.27H21" stroke="#fff" stroke-width="1.15"/>` +
    `<rect width="9.2" height="8.08" fill="#3c3b6e"/>` +
    `<g fill="#fff"><circle cx="1.8" cy="1.7" r="0.45"/><circle cx="4.6" cy="1.7" r="0.45"/><circle cx="7.4" cy="1.7" r="0.45"/>` +
    `<circle cx="3.2" cy="3.2" r="0.45"/><circle cx="6.0" cy="3.2" r="0.45"/>` +
    `<circle cx="1.8" cy="4.7" r="0.45"/><circle cx="4.6" cy="4.7" r="0.45"/><circle cx="7.4" cy="4.7" r="0.45"/>` +
    `<circle cx="3.2" cy="6.2" r="0.45"/><circle cx="6.0" cy="6.2" r="0.45"/></g>`,
  KR:
    `<rect width="21" height="15" fill="#fff"/>` +
    `<circle cx="10.5" cy="7.5" r="3.6" fill="#cd2e3a"/>` +
    `<path d="M6.9,7.5 A3.6,3.6 0 0,0 14.1,7.5 A1.8,1.8 0 0,1 10.5,7.5 A1.8,1.8 0 0,0 6.9,7.5 Z" fill="#0047a0"/>` +
    `<g stroke="#111" stroke-width="0.95"><path d="M3.2,4.4 L5.4,2.2"/><path d="M15.6,2.2 L17.8,4.4"/><path d="M3.2,10.6 L5.4,12.8"/><path d="M15.6,12.8 L17.8,10.6"/></g>`,
  ID: h2("#ce1126", "#fff"),
  IN:
    h3("#ff9933", "#fff", "#138808") +
    `<circle cx="10.5" cy="7.5" r="1.9" fill="none" stroke="#000080" stroke-width="0.55"/><circle cx="10.5" cy="7.5" r="0.45" fill="#000080"/>`,
  RU: h3("#fff", "#0039a6", "#d52b1e"),
  TR:
    `<rect width="21" height="15" fill="#e30a17"/>` +
    `<circle cx="8.4" cy="7.5" r="3.6" fill="#fff"/><circle cx="9.45" cy="7.5" r="2.9" fill="#e30a17"/>` +
    star5(13.2, 7.5, 1.55, "#fff"),
  SA:
    `<rect width="21" height="15" fill="#006c35"/>` +
    `<rect x="5" y="5.3" width="11" height="1.5" rx="0.6" fill="#fff"/>` +
    `<rect x="6" y="7.4" width="9" height="1.0" rx="0.4" fill="#fff"/>` +
    `<rect x="5.4" y="10.1" width="10.2" height="0.9" rx="0.4" fill="#fff"/>`,
  AE:
    `<rect width="21" height="5" fill="#00732f"/><rect y="5" width="21" height="5" fill="#fff"/><rect y="10" width="21" height="5" fill="#111"/>` +
    `<rect width="5.5" height="15" fill="#ff0000"/>`,
  QA:
    `<rect width="21" height="15" fill="#8d1b3d"/>` +
    `<polygon points="0,0 6.2,0 8.0,1.25 6.2,2.5 8.0,3.75 6.2,5 8.0,6.25 6.2,7.5 8.0,8.75 6.2,10 8.0,11.25 6.2,12.5 8.0,13.75 6.2,15 0,15" fill="#fff"/>`,
  KW:
    h3("#007a3d", "#fff", "#ce1126") +
    `<polygon points="0,0 5.6,5 5.6,10 0,15" fill="#111"/>`,
  OM:
    h3("#fff", "#db161b", "#008000") +
    `<rect width="6.2" height="15" fill="#db161b"/><circle cx="3.1" cy="3.3" r="1.2" fill="none" stroke="#fff" stroke-width="0.6"/>`,
  BH:
    `<rect width="21" height="15" fill="#ce1126"/>` +
    `<polygon points="0,0 6.0,0 8.5,1.5 6.0,3 8.5,4.5 6.0,6 8.5,7.5 6.0,9 8.5,10.5 6.0,12 8.5,13.5 6.0,15 0,15" fill="#fff"/>`,
  IR:
    h3("#239f40", "#fff", "#da0000", `<circle cx="10.5" cy="7.5" r="1.45" fill="#da0000"/>`),
  EG:
    h3("#ce1126", "#fff", "#111", `<rect x="9.6" y="6.1" width="1.8" height="2.8" rx="0.5" fill="#c09300"/>`),
  IL:
    `<rect width="21" height="15" fill="#fff"/>` +
    `<rect y="1.6" width="21" height="2.0" fill="#0038b8"/><rect y="11.4" width="21" height="2.0" fill="#0038b8"/>` +
    `<polygon points="10.5,4.9 12.7,8.8 8.3,8.8" fill="none" stroke="#0038b8" stroke-width="0.65"/>` +
    `<polygon points="10.5,10.1 12.7,6.2 8.3,6.2" fill="none" stroke="#0038b8" stroke-width="0.65"/>`,
  VN: `<rect width="21" height="15" fill="#da251d"/>${star5(10.5, 7.6, 3.8, "#ffff00")}`,
  MY:
    `<rect width="21" height="15" fill="#cc0001"/>` +
    `<path d="M0,1.6H21M0,3.75H21M0,5.9H21M0,8.05H21M0,10.2H21M0,12.35H21" stroke="#fff" stroke-width="1.05"/>` +
    `<rect width="10.5" height="8.5" fill="#010066"/>` +
    `<circle cx="4.6" cy="4.25" r="2.5" fill="#ffcc00"/><circle cx="5.4" cy="4.25" r="2.1" fill="#010066"/>` +
    star5(7.6, 4.25, 1.35, "#ffcc00"),
  TH:
    `<rect width="21" height="15" fill="#a51931"/>` +
    `<rect y="2.5" width="21" height="10" fill="#f4f5f8"/>` +
    `<rect y="5" width="21" height="5" fill="#2d2a4a"/>`,
  PH:
    h2("#0038a8", "#ce1126") +
    `<polygon points="0,0 9.6,7.5 0,15" fill="#fff"/><circle cx="3.8" cy="7.5" r="1.75" fill="#fcd116"/>`,
  TW:
    `<rect width="21" height="15" fill="#fe0000"/><rect width="10.5" height="7.5" fill="#000095"/>` +
    `<circle cx="5.25" cy="3.75" r="1.95" fill="#fff"/>`,
  AU:
    ensign(
      "#012169",
      star5(5.2, 11.2, 1.55) + star5(15.8, 3.8, 0.85) + star5(13.8, 7.4, 0.85) + star5(17.8, 6.8, 0.85) + star5(15.8, 11.6, 0.95),
    ),
  NZ:
    ensign(
      "#012169",
      star5(15.8, 3.6, 0.95, "#cc142b") + star5(13.9, 7.1, 0.9, "#cc142b") + star5(17.7, 6.4, 0.85, "#cc142b") + star5(15.8, 11.4, 1.05, "#cc142b"),
    ),
  CA:
    `<rect width="21" height="15" fill="#fff"/><rect width="5.2" height="15" fill="#ff0000"/><rect x="15.8" width="5.2" height="15" fill="#ff0000"/>` +
    `<path d="M10.5,3.2 L11.5,5.9 L13.4,5.4 L12.5,7.4 L14.0,8.2 L12.1,9.3 L12.4,10.5 L10.9,10.1 L10.9,12.2 H10.1 V10.1 L8.6,10.5 L8.9,9.3 L7.0,8.2 L8.5,7.4 L7.6,5.4 L9.5,5.9 Z" fill="#ff0000"/>`,
  BR:
    `<rect width="21" height="15" fill="#009c3b"/>` +
    `<polygon points="10.5,1.8 18.8,7.5 10.5,13.2 2.2,7.5" fill="#ffdf00"/>` +
    `<circle cx="10.5" cy="7.5" r="3.1" fill="#002776"/>` +
    `<path d="M7.6,7.0 Q10.5,6.1 13.4,7.9" fill="none" stroke="#fff" stroke-width="0.7"/>`,
  MX: v3("#006847", "#fff", "#ce1126", `<circle cx="10.5" cy="7.5" r="1.45" fill="#8c5a2b"/>`),
  AR: h3("#74acdf", "#fff", "#74acdf", `<circle cx="10.5" cy="7.5" r="1.55" fill="#f6b40e"/>`),
  CL:
    h2("#fff", "#d52b1e") +
    `<rect width="7.5" height="7.5" fill="#0039a6"/>${star5(3.75, 3.8, 1.85, "#fff")}`,
  CO:
    `<rect width="21" height="7.5" fill="#fcd116"/><rect y="7.5" width="21" height="3.75" fill="#003893"/><rect y="11.25" width="21" height="3.75" fill="#ce1126"/>`,
  PE: v3("#d91023", "#fff", "#d91023"),
  VE:
    h3(
      "#ffcc00",
      "#00247d",
      "#cf142b",
      `<path d="M7.4,8.6 Q10.5,6.2 13.6,8.6" fill="none" stroke="#fff" stroke-width="0.85" stroke-dasharray="0.9 0.9"/>`,
    ),
  ES:
    `<rect width="21" height="15" fill="#aa151b"/><rect y="3.75" width="21" height="7.5" fill="#f1bf00"/>` +
    `<rect x="4.8" y="5.6" width="2.5" height="3.6" rx="0.5" fill="#aa151b" stroke="#c68f00" stroke-width="0.45"/>`,
  BE: v3("#111", "#fae042", "#ed2939"),
  SE: nordic("#006aa7", "#fecc00"),
  FI: nordic("#fff", "#003580"),
  IS: nordic("#02529c", "#fff", "#dc1e35"),
  FO: nordic("#fff", "#0065bd", "#ed2939"),
  PL: h2("#fff", "#dc143c"),
  IE: v3("#169b62", "#fff", "#ff883e"),
  CH:
    `<rect width="21" height="15" fill="#d52b1e"/>` +
    `<rect x="9.1" y="3.3" width="2.8" height="8.4" fill="#fff"/><rect x="6.3" y="6.1" width="8.4" height="2.8" fill="#fff"/>`,
  UA: h2("#005bbb", "#ffd500"),
  RO: v3("#002b7f", "#fcd116", "#ce1126"),
  BG: h3("#fff", "#00966e", "#d62612"),
  HR: h3("#ff0000", "#fff", "#171796", `<rect x="8.9" y="5.1" width="3.2" height="3.8" rx="0.6" fill="#ff0000" stroke="#fff" stroke-width="0.45"/>`),
  LV: `<rect width="21" height="15" fill="#9e3039"/><rect y="6" width="21" height="3" fill="#fff"/>`,
  LT: h3("#fdb913", "#006a44", "#c1272d"),
  EE: h3("#0072ce", "#111", "#fff"),
  AZ: h3("#00b5e2", "#ef3340", "#509e2f", `<circle cx="10.2" cy="7.5" r="1.45" fill="#fff"/><circle cx="10.7" cy="7.5" r="1.15" fill="#ef3340"/>`),
  KZ: `<rect width="21" height="15" fill="#00afca"/><circle cx="10.5" cy="7.3" r="2.2" fill="#fec50c"/><path d="M7.2,10.5 Q10.5,11.7 13.8,10.5" fill="none" stroke="#fec50c" stroke-width="1"/>`,
  GE:
    `<rect width="21" height="15" fill="#fff"/><rect x="9.1" width="2.8" height="15" fill="#ff0000"/><rect y="6.1" width="21" height="2.8" fill="#ff0000"/>` +
    `<g fill="#ff0000"><rect x="3.9" y="2.2" width="1.1" height="2.4"/><rect x="3.25" y="2.85" width="2.4" height="1.1"/>` +
    `<rect x="16" y="2.2" width="1.1" height="2.4"/><rect x="15.35" y="2.85" width="2.4" height="1.1"/>` +
    `<rect x="3.9" y="10.4" width="1.1" height="2.4"/><rect x="3.25" y="11.05" width="2.4" height="1.1"/>` +
    `<rect x="16" y="10.4" width="1.1" height="2.4"/><rect x="15.35" y="11.05" width="2.4" height="1.1"/></g>`,
  MA: `<rect width="21" height="15" fill="#c1272d"/>${star5(10.5, 7.6, 2.7, "#006233")}`,
  DZ:
    v2("#006233", "#fff") +
    `<circle cx="10.5" cy="7.5" r="3.2" fill="#d21034"/><circle cx="11.4" cy="7.5" r="2.55" fill="#fff"/>` +
    star5(12.2, 7.5, 1.15, "#d21034"),
  TN:
    `<rect width="21" height="15" fill="#e70013"/><circle cx="10.5" cy="7.5" r="3.6" fill="#fff"/>` +
    `<circle cx="10.3" cy="7.5" r="2.3" fill="#e70013"/><circle cx="11.0" cy="7.5" r="1.85" fill="#fff"/>` +
    star5(11.6, 7.5, 0.95, "#e70013"),
  NG: v3("#008751", "#fff", "#008751"),
  ZA:
    `<rect width="21" height="7.5" fill="#e03c31"/><rect y="7.5" width="21" height="7.5" fill="#001489"/>` +
    `<path d="M0,0 L8.8,7.5 L0,15 M8.8,7.5 H21" fill="none" stroke="#fff" stroke-width="4.4"/>` +
    `<path d="M0,0 L8.8,7.5 L0,15 M8.8,7.5 H21" fill="none" stroke="#007749" stroke-width="2.7"/>` +
    `<polygon points="0,2.2 6.2,7.5 0,12.8" fill="#ffb81c"/><polygon points="0,3.7 4.4,7.5 0,11.3" fill="#111"/>`,
  AO: h2("#cc092f", "#111") + `<circle cx="10.5" cy="7.5" r="2.1" fill="none" stroke="#ffcb00" stroke-width="0.9"/>`,
  CM: v3("#007a5e", "#ce1126", "#fcd116", star5(10.5, 7.6, 1.75, "#fcd116")),
  GA: h3("#009e60", "#fcd116", "#3a75c4"),
  DJ: h2("#6ab2e7", "#12ad2b") + `<polygon points="0,0 9.6,7.5 0,15" fill="#fff"/>${star5(3.5, 7.5, 1.65, "#d7141a")}`,
  TZ:
    `<polygon points="0,0 21,0 0,15" fill="#1eb53a"/><polygon points="21,0 21,15 0,15" fill="#00a3dd"/>` +
    `<path d="M0,15 L21,0" stroke="#fcd116" stroke-width="4.2"/><path d="M0,15 L21,0" stroke="#111" stroke-width="2.8"/>`,
  KM:
    `<rect width="21" height="3.75" fill="#ffc61e"/><rect y="3.75" width="21" height="3.75" fill="#fff"/>` +
    `<rect y="7.5" width="21" height="3.75" fill="#ce1126"/><rect y="11.25" width="21" height="3.75" fill="#3a75c4"/>` +
    `<polygon points="0,0 9.6,7.5 0,15" fill="#3d8e33"/><circle cx="3.7" cy="7.5" r="2.1" fill="#fff"/><circle cx="4.5" cy="7.5" r="1.8" fill="#3d8e33"/>`,
  MU: `<rect width="21" height="3.75" fill="#ea2839"/><rect y="3.75" width="21" height="3.75" fill="#1a206d"/><rect y="7.5" width="21" height="3.75" fill="#ffd500"/><rect y="11.25" width="21" height="3.75" fill="#00a551"/>`,
  SC:
    `<rect width="21" height="15" fill="#003f87"/><polygon points="0,15 7,0 14,0" fill="#fcd856"/>` +
    `<polygon points="0,15 14,0 21,0 21,5" fill="#d62828"/><polygon points="0,15 21,5 21,10" fill="#fff"/><polygon points="0,15 21,10 21,15" fill="#007a3d"/>`,
  SL: h3("#1eb53a", "#fff", "#0072c6"),
  TG:
    `<rect width="21" height="15" fill="#006a4e"/><rect y="3" width="21" height="3" fill="#ffce00"/><rect y="9" width="21" height="3" fill="#ffce00"/>` +
    `<rect width="9" height="9" fill="#d21034"/>${star5(4.5, 4.5, 2.2, "#fff")}`,
  GW:
    `<rect x="7" width="14" height="7.5" fill="#fcd116"/><rect x="7" y="7.5" width="14" height="7.5" fill="#009e49"/>` +
    `<rect width="7" height="15" fill="#ce1126"/>${star5(3.5, 7.5, 1.85, "#111")}`,
  CV:
    `<rect width="21" height="15" fill="#003893"/><rect y="8.4" width="21" height="3.2" fill="#fff"/><rect y="9.4" width="21" height="1.2" fill="#cf2027"/>` +
    `<circle cx="7.8" cy="10" r="2.7" fill="none" stroke="#f7d116" stroke-width="0.85" stroke-dasharray="0.9 0.9"/>`,
  PW: `<rect width="21" height="15" fill="#4aadd6"/><circle cx="9.2" cy="7.5" r="4.1" fill="#ffde00"/>`,
  CK: ensign("#012169", `<circle cx="15.8" cy="8.0" r="3.1" fill="none" stroke="#fff" stroke-width="1" stroke-dasharray="0.9 1.0"/>`),
  TV: ensign("#5b97b1", star5(13.8, 10.6, 0.8, "#ffce00") + star5(16.4, 8.6, 0.8, "#ffce00") + star5(18.2, 6.2, 0.8, "#ffce00")),
  VU:
    h2("#d21034", "#009543") +
    `<path d="M0,0 L8.5,7.5 L0,15 M8.5,7.5 H21" fill="none" stroke="#111" stroke-width="3.6"/>` +
    `<path d="M0,0 L8.5,7.5 L0,15 M8.5,7.5 H21" fill="none" stroke="#fdce12" stroke-width="1.2"/>` +
    `<polygon points="0,1.5 6.8,7.5 0,13.5" fill="#111"/>`,
  KN:
    `<polygon points="0,0 21,0 0,15" fill="#009e49"/><polygon points="21,0 21,15 0,15" fill="#ce1126"/>` +
    `<path d="M0,15 L21,0" stroke="#fcd116" stroke-width="5.2"/><path d="M0,15 L21,0" stroke="#111" stroke-width="3.5"/>` +
    star5(6.6, 10.3, 1.35) + star5(14.4, 4.7, 1.35),
  VC:
    `<rect width="5.2" height="15" fill="#0072c6"/><rect x="5.2" width="10.6" height="15" fill="#fcd116"/><rect x="15.8" width="5.2" height="15" fill="#009e60"/>` +
    `<polygon points="8.3,6.6 9.5,4.8 10.7,6.6 9.5,8.4" fill="#009e60"/>` +
    `<polygon points="10.3,6.6 11.5,4.8 12.7,6.6 11.5,8.4" fill="#009e60"/>` +
    `<polygon points="9.3,9.6 10.5,7.8 11.7,9.6 10.5,11.4" fill="#009e60"/>`,
  BB:
    v3("#00267f", "#ffc726", "#00267f", `<path d="M10.5,4.5 V10.6 M8.6,5.8 L9.1,8.6 H11.9 L12.4,5.8" fill="none" stroke="#111" stroke-width="0.95"/>`),
  BZ:
    `<rect width="21" height="15" fill="#171696"/><rect width="21" height="1.8" fill="#d90f19"/><rect y="13.2" width="21" height="1.8" fill="#d90f19"/>` +
    `<circle cx="10.5" cy="7.5" r="3.6" fill="#fff"/><circle cx="10.5" cy="7.5" r="2.2" fill="none" stroke="#1e824c" stroke-width="0.8"/>`,
  DM:
    `<rect width="21" height="15" fill="#006b3f"/>` +
    `<rect x="9.1" width="2.8" height="15" fill="#fcd116"/><rect y="6.1" width="21" height="2.8" fill="#fcd116"/>` +
    `<rect x="10.0" width="1.0" height="15" fill="#111"/><rect y="7.0" width="21" height="1.0" fill="#111"/>` +
    `<circle cx="10.5" cy="7.5" r="2.6" fill="#d41c30"/>`,
  JM:
    `<polygon points="0,0 21,0 10.5,7.5" fill="#009b3a"/><polygon points="0,15 21,15 10.5,7.5" fill="#009b3a"/>` +
    `<polygon points="0,0 0,15 10.5,7.5" fill="#111"/><polygon points="21,0 21,15 10.5,7.5" fill="#111"/>` +
    `<path d="M0,0 L21,15 M21,0 L0,15" stroke="#fed100" stroke-width="2.5"/>`,
  TT:
    `<rect width="21" height="15" fill="#ce1126"/>` +
    `<path d="M1.5,0 L19.5,15" stroke="#fff" stroke-width="4.4"/><path d="M1.5,0 L19.5,15" stroke="#111" stroke-width="2.9"/>`,
  CU:
    `<rect width="21" height="15" fill="#002a8f"/><rect y="3" width="21" height="3" fill="#fff"/><rect y="9" width="21" height="3" fill="#fff"/>` +
    `<polygon points="0,0 9.6,7.5 0,15" fill="#cf142b"/>${star5(3.4, 7.5, 1.8, "#fff")}`,
  DO:
    `<rect width="10.5" height="7.5" fill="#002d62"/><rect x="10.5" width="10.5" height="7.5" fill="#ce1126"/>` +
    `<rect y="7.5" width="10.5" height="7.5" fill="#ce1126"/><rect x="10.5" y="7.5" width="10.5" height="7.5" fill="#002d62"/>` +
    `<rect x="9.1" width="2.8" height="15" fill="#fff"/><rect y="6.1" width="21" height="2.8" fill="#fff"/>`,
  HN:
    h3("#00bce4", "#fff", "#00bce4", `<circle cx="10.5" cy="7.5" r="0.7" fill="#00bce4"/><circle cx="8.3" cy="6.6" r="0.6" fill="#00bce4"/><circle cx="12.7" cy="6.6" r="0.6" fill="#00bce4"/><circle cx="8.3" cy="8.4" r="0.6" fill="#00bce4"/><circle cx="12.7" cy="8.4" r="0.6" fill="#00bce4"/>`),
  PK:
    `<rect width="5.5" height="15" fill="#fff"/><rect x="5.5" width="15.5" height="15" fill="#01411c"/>` +
    `<circle cx="13.0" cy="7.6" r="3.4" fill="#fff"/><circle cx="14.1" cy="6.8" r="2.9" fill="#01411c"/>${star5(15.2, 5.7, 1.25, "#fff")}`,
  BD: `<rect width="21" height="15" fill="#006a4e"/><circle cx="9.4" cy="7.5" r="4.1" fill="#f42a41"/>`,
  LK:
    `<rect width="21" height="15" fill="#ffb700"/><rect x="1.2" y="1.2" width="3.1" height="12.6" fill="#00534e"/>` +
    `<rect x="4.3" y="1.2" width="3.1" height="12.6" fill="#eb7400"/><rect x="8.3" y="1.2" width="11.5" height="12.6" fill="#8d153a"/>` +
    `<circle cx="14.0" cy="7.5" r="2.2" fill="#ffb700"/>`,
  MM: h3("#fecb00", "#34b233", "#ea2839", star5(10.5, 7.6, 3.0, "#fff")),
  BN:
    `<rect width="21" height="15" fill="#f7e017"/>` +
    `<path d="M0,3.2 L21,11.8" stroke="#fff" stroke-width="3.6"/><path d="M0,5.2 L21,13.8" stroke="#111" stroke-width="2.1"/>` +
    `<circle cx="10.5" cy="7.5" r="2.1" fill="#cf1126"/>`,
  LU: h3("#ed2939", "#fff", "#00a1de"),
  MC: h2("#ce1126", "#fff"),
  AT: h3("#ed2939", "#fff", "#ed2939"),
  CZ: h2("#fff", "#d7141a") + `<polygon points="0,0 9.6,7.5 0,15" fill="#11457e"/>`,
  SK: h3("#fff", "#0b4ea2", "#ee1c25", `<rect x="4.6" y="4.8" width="2.8" height="3.6" rx="0.8" fill="#ee1c25" stroke="#fff" stroke-width="0.45"/>`),
  HU: h3("#cd2a3e", "#fff", "#436f4d"),
  SI: h3("#fff", "#005da4", "#ed1c24", `<rect x="4.2" y="3.1" width="2.4" height="3.0" rx="0.6" fill="#005da4" stroke="#fff" stroke-width="0.4"/>`),
  RS: h3("#c6363c", "#0c4076", "#fff", `<rect x="5.4" y="4.8" width="2.4" height="3.8" rx="0.6" fill="#c6363c" stroke="#f5c542" stroke-width="0.45"/>`),
  AL: `<rect width="21" height="15" fill="#e41e20"/><path d="M7.6,5.2 L10.5,6.8 L13.4,5.2 L12.2,9.8 L10.5,11.6 L8.8,9.8 Z" fill="#111"/>`,
  ME: `<rect width="21" height="15" fill="#d3af37"/><rect x="1.2" y="1.2" width="18.6" height="12.6" fill="#c40308"/><circle cx="10.5" cy="7.5" r="2.2" fill="#d3af37"/>`,
  MD: v3("#0046ae", "#ffd200", "#cc092f", `<rect x="9.5" y="5.6" width="2.0" height="3.6" rx="0.4" fill="#8b5a2b"/>`),
  MN: v3("#da2032", "#0066b3", "#da2032", `<circle cx="3.5" cy="6.8" r="1.2" fill="#ffd900"/><rect x="2.6" y="8.4" width="1.8" height="2.4" fill="#ffd900"/>`),
  KP:
    `<rect width="21" height="15" fill="#024fa2"/><rect y="2.4" width="21" height="10.2" fill="#fff"/>` +
    `<rect y="3.2" width="21" height="8.6" fill="#ed1c27"/><circle cx="7.4" cy="7.5" r="2.8" fill="#fff"/>${star5(7.4, 7.6, 2.2, "#ed1c27")}`,
  SY: h3("#ce1126", "#fff", "#111", star5(7.6, 7.5, 1.05, "#007a3d") + star5(13.4, 7.5, 1.05, "#007a3d")),
  LB: `<rect width="21" height="15" fill="#ed1c24"/><rect y="3.75" width="21" height="7.5" fill="#fff"/><polygon points="10.5,4.6 13.1,10.2 7.9,10.2" fill="#00a651"/>`,
  JO: h3("#111", "#fff", "#007a3d") + `<polygon points="0,0 9.6,7.5 0,15" fill="#ce1126"/>${star5(3.4, 7.5, 1.25, "#fff")}`,
  IQ: h3("#ce1126", "#fff", "#111", `<rect x="7.5" y="6.8" width="6" height="1.4" rx="0.4" fill="#007a3d"/>`),
  YE: h3("#ce1126", "#fff", "#111"),
  LY: `<rect width="21" height="3.75" fill="#e70013"/><rect y="3.75" width="21" height="7.5" fill="#111"/><rect y="11.25" width="21" height="3.75" fill="#239e46"/><circle cx="10.2" cy="7.5" r="1.8" fill="#fff"/><circle cx="10.8" cy="7.5" r="1.45" fill="#111"/>`,
  CW: `<rect width="21" height="15" fill="#002b7f"/><rect y="9.5" width="21" height="2.2" fill="#f9e814"/>${star5(3.5, 3.2, 1.05)}${star5(6.0, 5.2, 1.45)}`,
  AW: `<rect width="21" height="15" fill="#418fde"/><rect y="10.0" width="21" height="1.0" fill="#ffd100"/><rect y="11.8" width="21" height="1.0" fill="#ffd100"/>${star5(4.0, 3.8, 1.7, "#d21034")}`,
  UY:
    `<rect width="21" height="15" fill="#fff"/>` +
    `<path d="M0,2.5H21M0,5.83H21M0,9.17H21M0,12.5H21" stroke="#0038a8" stroke-width="1.67"/>` +
    `<rect width="8.3" height="8.3" fill="#fff"/><circle cx="4.15" cy="4.15" r="2.1" fill="#fcd116"/>`,
  EC: `<rect width="21" height="7.5" fill="#ffd100"/><rect y="7.5" width="21" height="3.75" fill="#0038a8"/><rect y="11.25" width="21" height="3.75" fill="#ce1126"/><circle cx="10.5" cy="7.5" r="1.7" fill="#8b5a2b"/>`,
  CR: `<rect width="21" height="15" fill="#002b7f"/><rect y="2.5" width="21" height="10" fill="#fff"/><rect y="5" width="21" height="5" fill="#ce1126"/>`,
  GT: v3("#4997d0", "#fff", "#4997d0", `<circle cx="10.5" cy="7.5" r="1.5" fill="#6b8e23"/>`),
  GL: h2("#fff", "#d00c33") + `<path d="M4.2,7.5 A3.9,3.9 0 0,1 12.0,7.5 Z" fill="#d00c33"/><path d="M4.2,7.5 A3.9,3.9 0 0,0 12.0,7.5 Z" fill="#fff"/>`,
  KH: `<rect width="21" height="15" fill="#032ea1"/><rect y="3.75" width="21" height="7.5" fill="#e00025"/><path d="M7.5,10 H13.5 V8.2 L12.2,6.4 L10.5,5.3 L8.8,6.4 L7.5,8.2 Z" fill="#fff"/>`,
  MV: `<rect width="21" height="15" fill="#d21034"/><rect x="3.5" y="3" width="14" height="9" fill="#007e3a"/><circle cx="11.2" cy="7.5" r="2.6" fill="#fff"/><circle cx="12.1" cy="7.5" r="2.2" fill="#007e3a"/>`,
  SN: v3("#00853f", "#fdef42", "#e31b23", star5(10.5, 7.6, 1.85, "#00853f")),
  GH: h3("#ce1126", "#fcd116", "#006b3f", star5(10.5, 7.6, 1.75, "#111")),
  CI: v3("#f77f00", "#fff", "#009e60"),
  KE: `<rect width="21" height="4.5" fill="#111"/><rect y="4.5" width="21" height="6" fill="#fff"/><rect y="5.2" width="21" height="4.6" fill="#bb0000"/><rect y="10.5" width="21" height="4.5" fill="#006600"/><ellipse cx="10.5" cy="7.5" rx="1.6" ry="2.8" fill="#bb0000" stroke="#fff" stroke-width="0.45"/>`,
  FJ: ensign("#68bfe5", `<rect x="14.6" y="6.1" width="3.0" height="3.6" rx="0.6" fill="#fff" stroke="#ce1126" stroke-width="0.6"/>`),
  TO: `<rect width="21" height="15" fill="#c10000"/><rect width="9.5" height="7.5" fill="#fff"/><rect x="4.1" y="1.3" width="1.3" height="4.9" fill="#c10000"/><rect x="2.3" y="3.1" width="4.9" height="1.3" fill="#c10000"/>`,
  PG: `<polygon points="0,0 21,0 21,15" fill="#ce1126"/><polygon points="0,0 0,15 21,15" fill="#111"/><circle cx="15.2" cy="5.0" r="2.0" fill="#fcd116"/>${star5(5.2, 10.6, 0.9)}`,
  MO: `<rect width="21" height="15" fill="#00785e"/><path d="M7.2,9.8 Q10.5,5.5 13.8,9.8 Z" fill="#fff"/>${star5(10.5, 3.8, 1.0, "#ffde00")}`,
};

/**
 * Resolve a vessel's maritime flag state (`{ code, name }`) from an explicit
 * AIS flag field (ISO-2, ISO-3, or country name) and/or 9-digit MMSI MID prefix.
 */
export function resolveVesselFlag(flagRaw = "", mmsi = "") {
  const clean = String(flagRaw || "").trim().toUpperCase();
  let code = "";
  if (clean) {
    if (ALIAS_TO_ISO[clean]) {
      code = ALIAS_TO_ISO[clean];
    } else if (/^[A-Z]{2}$/.test(clean)) {
      code = clean;
    }
  }
  if (!code && mmsi) {
    const digits = String(mmsi).replace(/\D/g, "");
    if (digits.length >= 3) {
      const mid = Number(digits.slice(0, 3));
      if (MID_TO_ISO[mid]) code = MID_TO_ISO[mid];
    }
  }
  if (!code) return null;
  return {
    code,
    name: ISO_TO_NAME[code] || code,
  };
}

/**
 * Render an authentic crisp inline vector SVG flag (21x15, 7:5 aspect ratio)
 * for any maritime flag state, with a clean maritime ensign fallback for rare territories.
 */
export function renderMaritimeFlagSvg(code, name = "") {
  const iso = String(code || "").trim().toUpperCase();
  if (!iso) return "";
  const label = name || ISO_TO_NAME[iso] || iso;
  const body =
    FLAG_SVG_BODIES[iso] ||
    `<rect width="21" height="15" fill="#192844"/><rect y="5" width="21" height="5" fill="#2c4e7e"/><circle cx="10.5" cy="7.5" r="2.2" fill="#89c8ff"/>`;
  return `<svg class="globe-vessel-flag" viewBox="0 0 21 15" width="21" height="15" role="img" aria-label="${esc(label)} flag" focusable="false">${body}</svg>`;
}
