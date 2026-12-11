// Pure Starlink Megaconstellation Domain, Shell Classifier, Compact OMM Codec,
// Overhead Elevation Solver, Launch-Train / Co-Planar Tracer & Curated Global Gateway Registry.
// Zero browser/DOM/network globals — shared cleanly by Node server and Three.js globe client.

import {
  alpha5ToNumber,
  degreesLat,
  degreesLong,
  eciToGeodetic,
  gstime,
  json2satrec,
  propagate,
} from "satellite.js";
import { haversineKm } from "./globe-geography.js";
import { computeOrbitalSunlight } from "./globe-satellites.js";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371.0;
const EARTH_MU = 398600.4418; // km^3 / s^2
const TWO_PI = Math.PI * 2;

export const STARLINK_FLAG_DTC = 1;
export const STARLINK_FLAG_OPERATIONAL = 2;
export const STARLINK_FLAG_RAISING = 4;

export const STARLINK_SHELLS = [
  {
    idx: 0,
    id: "core53",
    label: "53° Core",
    fullLabel: "53° Core Broadband Shell",
    color: "#3ce2ff",
    hex: 0x3ce2ff,
    nominalAltKm: 550,
  },
  {
    idx: 1,
    id: "gen43",
    label: "43° Gen2",
    fullLabel: "43° Mid-Lat Gen2 Shell",
    color: "#739eff",
    hex: 0x739eff,
    nominalAltKm: 530,
  },
  {
    idx: 2,
    id: "high70",
    label: "70° High-Lat",
    fullLabel: "70° High-Latitude Shell",
    color: "#ae85ff",
    hex: 0xae85ff,
    nominalAltKm: 570,
  },
  {
    idx: 3,
    id: "polar97",
    label: "97.6° Polar",
    fullLabel: "97.6° Polar / SSO Laser Backbone",
    color: "#e67bff",
    hex: 0xe67bff,
    nominalAltKm: 560,
  },
  {
    idx: 4,
    id: "low33",
    label: "33° Low-Lat",
    fullLabel: "33° Equatorial / Low-Lat Shell",
    color: "#ffc052",
    hex: 0xffc052,
    nominalAltKm: 480,
  },
  {
    idx: 5,
    id: "other",
    label: "Transfer / Other",
    fullLabel: "Other / Experimental Orbit",
    color: "#9db8d6",
    hex: 0x9db8d6,
    nominalAltKm: 500,
  },
];

export const STARLINK_DTC_COLOR = "#34f5c5";
export const STARLINK_DTC_HEX = 0x34f5c5;
export const STARLINK_RAISING_COLOR = "#ff9d42";
export const STARLINK_RAISING_HEX = 0xff9d42;
export const STARLINK_GATEWAY_COLOR = "#ffe074";
export const STARLINK_GATEWAY_HEX = 0xffe074;
export const STARLINK_POP_COLOR = "#4de8b4";
export const STARLINK_POP_HEX = 0x4de8b4;

export const STARLINK_ATTRIBUTIONS = [
  { id: "celestrak-supgp", label: "CelesTrak SupGP (SpaceX-E)", license: "Public Ephemeris" },
  { id: "celestrak-gp", label: "CelesTrak / 18 SDS GP", license: "Public Ephemeris" },
  { id: "spacetrack", label: "USSPACECOM / Space-Track.org", license: "Basic SSA Data" },
  { id: "hf-starlink-mirror", label: "Daily Open Starlink CDN Mirror", license: "Public Ephemeris" },
  { id: "spacex-manifest", label: "SpaceX Public Ephemeris Manifest", license: "Public Manifest" },
  { id: "starlink-gateways", label: "FCC / ACMA / SUBTEL / Starlink PNI", license: "Curated Registry" },
];

/**
 * Curated global Starlink Gateway Earth Stations & Backbone Points of Presence (PoPs)
 * grounded in FCC IBFS filings, international telecom registries (ACMA, SUBTEL, OFCOM, BNetzA, ANFR, ANATEL),
 * and Starlink's published Private Network Interconnect (PNI) PoP facilities.
 */
export const STARLINK_GATEWAYS = [
  // North America — Gateways & Major PNI PoPs
  { id: "gw-us-redmond", name: "Redmond / North Bend Gateway", shortName: "Redmond WA", kind: "gateway", region: "North America", country: "US", lat: 47.495, lon: -121.786, authority: "FCC IBFS", notes: "Pacific Northwest primary Ka-band gateway complex adjacent to Starlink engineering HQ." },
  { id: "gw-us-sea-pop", name: "Seattle Backbone PoP (SEA)", shortName: "Seattle PoP", kind: "pop", region: "North America", country: "US", lat: 47.614, lon: -122.338, authority: "Starlink PNI", notes: "Westin Building / Pacific NW peering hub interconnecting Northwest & Alaska gateways." },
  { id: "gw-us-tulelake", name: "Tulelake / Northern CA Gateway", shortName: "Tulelake CA", kind: "gateway", region: "North America", country: "US", lat: 41.956, lon: -121.477, authority: "FCC IBFS", notes: "High-capacity Northern California / Oregon border Ka-band earth station." },
  { id: "gw-us-sjc-pop", name: "San Jose Backbone PoP (SJC)", shortName: "San Jose PoP", kind: "pop", region: "North America", country: "US", lat: 37.386, lon: -121.964, authority: "Starlink PNI", notes: "Silicon Valley IXP interconnect serving California and Eastern Pacific laser traffic." },
  { id: "gw-us-lax-pop", name: "Los Angeles Backbone PoP (LAX)", shortName: "Los Angeles PoP", kind: "pop", region: "North America", country: "US", lat: 34.048, lon: -118.256, authority: "Starlink PNI", notes: "One Wilshire / Southern California interconnect & SpaceX Hawthorne corridor PoP." },
  { id: "gw-us-conrad", name: "Conrad Gateway", shortName: "Conrad MT", kind: "gateway", region: "North America", country: "US", lat: 48.169, lon: -111.946, authority: "FCC IBFS", notes: "Northern Plains Ka-band gateway serving US/Canada border and 53° shell handoffs." },
  { id: "gw-us-merrillan", name: "Merrillan Gateway", shortName: "Merrillan WI", kind: "gateway", region: "North America", country: "US", lat: 44.451, lon: -90.840, authority: "FCC IBFS", notes: "Upper Midwest Ka-band earth station feeding Great Lakes & Chicago backbone." },
  { id: "gw-us-ord-pop", name: "Chicago Backbone PoP (ORD)", shortName: "Chicago PoP", kind: "pop", region: "North America", country: "US", lat: 41.853, lon: -87.619, authority: "Starlink PNI", notes: "350 E Cermak Midwest peering hub for North American interior gateway traffic." },
  { id: "gw-us-dfw-pop", name: "Dallas Backbone PoP (DFW)", shortName: "Dallas PoP", kind: "pop", region: "North America", country: "US", lat: 32.801, lon: -96.819, authority: "Starlink PNI", notes: "Infomart South-Central US PoP serving Texas & Gulf Coast gateway sites." },
  { id: "gw-us-mcgregor", name: "McGregor / Boca Chica TX Gateways", shortName: "McGregor TX", kind: "gateway", region: "North America", country: "US", lat: 31.404, lon: -97.462, authority: "FCC IBFS", notes: "Central Texas Ka-band gateway cluster serving South-Central US & Gulf shipping." },
  { id: "gw-us-greenville", name: "Greenville Gateway", shortName: "Greenville PA", kind: "gateway", region: "North America", country: "US", lat: 41.404, lon: -80.391, authority: "FCC IBFS", notes: "Northeast US Ka-band earth station serving Mid-Atlantic & Eastern Canada." },
  { id: "gw-us-iad-pop", name: "Ashburn Backbone PoP (IAD)", shortName: "Ashburn PoP", kind: "pop", region: "North America", country: "US", lat: 39.016, lon: -77.459, authority: "Starlink PNI", notes: "Northern Virginia hyperscale IXP interconnect handling US East Coast & Trans-Atlantic routing." },
  { id: "gw-us-nyc-pop", name: "New York Backbone PoP (NYC)", shortName: "New York PoP", kind: "pop", region: "North America", country: "US", lat: 40.719, lon: -74.006, authority: "Starlink PNI", notes: "Manhattan/Newark Northeast interconnect PoP for maritime & metro gateways." },
  { id: "gw-us-baxley", name: "Baxley Gateway", shortName: "Baxley GA", kind: "gateway", region: "North America", country: "US", lat: 31.778, lon: -82.348, authority: "FCC IBFS", notes: "Southeast US Ka-band gateway serving Atlantic seaboard & Caribbean maritime corridors." },
  { id: "gw-us-mia-pop", name: "Miami Backbone PoP (MIA)", shortName: "Miami PoP", kind: "pop", region: "North America", country: "US", lat: 25.782, lon: -80.193, authority: "Starlink PNI", notes: "NAP of the Americas interconnect for Florida, Caribbean & Central American laser traffic." },
  { id: "gw-us-fairbanks", name: "Fairbanks / Kuparuk Polar Gateway", shortName: "Fairbanks AK", kind: "gateway", region: "North America", country: "US", lat: 64.838, lon: -147.716, authority: "FCC IBFS", notes: "High-latitude polar shell gateway linking 70° & 97.6° Arctic orbits to terrestrial fiber." },
  { id: "gw-us-kapolei", name: "Kapolei Pacific Gateway", shortName: "Oahu HI", kind: "gateway", region: "North America", country: "US", lat: 21.335, lon: -158.081, authority: "FCC IBFS", notes: "Mid-Pacific Ka-band gateway & trans-Pacific subsea fiber handoff for ISL traffic." },
  { id: "gw-ca-stjohns", name: "St. John's Atlantic Gateway", shortName: "St. John's NL", kind: "gateway", region: "North America", country: "CA", lat: 47.561, lon: -52.712, authority: "ISED Canada", notes: "Easternmost North American Ka-band gateway serving North Atlantic aviation & maritime routes." },
  { id: "gw-ca-montreal", name: "Saguenay / Montreal Gateway", shortName: "Montreal QC", kind: "gateway", region: "North America", country: "CA", lat: 48.428, lon: -71.068, authority: "ISED Canada", notes: "Quebec gateway complex serving Eastern Canada and high-latitude regional traffic." },
  { id: "gw-mx-queretaro", name: "Querétaro / Villagrán Gateway", shortName: "Querétaro MX", kind: "gateway", region: "North America", country: "MX", lat: 20.588, lon: -100.389, authority: "IFT Mexico", notes: "Central Mexico Ka-band earth station & PoP backhaul hub." },

  // Europe — Gateways & PNI PoPs
  { id: "gw-uk-goonhilly", name: "Goonhilly Downs Gateway", shortName: "Goonhilly UK", kind: "gateway", region: "Europe", country: "GB", lat: 50.048, lon: -5.182, authority: "Ofcom UK", notes: "Historic Cornwall deep-space & satellite teleport hosting major UK Starlink gateway arrays." },
  { id: "gw-uk-lon-pop", name: "London Backbone PoP (LON)", shortName: "London PoP", kind: "pop", region: "Europe", country: "GB", lat: 51.512, lon: -0.004, authority: "Starlink PNI", notes: "Docklands LINX interconnect serving UK, Ireland & North Atlantic laser mesh traffic." },
  { id: "gw-ie-elphin", name: "Elphin / Dublin Gateway", shortName: "Ireland GW", kind: "gateway", region: "Europe", country: "IE", lat: 53.845, lon: -8.191, authority: "ComReg IE", notes: "Western European Ka-band gateway near trans-Atlantic subsea cable landings." },
  { id: "gw-fr-gravelines", name: "Gravelines Gateway", shortName: "Gravelines FR", kind: "gateway", region: "Europe", country: "FR", lat: 50.987, lon: 2.128, authority: "ANFR France", notes: "Northern France English Channel gateway serving Benelux, UK & France." },
  { id: "gw-fr-villenave", name: "Villenave-d'Ornon Gateway", shortName: "Bordeaux FR", kind: "gateway", region: "Europe", country: "FR", lat: 44.780, lon: -0.566, authority: "ANFR France", notes: "Southwest France Ka-band gateway serving Bay of Biscay & Western Europe." },
  { id: "gw-de-usingen", name: "Usingen / Aerzen Gateway", shortName: "Usingen DE", kind: "gateway", region: "Europe", country: "DE", lat: 50.334, lon: 8.532, authority: "BNetzA DE", notes: "German flagship satellite teleport near Frankfurt serving Central Europe." },
  { id: "gw-de-fra-pop", name: "Frankfurt Backbone PoP (FRA)", shortName: "Frankfurt PoP", kind: "pop", region: "Europe", country: "DE", lat: 50.121, lon: 8.732, authority: "Starlink PNI", notes: "Digital Realty FRA1-16 / DE-CIX primary European Starlink peering hub." },
  { id: "gw-es-villarejo", name: "Villarejo / Ibi Gateway", shortName: "Madrid ES", kind: "gateway", region: "Europe", country: "ES", lat: 40.168, lon: -3.274, authority: "MINECO ES", notes: "Iberian Peninsula Ka-band earth station serving Spain, Portugal & Canary/Atlantic approaches." },
  { id: "gw-it-foggia", name: "Foggia / Marsala Gateway", shortName: "Foggia IT", kind: "gateway", region: "Europe", country: "IT", lat: 41.462, lon: 15.545, authority: "MISE Italy", notes: "Southern Italy Ka-band gateway serving Central Mediterranean maritime corridors." },
  { id: "gw-it-mil-pop", name: "Milan Backbone PoP (MIL)", shortName: "Milan PoP", kind: "pop", region: "Europe", country: "IT", lat: 45.489, lon: 9.242, authority: "Starlink PNI", notes: "Retelit Avalon 1 / MIX peering PoP serving Southern Europe & Mediterranean gateways." },
  { id: "gw-pl-wola", name: "Wola Krobowska Gateway", shortName: "Warsaw PL", kind: "gateway", region: "Europe", country: "PL", lat: 51.969, lon: 20.892, authority: "UKE Poland", notes: "Strategic Eastern European Ka-band gateway supporting Poland, Baltics & regional resilience." },
  { id: "gw-lt-kaunas", name: "Kaunas Baltic Gateway", shortName: "Kaunas LT", kind: "gateway", region: "Europe", country: "LT", lat: 54.898, lon: 23.904, authority: "RRT Lithuania", notes: "Baltic Ka-band earth station covering Northeast Europe and Baltic Sea corridors." },
  { id: "gw-no-tromso", name: "Tromsø / Svalbard Polar Gateway", shortName: "Tromsø NO", kind: "gateway", region: "Europe", country: "NO", lat: 69.649, lon: 18.955, authority: "Nkom Norway", notes: "High-Arctic gateway linking 70° and 97.6° polar shells to Nordic fiber." },
  { id: "gw-se-sto-pop", name: "Stockholm Backbone PoP (STO)", shortName: "Stockholm PoP", kind: "pop", region: "Europe", country: "SE", lat: 59.329, lon: 18.069, authority: "Starlink PNI", notes: "Nordic IXP interconnect routing Scandinavian and Arctic polar-shell traffic." },
  { id: "gw-bg-sof-pop", name: "Sofia Backbone PoP (SOF)", shortName: "Sofia PoP", kind: "pop", region: "Europe", country: "BG", lat: 42.698, lon: 23.322, authority: "Starlink PNI", notes: "Telepoint Sofia Centre interconnect serving Southeast Europe & Black Sea corridor." },
  { id: "gw-gr-athens", name: "Thermopylae / Athens Gateway", shortName: "Athens GR", kind: "gateway", region: "Europe", country: "GR", lat: 38.820, lon: 22.685, authority: "EETT Greece", notes: "Eastern Mediterranean Ka-band gateway serving Aegean & Suez approaches." },

  // Asia-Pacific & Oceania
  { id: "gw-jp-yamaguchi", name: "Yamaguchi / Ibaraki Gateways", shortName: "Yamaguchi JP", kind: "gateway", region: "Asia-Pacific", country: "JP", lat: 34.216, lon: 131.557, authority: "MIC Japan / KDDI", notes: "KDDI-partnered Japanese Ka-band earth station complex serving East Asia & Western Pacific." },
  { id: "gw-jp-tyo-pop", name: "Tokyo Backbone PoP (TYO)", shortName: "Tokyo PoP", kind: "pop", region: "Asia-Pacific", country: "JP", lat: 35.687, lon: 139.764, authority: "Starlink PNI", notes: "Telehouse Tokyo Otemachi primary East Asian interconnect PoP." },
  { id: "gw-kr-busan", name: "Busan / Seoul Gateway", shortName: "Busan KR", kind: "gateway", region: "Asia-Pacific", country: "KR", lat: 35.179, lon: 129.075, authority: "MSIT Korea", notes: "Korean Peninsula gateway adjacent to major trans-Pacific subsea cable landings." },
  { id: "gw-ph-manila", name: "Subic / Luzon Gateway", shortName: "Luzon PH", kind: "gateway", region: "Asia-Pacific", country: "PH", lat: 14.819, lon: 120.282, authority: "NTC Philippines", notes: "South China Sea / Philippine archipelago Ka-band earth station." },
  { id: "gw-id-sub-pop", name: "Surabaya Backbone PoP (SUB)", shortName: "Surabaya PoP", kind: "pop", region: "Asia-Pacific", country: "ID", lat: -7.257, lon: 112.752, authority: "Starlink PNI", notes: "OMADATA E1 Indonesian archipelago interconnect PoP." },
  { id: "gw-in-bom-pop", name: "Mumbai Backbone PoP (BOM)", shortName: "Mumbai PoP", kind: "pop", region: "Asia-Pacific", country: "IN", lat: 19.115, lon: 72.888, authority: "Starlink PNI", notes: "Equinix MB2 South Asian & Indian Ocean interconnect PoP." },
  { id: "gw-bd-dac-pop", name: "Dhaka / Gazipur PoP (DAC)", shortName: "Dhaka PoP", kind: "pop", region: "Asia-Pacific", country: "BD", lat: 24.095, lon: 90.223, authority: "Starlink PNI", notes: "Felicity IDC Kaliakair Bay of Bengal interconnect hub." },
  { id: "gw-au-syd-pop", name: "Sydney Backbone PoP & Boorowa GW", shortName: "Sydney AU", kind: "pop", region: "Oceania", country: "AU", lat: -33.868, lon: 151.209, authority: "ACMA / Starlink PNI", notes: "NEXTDC S1 Sydney PoP paired with Boorowa / NSW Ka-band gateway arrays." },
  { id: "gw-au-mel-pop", name: "Melbourne Backbone PoP (MEL)", shortName: "Melbourne PoP", kind: "pop", region: "Oceania", country: "AU", lat: -37.826, lon: 144.937, authority: "ACMA / Starlink PNI", notes: "Equinix ME1/ME2 PoP aggregating Victoria & Tasmania Ka-band stations." },
  { id: "gw-au-bne-pop", name: "Brisbane Backbone PoP (BNE)", shortName: "Brisbane PoP", kind: "pop", region: "Oceania", country: "AU", lat: -27.456, lon: 153.035, authority: "ACMA / Starlink PNI", notes: "NEXTDC B2 Fortitude Valley PoP serving Queensland & Coral Sea traffic." },
  { id: "gw-au-per-pop", name: "Perth Backbone PoP & Cataby GW", shortName: "Perth AU", kind: "pop", region: "Oceania", country: "AU", lat: -31.860, lon: 115.893, authority: "ACMA / Starlink PNI", notes: "NEXTDC P1 Malaga PoP & Western Australia Ka-band Indian Ocean gateway." },
  { id: "gw-au-brokenhill", name: "Broken Hill Interior Gateway", shortName: "Broken Hill AU", kind: "gateway", region: "Oceania", country: "AU", lat: -31.953, lon: 141.454, authority: "ACMA Australia", notes: "Inland Australian Ka-band earth station providing deep continental coverage." },
  { id: "gw-nz-akl-pop", name: "Auckland PoP & Puwera Gateway", shortName: "Auckland NZ", kind: "pop", region: "Oceania", country: "NZ", lat: -36.848, lon: 174.763, authority: "RSM NZ / Starlink PNI", notes: "DataCentre220 Auckland PoP serving North Island & South Pacific laser handoffs." },
  { id: "gw-nz-awarua", name: "Awarua Southern Gateway", shortName: "Awarua NZ", kind: "gateway", region: "Oceania", country: "NZ", lat: -46.528, lon: 168.381, authority: "RSM New Zealand", notes: "High-southern-latitude Ka-band ground station covering Southern Ocean & Antarctic flights." },

  // Latin America
  { id: "gw-cl-scl-pop", name: "Santiago Backbone PoP (SCL)", shortName: "Santiago PoP", kind: "pop", region: "Latin America", country: "CL", lat: -33.448, lon: -70.669, authority: "SUBTEL / Starlink PNI", notes: "Cirion SAN1 PoP anchoring Chile's nationwide north-to-south Ka-band gateway chain." },
  { id: "gw-cl-caldera", name: "Caldera Atacama Gateway", shortName: "Caldera CL", kind: "gateway", region: "Latin America", country: "CL", lat: -27.067, lon: -70.818, authority: "SUBTEL Chile", notes: "Northern Chile coastal Ka-band earth station covering Andean mining & Southeast Pacific." },
  { id: "gw-cl-puntaarenas", name: "Punta Arenas Magellan Gateway", shortName: "Punta Arenas CL", kind: "gateway", region: "Latin America", country: "CL", lat: -53.163, lon: -70.917, authority: "SUBTEL Chile", notes: "Southernmost Americas Ka-band gateway overlooking Strait of Magellan & Antarctic routes." },
  { id: "gw-br-gru-pop", name: "São Paulo Backbone PoP (GRU)", shortName: "São Paulo PoP", kind: "pop", region: "Latin America", country: "BR", lat: -23.495, lon: -46.848, authority: "ANATEL / Starlink PNI", notes: "Equinix SP4 Barueri primary South American IXP interconnect." },
  { id: "gw-br-bsb-pop", name: "Brasília Backbone PoP (BSB)", shortName: "Brasília PoP", kind: "pop", region: "Latin America", country: "BR", lat: -15.794, lon: -47.882, authority: "ANATEL / Starlink PNI", notes: "Elea BSB2 central Brazil interconnect for interior & Amazon basin gateways." },
  { id: "gw-br-for-pop", name: "Fortaleza Backbone PoP (FOR)", shortName: "Fortaleza PoP", kind: "pop", region: "Latin America", country: "BR", lat: -3.732, lon: -38.526, authority: "ANATEL / Starlink PNI", notes: "Tecto TFOR1/2 subsea cable hub routing South Atlantic & West African laser links." },
  { id: "gw-br-manaus", name: "Manaus Amazon Gateway", shortName: "Manaus BR", kind: "gateway", region: "Latin America", country: "BR", lat: -3.119, lon: -60.021, authority: "ANATEL Brazil", notes: "Equatorial Amazon basin Ka-band earth station serving northern Brazil." },
  { id: "gw-ar-eze-pop", name: "Buenos Aires Backbone PoP (EZE)", shortName: "Buenos Aires PoP", kind: "pop", region: "Latin America", country: "AR", lat: -34.603, lon: -58.381, authority: "ENACOM / Starlink PNI", notes: "Cirion BUE1 Rio de la Plata interconnect PoP." },
  { id: "gw-co-bog-pop", name: "Bogotá Backbone PoP (BOG)", shortName: "Bogotá PoP", kind: "pop", region: "Latin America", country: "CO", lat: 4.711, lon: -74.072, authority: "ANE / Starlink PNI", notes: "Equinix BG1 Northern Andes & Panama approaches interconnect PoP." },
  { id: "gw-pe-lima", name: "Lima / Lurín Gateway", shortName: "Lima PE", kind: "gateway", region: "Latin America", country: "PE", lat: -12.273, lon: -76.871, authority: "MTC Peru", notes: "Western South America coastal Ka-band earth station." },

  // Africa & Middle East
  { id: "gw-ng-lagos", name: "Lagos / Lekki Gateway", shortName: "Lagos NG", kind: "gateway", region: "Africa", country: "NG", lat: 6.447, lon: 3.472, authority: "NCC Nigeria", notes: "West African coastal gateway tied into Equiano/2Africa subsea cable landings." },
  { id: "gw-ke-nbo-pop", name: "Nairobi Backbone PoP (NBO)", shortName: "Nairobi PoP", kind: "pop", region: "Africa", country: "KE", lat: -1.320, lon: 36.854, authority: "CA Kenya / Starlink PNI", notes: "icolo.io Nairobi One (NBO1) East African interconnect serving Kenya, Rwanda & Indian Ocean." },
  { id: "gw-mz-maputo", name: "Maputo Southern Africa Gateway", shortName: "Maputo MZ", kind: "gateway", region: "Africa", country: "MZ", lat: -25.969, lon: 32.573, authority: "INCM Mozambique", notes: "Southeast African Ka-band gateway serving Mozambique Channel shipping & southern Africa." },
  { id: "gw-za-jnb", name: "Johannesburg / Hartebeesthoek Hub", shortName: "Johannesburg ZA", kind: "pop", region: "Africa", country: "ZA", lat: -26.143, lon: 28.040, authority: "Regional Fiber / PNI", notes: "Southern African peering hub near Teraco JB1 & regional subsea fiber backhaul." },
  { id: "gw-om-muscat", name: "Muscat / Barka Gateway", shortName: "Muscat OM", kind: "gateway", region: "Middle East", country: "OM", lat: 23.679, lon: 57.886, authority: "TRA Oman", notes: "Arabian Sea & Strait of Hormuz Ka-band gateway adjacent to major subsea landings." },
  { id: "gw-qa-doha", name: "Doha / Gulf Regional Gateway", shortName: "Doha QA", kind: "gateway", region: "Middle East", country: "QA", lat: 25.285, lon: 51.531, authority: "CRA Qatar", notes: "Persian Gulf regional gateway supporting aviation & maritime corridors." },
];

export const STARLINK_GATEWAY_BY_ID = new Map(
  STARLINK_GATEWAYS.map((g) => [g.id, g]),
);

export function computeMeanAltKm(meanMotionRevPerDay) {
  const n = Number(meanMotionRevPerDay);
  if (!Number.isFinite(n) || n <= 0.5 || n > 20) return 550;
  const periodSec = 86400 / n;
  const aKm = Math.cbrt(EARTH_MU * Math.pow(periodSec / TWO_PI, 2));
  return Math.max(120, aKm - EARTH_RADIUS_KM);
}

export function classifyStarlinkShellIdx(inclinationDeg) {
  const inc = Number(inclinationDeg);
  if (!Number.isFinite(inc)) return 5;
  if (inc >= 82) return 3; // 97.6° Polar / SSO
  if (inc >= 62) return 2; // 70° High-Lat
  if (inc >= 50 && inc < 58) return 0; // 53° Core
  if (inc >= 38 && inc < 50) return 1; // 43° Gen2
  if (inc < 38) return 4; // 33° Low-Lat
  return 5;
}

export function extractLaunchGroup(objectId = "") {
  const m = String(objectId || "").trim().match(/^(\d{4}-\d{3})/);
  return m ? m[1] : "";
}

export function classifyStarlinkFlags({
  name = "",
  meanMotion = 15.06,
  eccentricity = 0.00015,
  manifestStatus = null,
}) {
  let flags = 0;
  const isDtc = /\[DTC\]|\bDTC\b/i.test(String(name || ""));
  if (isDtc) flags |= STARLINK_FLAG_DTC;

  const altKm = computeMeanAltKm(meanMotion);
  const ecc = Number(eccentricity) || 0;
  const isRaising = isDtc
    ? altKm < 315 || altKm > 430 || ecc > 0.003
    : altKm < 455 || altKm > 615 || ecc > 0.003;
  if (isRaising) flags |= STARLINK_FLAG_RAISING;

  const isOperational = manifestStatus
    ? /^operational$/i.test(manifestStatus)
    : !isRaising;
  if (isOperational) flags |= STARLINK_FLAG_OPERATIONAL;

  return flags;
}

/**
 * Parse SpaceX public MANIFEST.txt lines:
 *   MEME_100001_STARLINK-38128_3450244_Operational_1481251500_UNCLASSIFIED.txt
 */
export function parseStarlinkManifest(text = "") {
  const map = new Map();
  if (!text) return map;
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || !line.startsWith("MEME_")) continue;
    const parts = line.split("_");
    if (parts.length < 6) continue;
    const noradId = Number(parts[1]);
    if (!Number.isInteger(noradId) || noradId <= 0) continue;
    const status = parts[4] || "Operational";
    map.set(noradId, status);
  }
  return map;
}

/**
 * Normalize one OMM record (from CelesTrak CSV or Space-Track GP JSON) into compact 14-tuple.
 * Returns null if invalid or non-LEO garbage.
 */
export function normalizeStarlinkOmmToTuple(raw, manifestMap = null) {
  if (!raw || typeof raw !== "object") return null;
  const noradId = Number(raw.NORAD_CAT_ID);
  const name = String(raw.OBJECT_NAME || "").trim();
  const objectId = String(raw.OBJECT_ID || "").trim();
  const epoch = String(raw.EPOCH || "").trim();
  const mm = Number(raw.MEAN_MOTION);
  const ecc = Number(raw.ECCENTRICITY);
  const inc = Number(raw.INCLINATION);
  const raan = Number(raw.RA_OF_ASC_NODE);
  const argp = Number(raw.ARG_OF_PERICENTER);
  const ma = Number(raw.MEAN_ANOMALY);
  const bstar = Number(raw.BSTAR) || 0;
  const mmDot = Number(raw.MEAN_MOTION_DOT) || 0;

  if (
    !Number.isInteger(noradId) ||
    noradId <= 0 ||
    !name ||
    !epoch ||
    !Number.isFinite(mm) ||
    mm < 11 ||
    mm > 18 ||
    !Number.isFinite(ecc) ||
    ecc < 0 ||
    ecc >= 0.25 ||
    !Number.isFinite(inc) ||
    !Number.isFinite(raan) ||
    !Number.isFinite(argp) ||
    !Number.isFinite(ma)
  ) {
    return null;
  }

  const shortName = name.replace(/^STARLINK-/i, "").trim() || String(noradId);
  const shellIdx = classifyStarlinkShellIdx(inc);
  const manifestStatus = manifestMap ? manifestMap.get(noradId) || null : null;
  const flags = classifyStarlinkFlags({
    name,
    meanMotion: mm,
    eccentricity: ecc,
    manifestStatus,
  });

  return [
    noradId,
    shortName,
    objectId,
    epoch,
    Number(mm.toFixed(8)),
    Number(ecc.toFixed(8)),
    Number(inc.toFixed(4)),
    Number(raan.toFixed(4)),
    Number(argp.toFixed(4)),
    Number(ma.toFixed(4)),
    Number(bstar.toExponential(5)),
    Number(mmDot.toExponential(5)),
    shellIdx,
    flags,
  ];
}

/**
 * Streaming line accumulator for CelesTrak OMM CSV (works for both SupGP 19-col and GP 17-col CSV).
 */
export function createStarlinkCsvAccumulator(manifestMap = null) {
  let colIdx = null;
  const byNorad = new Map();
  let totalRows = 0;
  let dataSourceSample = "";
  let rmsSum = 0;
  let rmsCount = 0;

  function ingestLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (!colIdx) {
      const cols = trimmed.split(",").map((c) => c.trim().toUpperCase());
      if (!cols.includes("NORAD_CAT_ID") || !cols.includes("MEAN_MOTION")) return;
      colIdx = {
        name: cols.indexOf("OBJECT_NAME"),
        objectId: cols.indexOf("OBJECT_ID"),
        epoch: cols.indexOf("EPOCH"),
        mm: cols.indexOf("MEAN_MOTION"),
        ecc: cols.indexOf("ECCENTRICITY"),
        inc: cols.indexOf("INCLINATION"),
        raan: cols.indexOf("RA_OF_ASC_NODE"),
        argp: cols.indexOf("ARG_OF_PERICENTER"),
        ma: cols.indexOf("MEAN_ANOMALY"),
        norad: cols.indexOf("NORAD_CAT_ID"),
        bstar: cols.indexOf("BSTAR"),
        mmDot: cols.indexOf("MEAN_MOTION_DOT"),
        rms: cols.indexOf("RMS"),
        dataSource: cols.indexOf("DATA_SOURCE"),
      };
      return;
    }
    const parts = trimmed.split(",");
    if (parts.length < 15) return;
    totalRows += 1;
    const raw = {
      OBJECT_NAME: colIdx.name >= 0 ? parts[colIdx.name] : "",
      OBJECT_ID: colIdx.objectId >= 0 ? parts[colIdx.objectId] : "",
      EPOCH: colIdx.epoch >= 0 ? parts[colIdx.epoch] : "",
      MEAN_MOTION: colIdx.mm >= 0 ? parts[colIdx.mm] : "",
      ECCENTRICITY: colIdx.ecc >= 0 ? parts[colIdx.ecc] : "",
      INCLINATION: colIdx.inc >= 0 ? parts[colIdx.inc] : "",
      RA_OF_ASC_NODE: colIdx.raan >= 0 ? parts[colIdx.raan] : "",
      ARG_OF_PERICENTER: colIdx.argp >= 0 ? parts[colIdx.argp] : "",
      MEAN_ANOMALY: colIdx.ma >= 0 ? parts[colIdx.ma] : "",
      NORAD_CAT_ID: colIdx.norad >= 0 ? parts[colIdx.norad] : "",
      BSTAR: colIdx.bstar >= 0 ? parts[colIdx.bstar] : "0",
      MEAN_MOTION_DOT: colIdx.mmDot >= 0 ? parts[colIdx.mmDot] : "0",
    };
    const tuple = normalizeStarlinkOmmToTuple(raw, manifestMap);
    if (!tuple) return;
    if (!byNorad.has(tuple[0])) {
      byNorad.set(tuple[0], tuple);
    }
    if (colIdx.dataSource >= 0 && !dataSourceSample && parts[colIdx.dataSource]) {
      dataSourceSample = parts[colIdx.dataSource].trim();
    }
    if (colIdx.rms >= 0) {
      const r = Number(parts[colIdx.rms]);
      if (Number.isFinite(r) && r >= 0 && r < 100) {
        rmsSum += r;
        rmsCount += 1;
      }
    }
  }

  function finalize() {
    const tuples = [...byNorad.values()];
    const stats = summarizeStarlinkTuples(tuples);
    return {
      tuples,
      totalRows,
      stats,
      dataSource: dataSourceSample || null,
      meanRmsKm: rmsCount > 0 ? Number((rmsSum / rmsCount).toFixed(3)) : null,
    };
  }

  return { ingestLine, finalize };
}

function parseTleExponentField(raw = "") {
  const s = String(raw || "").trim();
  if (!s) return 0;
  const m = s.match(/^([+-]?)(\d+)([+-]\d)$/);
  if (!m) return Number(s) || 0;
  const sign = m[1] === "-" ? -1 : 1;
  const mant = Number(`0.${m[2]}`);
  const exp = Number(m[3]);
  return sign * mant * Math.pow(10, exp);
}

function tleEpochToIso(epochStr = "") {
  const s = String(epochStr || "").trim();
  if (s.length < 5) return "";
  const yy = Number(s.slice(0, 2));
  const dayOfYear = Number(s.slice(2));
  if (!Number.isFinite(yy) || !Number.isFinite(dayOfYear) || dayOfYear < 1 || dayOfYear > 367) {
    return "";
  }
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  const baseMs = Date.UTC(year, 0, 1);
  const ms = baseMs + (dayOfYear - 1) * 86_400_000;
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toISOString().replace(/Z$/, "000");
}

function formatCosparFromTle(intl = "") {
  const s = String(intl || "").trim();
  if (s.length < 5) return s;
  const yy = Number(s.slice(0, 2));
  if (!Number.isFinite(yy)) return s;
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  return `${year}-${s.slice(2)}`;
}

/**
 * Convert one 3-line element (name + TLE line1 + TLE line2, supporting Alpha-5 6-digit NORADs)
 * into our canonical compact 14-tuple OMM format.
 */
export function parseStarlink3leToTuple(nameLine, line1, line2, manifestMap = null) {
  const l1 = String(line1 || "").trimEnd();
  const l2 = String(line2 || "").trimEnd();
  if (!l1.startsWith("1 ") || !l2.startsWith("2 ") || l1.length < 62 || l2.length < 63) {
    return null;
  }
  const rawCat = l1.slice(2, 7).trim();
  const noradId = /^\d+$/.test(rawCat) ? Number(rawCat) : Number(alpha5ToNumber(rawCat));
  const objectId = formatCosparFromTle(l1.slice(9, 17));
  const epoch = tleEpochToIso(l1.slice(18, 32));
  const mmDot = Number(l1.slice(33, 43).trim()) || 0;
  const bstar = parseTleExponentField(l1.slice(53, 61));

  const inc = Number(l2.slice(8, 16).trim());
  const raan = Number(l2.slice(17, 25).trim());
  const eccStr = l2.slice(26, 33).trim();
  const ecc = eccStr ? Number(`0.${eccStr}`) : 0;
  const argp = Number(l2.slice(34, 42).trim());
  const ma = Number(l2.slice(43, 51).trim());
  const mm = Number(l2.slice(52, 63).trim());

  const cleanName = String(nameLine || "")
    .replace(/^0\s+/, "")
    .trim();

  return normalizeStarlinkOmmToTuple(
    {
      OBJECT_NAME: cleanName || `STARLINK-${noradId}`,
      OBJECT_ID: objectId,
      EPOCH: epoch,
      MEAN_MOTION: mm,
      ECCENTRICITY: ecc,
      INCLINATION: inc,
      RA_OF_ASC_NODE: raan,
      ARG_OF_PERICENTER: argp,
      MEAN_ANOMALY: ma,
      NORAD_CAT_ID: noradId,
      BSTAR: bstar,
      MEAN_MOTION_DOT: mmDot,
    },
    manifestMap,
  );
}

/**
 * Streaming line accumulator for 3-line TLE/3LE fallback feeds (e.g. daily Hugging Face Starlink mirror).
 */
export function createStarlink3leAccumulator(manifestMap = null) {
  const byNorad = new Map();
  let pendingName = "";
  let pendingL1 = "";
  let totalRows = 0;

  function ingestLine(rawLine) {
    const line = String(rawLine || "").trim();
    if (!line) return;
    if (line.startsWith("1 ") && line.length >= 62) {
      pendingL1 = line;
      return;
    }
    if (line.startsWith("2 ") && line.length >= 63 && pendingL1) {
      totalRows += 1;
      const tuple = parseStarlink3leToTuple(pendingName, pendingL1, line, manifestMap);
      if (tuple && !byNorad.has(tuple[0])) {
        byNorad.set(tuple[0], tuple);
      }
      pendingName = "";
      pendingL1 = "";
      return;
    }
    pendingName = line;
    pendingL1 = "";
  }

  function finalize() {
    const tuples = [...byNorad.values()];
    return {
      tuples,
      totalRows,
      stats: summarizeStarlinkTuples(tuples),
      dataSource: "HF-CDN-MIRROR",
      meanRmsKm: null,
    };
  }

  return { ingestLine, finalize };
}

export function summarizeStarlinkTuples(tuples = []) {
  const counts = {
    total: 0,
    dtc: 0,
    operational: 0,
    raising: 0,
    sixDigitNorad: 0,
    core53: 0,
    gen43: 0,
    high70: 0,
    polar97: 0,
    low33: 0,
    other: 0,
  };
  let latestEpoch = "";
  for (let i = 0; i < tuples.length; i++) {
    const t = tuples[i];
    if (!Array.isArray(t) || t.length < 14) continue;
    counts.total += 1;
    if (t[0] >= 100000) counts.sixDigitNorad += 1;
    if (t[3] > latestEpoch) latestEpoch = t[3];
    const flags = t[13] || 0;
    if (flags & STARLINK_FLAG_DTC) counts.dtc += 1;
    if (flags & STARLINK_FLAG_OPERATIONAL) counts.operational += 1;
    if (flags & STARLINK_FLAG_RAISING) counts.raising += 1;
    const sh = STARLINK_SHELLS[t[12]]?.id || "other";
    if (sh in counts) counts[sh] += 1;
  }
  return {
    ...counts,
    polar: counts.high70 + counts.polar97,
    latestEpoch: latestEpoch || null,
  };
}

/**
 * Rehydrate a compact 14-tuple into a satellite.js SatRec + metadata record on the client.
 */
export function compileStarlinkTuple(t) {
  if (!Array.isArray(t) || t.length < 14) return null;
  const noradId = Number(t[0]);
  const shortName = String(t[1] || noradId);
  const fullName = /^STARLINK/i.test(shortName) ? shortName : `STARLINK-${shortName}`;
  const objectId = String(t[2] || "");
  const omm = {
    OBJECT_NAME: fullName,
    OBJECT_ID: objectId,
    EPOCH: String(t[3]),
    MEAN_MOTION: Number(t[4]),
    ECCENTRICITY: Number(t[5]),
    INCLINATION: Number(t[6]),
    RA_OF_ASC_NODE: Number(t[7]),
    ARG_OF_PERICENTER: Number(t[8]),
    MEAN_ANOMALY: Number(t[9]),
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: "U",
    NORAD_CAT_ID: noradId,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 1,
    BSTAR: Number(t[10]) || 0,
    MEAN_MOTION_DOT: Number(t[11]) || 0,
    MEAN_MOTION_DDOT: 0,
  };
  let satrec;
  try {
    satrec = json2satrec(omm);
    if (!satrec || satrec.error) return null;
  } catch {
    return null;
  }

  const shellIdx = Number(t[12]) || 0;
  const shell = STARLINK_SHELLS[shellIdx] || STARLINK_SHELLS[5];
  const flags = Number(t[13]) || 0;
  const isDtc = Boolean(flags & STARLINK_FLAG_DTC);
  const isOperational = Boolean(flags & STARLINK_FLAG_OPERATIONAL);
  const isRaising = Boolean(flags & STARLINK_FLAG_RAISING);
  const meanAltKm = Math.round(computeMeanAltKm(omm.MEAN_MOTION));
  const launchGroup = extractLaunchGroup(objectId);

  return {
    id: `starlink:${noradId}`,
    noradId,
    name: fullName,
    shortName: shortName.replace(/\s*\[DTC\]/i, ""),
    objectId,
    launchGroup,
    epoch: omm.EPOCH,
    incDeg: omm.INCLINATION,
    raanDeg: omm.RA_OF_ASC_NODE,
    ecc: omm.ECCENTRICITY,
    meanMotion: omm.MEAN_MOTION,
    periodMin: Number((1440 / omm.MEAN_MOTION).toFixed(1)),
    meanAltKm,
    shellIdx,
    shellId: shell.id,
    shellLabel: shell.label,
    shellFullLabel: shell.fullLabel,
    flags,
    isDtc,
    isOperational,
    isRaising,
    colorHex: isDtc
      ? STARLINK_DTC_COLOR
      : isRaising
        ? STARLINK_RAISING_COLOR
        : shell.color,
    satrec,
  };
}

export function starlinkMatchesFilter(item, filter = "all") {
  if (!item) return false;
  if (!filter || filter === "all") return true;
  if (filter === "dtc") return Boolean(item.isDtc);
  if (filter === "raising") return Boolean(item.isRaising);
  if (filter === "polar") return item.shellId === "high70" || item.shellId === "polar97";
  return item.shellId === filter;
}

/**
 * Exact spherical Earth service footprint radius (km) for a Starlink satellite at altKm
 * given minimum user elevation angle (25° standard Starlink phased-array mask).
 */
export function computeStarlinkFootprintKm(altKm = 550, minElevDeg = 25) {
  const h = Math.max(200, Math.min(1200, Number(altKm) || 550));
  const el = Math.max(5, Math.min(80, Number(minElevDeg) || 25)) * DEG2RAD;
  const sinRho = Math.min(0.9999, (EARTH_RADIUS_KM / (EARTH_RADIUS_KM + h)) * Math.cos(el));
  const rho = Math.asin(sinRho);
  const centralAngle = Math.max(0.01, Math.PI * 0.5 - el - rho);
  return Math.round(EARTH_RADIUS_KM * centralAngle);
}

/**
 * Exact single-satellite propagation for hovered/selected/followed Starlink spacecraft.
 */
export function propagateSingleStarlink(item, nowMs = Date.now()) {
  if (!item?.satrec) return null;
  try {
    const dt = new Date(nowMs);
    const pv = propagate(item.satrec, dt);
    if (!pv?.position || typeof pv.position === "boolean") return null;
    const gmst = gstime(dt);
    const gd = eciToGeodetic(pv.position, gmst);
    const lat = degreesLat(gd.latitude);
    const lon = degreesLong(gd.longitude);
    const altKm = gd.height;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(altKm)) {
      return null;
    }
    const v = pv.velocity && typeof pv.velocity !== "boolean" ? pv.velocity : null;
    const velKms = v ? Math.hypot(v.x, v.y, v.z) : 7.58;
    const sunlight = computeOrbitalSunlight(lat, lon, altKm, nowMs);
    const footprintRadiusKm = computeStarlinkFootprintKm(altKm, 25);
    const nearestGateways = findNearestStarlinkGateways(
      lat,
      lon,
      altKm < 420 ? 1450 : 1850,
      3,
    );
    return {
      id: item.id,
      noradId: item.noradId,
      name: item.name,
      shortName: item.shortName,
      objectId: item.objectId,
      launchGroup: item.launchGroup,
      epoch: item.epoch,
      role: "starlink",
      agency: "SpaceX Starlink",
      sensor: item.isDtc
        ? "Direct-to-Cell LTE/5G + Ku/Ka + Optical ISL"
        : "Ku/Ka Phased Array + Optical Laser ISL",
      cadence: `${item.periodMin}m Orbit`,
      resolution: `${item.shellLabel}${item.isDtc ? " · DTC" : ""}`,
      shellId: item.shellId,
      shellLabel: item.shellLabel,
      shellFullLabel: item.shellFullLabel,
      isDtc: item.isDtc,
      isOperational: item.isOperational,
      isRaising: item.isRaising,
      incDeg: item.incDeg,
      raanDeg: item.raanDeg,
      ecc: item.ecc,
      periodMin: item.periodMin,
      colorHex: item.colorHex,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      altKm: Number(altKm.toFixed(1)),
      velKms: Number(velKms.toFixed(2)),
      velKmh: Math.round(velKms * 3600),
      footprintRadiusKm,
      sunlight,
      nearestGateways,
      summary: item.isDtc
        ? `SpaceX Starlink Direct-to-Cell spacecraft (${item.objectId || "active"}) delivering cellular LTE/5G connectivity directly to unmodified handsets in the ${item.shellFullLabel}.`
        : `SpaceX Starlink low-Earth orbit broadband spacecraft (${item.objectId || "active"}) operating in the ${item.shellFullLabel} with optical inter-satellite laser links.`,
    };
  } catch {
    return null;
  }
}

function angularDiffDeg(a, b) {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

/**
 * Find sibling spacecraft in the same Falcon 9 launch train (identical launch prefix e.g. 2026-256)
 * and co-planar orbital shell neighbors (same inclination & RAAN corridor).
 */
export function findCoplanarAndTrainSiblings(
  items = [],
  targetIdx,
  { maxTrain = 64, maxPlane = 48 } = {},
) {
  const target = items[targetIdx];
  if (!target) return { trainIndices: [], planeIndices: [], launchGroup: "" };
  const trainIndices = [];
  const planeIndices = [];
  const lg = target.launchGroup;

  for (let i = 0; i < items.length; i++) {
    if (i === targetIdx) continue;
    const it = items[i];
    if (!it) continue;
    if (lg && it.launchGroup === lg) {
      if (trainIndices.length < maxTrain) trainIndices.push(i);
    } else if (
      it.shellIdx === target.shellIdx &&
      Math.abs(it.incDeg - target.incDeg) <= 0.45 &&
      angularDiffDeg(it.raanDeg, target.raanDeg) <= 2.2
    ) {
      if (planeIndices.length < maxPlane) planeIndices.push(i);
    }
  }
  return { trainIndices, planeIndices, launchGroup: lg };
}

/**
 * Ultra-fast ECF elevation-angle scan across ALL ~11k Starlink satellites (< 1.5 ms)
 * to compute live overhead beam links from any ground point (or Starlink Gateway).
 *
 * ecfKmArray: Float32Array(count * 3) storing [x, y, z] in ECF kilometers.
 */
export function computeOverheadStarlinks(
  ecfKmArray,
  count,
  targetLat,
  targetLon,
  { minElevDeg = 25, maxResults = 16, visibleMask = null } = {},
) {
  if (!ecfKmArray || !count || !Number.isFinite(targetLat) || !Number.isFinite(targetLon)) {
    return { totalOverhead: 0, totalDtcOverhead: 0, links: [] };
  }
  const latR = targetLat * DEG2RAD;
  const lonR = targetLon * DEG2RAD;
  const cosLat = Math.cos(latR);
  const sinLat = Math.sin(latR);
  const cosLon = Math.cos(lonR);
  const sinLon = Math.sin(lonR);

  // Observer unit normal (up) & ECEF position (km)
  const ux = cosLat * cosLon;
  const uy = cosLat * sinLon;
  const uz = sinLat;
  const ox = ux * EARTH_RADIUS_KM;
  const oy = uy * EARTH_RADIUS_KM;
  const oz = uz * EARTH_RADIUS_KM;

  const sinMinEl = Math.sin(Math.max(5, minElevDeg) * DEG2RAD);
  // Geometric pre-filter: sat projection onto observer normal must exceed R_E - 60 km
  const minDot = EARTH_RADIUS_KM - 60;

  const hits = [];
  for (let i = 0; i < count; i++) {
    if (visibleMask && !visibleMask[i]) continue;
    const o = i * 3;
    const sx = ecfKmArray[o];
    const sy = ecfKmArray[o + 1];
    const sz = ecfKmArray[o + 2];
    if (sx === 0 && sy === 0 && sz === 0) continue;

    // Fast hemisphere / near-horizon reject (3 muls, eliminates ~94% of constellation)
    const proj = sx * ux + sy * uy + sz * uz;
    if (proj < minDot) continue;

    const dx = sx - ox;
    const dy = sy - oy;
    const dz = sz - oz;
    const slantKm = Math.hypot(dx, dy, dz);
    if (slantKm < 100 || slantKm > 2600) continue;
    const upComp = dx * ux + dy * uy + dz * uz;
    const sinEl = upComp / slantKm;
    if (sinEl < sinMinEl) continue;

    hits.push({
      idx: i,
      elevDeg: Number((Math.asin(Math.min(1, sinEl)) * RAD2DEG).toFixed(1)),
      slantKm: Math.round(slantKm),
    });
  }

  hits.sort((a, b) => b.elevDeg - a.elevDeg);
  return {
    totalOverhead: hits.length,
    links: hits.slice(0, maxResults),
  };
}

export function findNearestStarlinkGateways(lat, lon, maxDistKm = 1850, limit = 3) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  const pt = { lat, lon };
  const matches = [];
  for (let i = 0; i < STARLINK_GATEWAYS.length; i++) {
    const gw = STARLINK_GATEWAYS[i];
    if (Math.abs(gw.lat - lat) > 22) continue;
    const km = haversineKm(pt, gw);
    if (km <= maxDistKm) {
      matches.push({ ...gw, distanceKm: Math.round(km) });
    }
  }
  matches.sort((a, b) => a.distanceKm - b.distanceKm);
  return matches.slice(0, limit);
}
