// Institutional Armed-Conflict vs. Civil-Unrest vs. Non-Conflict Classification Engine:
// - Strictly differentiates verified kinetic warfare / active armed conflicts from:
//     * Military flashpoints & deterrence standoffs (no open war)
//     * Internal civil unrest, riots, protests, and political turmoil (non-war)
//     * Domestic politics, elections, legislative votes, ordinary crime, consumer/postal disputes,
//       commentary/essays, defense procurement, sports, entertainment, and metaphorical language
// - Eliminates substring theater-matching bugs via whole-word compiled regexes, title-weighted
//   scoring, polygon/distance geographic verification, and US-state/homonym disambiguation.
// - Hardens GDELT 2.0 ingestion with strict CAMEO sub-code allowlists, military actor-type checks,
//   multi-source corroboration, and source URL domain/slug sanity gates.
// - Never assigns "belligerent" ("Combatant") to unverified live mentions or peacetime flashpoints.

import {
  CONFLICT_DOMAINS,
  CONFLICT_THEATERS,
  GEO_PRECISION,
  NATION_BY_CODE,
  VERIFICATION_TIERS,
  extractMentionedNations,
} from "./globe-conflicts-catalog.js";
import { haversineKm, isValidRealCoord } from "./globe-geography.js";

export const CONFLICT_CLASSIFIER_VERSION = 5;
export const FLASHPOINT_INTENSITY_CAP = 68;
export const EMERGING_INTENSITY_CAP = 72;

const ACTIVE_WAR_DOMAINS = new Set([
  "interstate_war",
  "civil_war",
  "maritime_hostility",
  "armed_insurgency",
]);

const VERIFIED_ATTRIBUTION_SOURCES = new Set(["curated", "registry"]);

function inferConflictDomain(entity = {}, theater = null) {
  const explicit = entity.conflictDomain || theater?.conflictDomain;
  if (explicit && CONFLICT_DOMAINS[explicit]) return explicit;
  if (entity.eventCategory === "civil_unrest" || entity.conflictKind === "civil_unrest" || entity.type === "civil-unrest") {
    return "civil_unrest";
  }
  if (entity.isDynamic || entity.category === "emerging" || entity.status === "emerging") {
    return "emerging_crisis";
  }
  const cat = entity.category || theater?.category;
  const st = entity.status || entity.baseStatus || theater?.baseStatus;
  if (entity.eventCategory === "flashpoint_activity" || cat === "flashpoint" || st === "flashpoint" || st === "escalated") {
    return "military_flashpoint";
  }
  if (cat === "armed_conflict" || st === "active") {
    return "armed_insurgency";
  }
  if (cat === "war" || st === "war") {
    return "interstate_war";
  }
  return "emerging_crisis";
}

function sanitizeInvolvedNations(nations = [], { conflictDomain, attributionSource }) {
  const allowBelligerent =
    ACTIVE_WAR_DOMAINS.has(conflictDomain) && VERIFIED_ATTRIBUTION_SOURCES.has(attributionSource);
  const allowStandoff =
    conflictDomain === "military_flashpoint" && VERIFIED_ATTRIBUTION_SOURCES.has(attributionSource);

  return (Array.isArray(nations) ? nations : [])
    .filter((n) => n && n.iso)
    .map((n) => {
      let role = n.role || "mentioned";
      if (role === "belligerent" && !allowBelligerent) {
        role = allowStandoff ? "standoff" : "mentioned";
      }
      if (conflictDomain === "civil_unrest" || conflictDomain === "emerging_crisis") {
        role = "mentioned";
      }
      return { ...n, role };
    });
}

// Canonical Theater Normalizer enforcing hard cross-attribute invariants:
// - Flashpoints NEVER get status "war"/"active", NEVER assign "belligerent", and are capped <= 68/100
// - Insurgencies NEVER escalate to "war"
// - Emerging dynamic alerts NEVER assign "belligerent" and are capped <= 72/100
// - Derives accurate display labels ("Belligerents" vs "Standoff Parties", "Combat Intensity" vs "Tension Index")
export function normalizeConflictTheater(theater = {}) {
  const conflictDomain = inferConflictDomain(theater);
  const domainMeta = CONFLICT_DOMAINS[conflictDomain] || CONFLICT_DOMAINS.emerging_crisis;
  const attributionSource = theater.isDynamic
    ? theater.registryVerified
      ? "registry"
      : "live_osint"
    : theater.attributionSource || "curated";

  let status;
  if (conflictDomain === "emerging_crisis" || theater.isDynamic) {
    status = "emerging";
  } else if (conflictDomain === "military_flashpoint") {
    status = theater.status === "escalated" || theater.baseStatus === "escalated" ? "escalated" : "flashpoint";
  } else if (conflictDomain === "armed_insurgency") {
    status = "active";
  } else {
    status = "war";
  }

  const rawIntensity = Number.isFinite(theater.intensity) ? theater.intensity : theater.baseFloor ?? 50;
  const maxCap =
    conflictDomain === "military_flashpoint"
      ? FLASHPOINT_INTENSITY_CAP
      : conflictDomain === "emerging_crisis"
        ? EMERGING_INTENSITY_CAP
        : 99;
  const intensity = Math.max(20, Math.min(maxCap, Math.round(rawIntensity)));

  const statusBadge =
    status === "war"
      ? "ACTIVE WAR"
      : status === "active"
        ? "ARMED CONFLICT"
        : status === "emerging"
          ? "EMERGING CRISIS"
          : status === "escalated"
            ? "ESCALATED FLASHPOINT"
            : "FLASHPOINT · NO WAR";

  const involvedNations = sanitizeInvolvedNations(theater.involvedNations, {
    conflictDomain,
    attributionSource,
  });

  const verificationTier =
    theater.verificationTier && VERIFICATION_TIERS[theater.verificationTier]
      ? theater.verificationTier
      : !theater.isDynamic || theater.registryVerified
        ? "registry_verified"
        : "multi_wire";

  return {
    ...theater,
    conflictDomain,
    domainLabel: domainMeta.label,
    status,
    statusBadge,
    intensity,
    actorsLabel: domainMeta.actorsLabel,
    indexLabel: domainMeta.indexLabel,
    attributionSource,
    verificationTier,
    involvedNations,
  };
}

// Canonical Event Normalizer enforcing hard cross-attribute invariants across GDELT, RSS, UCDP, ReliefWeb & Unrest
export function normalizeConflictEvent(ev = {}, { theater = null } = {}) {
  const conflictDomain = inferConflictDomain(ev, theater);
  const domainMeta = CONFLICT_DOMAINS[conflictDomain] || CONFLICT_DOMAINS.emerging_crisis;
  const attributionSource =
    ev.attributionSource ||
    (theater && !theater.isDynamic ? "curated" : ev.registryVerified ? "registry" : "live_osint");

  const geoPrecision =
    ev.geoPrecision && GEO_PRECISION[ev.geoPrecision]
      ? ev.geoPrecision
      : theater
        ? "theater_area"
        : "country_centroid";

  const corroboratingSources = Math.max(
    1,
    Number(ev.corroboratingSources || ev.numSources || 1) || 1,
  );

  const verificationTier =
    ev.verificationTier && VERIFICATION_TIERS[ev.verificationTier]
      ? ev.verificationTier
      : attributionSource === "registry" || (theater && !theater.isDynamic && corroboratingSources >= 2)
        ? "registry_verified"
        : corroboratingSources >= 2
          ? "multi_wire"
          : "single_wire";

  const eventCategory =
    conflictDomain === "civil_unrest"
      ? "civil_unrest"
      : conflictDomain === "military_flashpoint"
        ? "flashpoint_activity"
        : "armed_conflict";

  const intType =
    eventCategory === "civil_unrest"
      ? "UNREST"
      : eventCategory === "flashpoint_activity"
        ? "FLASHPOINT"
        : "CONFLICT";

  const severity =
    eventCategory === "civil_unrest"
      ? "normal"
      : eventCategory === "flashpoint_activity" && ev.severity === "critical"
        ? "elevated"
        : ev.severity || "elevated";

  const involvedNations = sanitizeInvolvedNations(ev.involvedNations, {
    conflictDomain,
    attributionSource,
  });

  return {
    ...ev,
    conflictDomain,
    domainLabel: domainMeta.label,
    eventCategory,
    intType,
    severity,
    attributionSource,
    verificationTier,
    corroboratingSources,
    geoPrecision,
    involvedNations,
    classifierVersion: CONFLICT_CLASSIFIER_VERSION,
  };
}

// ── Whole-Word Regex Compiler & Point-in-Polygon Geometry ─────────────────────

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compileKeywordRegex(kw) {
  const clean = String(kw || "").trim();
  if (!clean) return null;
  const escaped = escapeRegex(clean).replace(/\s+/g, "[\\s-]+");
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "i");
}

const COMPILED_THEATERS = CONFLICT_THEATERS.map((theater) => ({
  theater,
  keywordRes: (theater.keywords || [])
    .map((kw) => ({ kw, re: compileKeywordRegex(kw) }))
    .filter((entry) => entry.re),
}));

// Extra contextual theater matchers that require combined tokens (never single ambiguous words)
const CONTEXTUAL_THEATER_RULES = [
  {
    theaterId: "ukraine-russia",
    weight: 9,
    re: /\b(russian?\s+(?:missile|drone|airstrike|air\s+strike|strike|attack|shelling|offensive|bombardment|forces|troops|soldiers|occupy)|ukrainian?\s+(?:missile|drone|strike|attack|offensive|forces)|shahed\s+drone|deepstate|cherkasy|chernihiv|donetsk|zaporizhzhia|kharkiv|sumy|dnipro|kryvyi\s+rih|leningrad\s+oblast|rostov|voronezh|bryansk|krasnodar|engels\s+air)\b/i,
  },
  {
    theaterId: "sudan-civil-war",
    weight: 9,
    re: /\b(sudan|darfur|khartoum|omdurman|el\s+fasher|kordofan|port\s+sudan)\b[\s\S]{0,90}\b(rsf|saf|rapid\s+support|paramilitary|airstrike|drone|shelling|war)\b|\b(rsf)\b[\s\S]{0,60}\b(sudan|darfur|khartoum|el\s+fasher|hemeti|burhan)\b/i,
  },
  {
    theaterId: "red-sea-yemen",
    weight: 9,
    re: /\b(houthi|houthis|ansar\s+allah)\b|\b(riyadh|jazan|kingdom\s+tower|saudi)\b[\s\S]{0,80}\b(houthi|yemen|projectile|missile|drone|coalition)\b/i,
  },
  {
    theaterId: "gaza-levant",
    weight: 8,
    re: /\b(idf|hamas|hezbollah|islamic\s+jihad|gaza\s+strip|southern\s+lebanon|blue\s+line|west\s+bank)\b/i,
  },
  {
    theaterId: "taiwan-strait",
    weight: 8,
    re: /\b(taiwan\s+strait|median\s+line|pla\s+(?:navy|air\s+force|eastern\s+theater|warplanes|jets|drills|incursion)|people'?s\s+liberation\s+army)\b/i,
  },
  {
    theaterId: "korean-peninsula",
    weight: 8,
    re: /\b(north\s+korea|dprk|pyongyang|kim\s+jong)\b[\s\S]{0,80}\b(missile|icbm|ballistic|artillery|dmz|troops|nuclear\s+test|launch)\b/i,
  },
  {
    theaterId: "lake-chad-basin",
    weight: 9,
    re: /\b(nigeria|nigerian|borno|plateau\s+state|maiduguri|kaduna|zamfara|katsina)\b[\s\S]{0,80}\b(boko\s+haram|iswap|bandits|gunmen|militants|military\s+offensive|insurgent|abduct|raid|airstrike)\b/i,
  },
  {
    theaterId: "myanmar-civil-war",
    weight: 9,
    re: /\b(myanmar|burma|sagaing|rakhine|kachin|shan\s+state|kayah|chin\s+state)\b[\s\S]{0,80}\b(junta|tatmadaw|airstrike|rebel|arakan\s+army|resistance|offensive|pdf|shelling)\b/i,
  },
  {
    theaterId: "eastern-drc",
    weight: 9,
    re: /\b(dr\s+congo|drc|congo|kivu|goma|bukavu|ituri)\b[\s\S]{0,80}\b(m23|rebels|fardc|rwanda|rdf|adf|militia|clashes|conflict|offensive)\b/i,
  },
];

const THEATER_BY_ID = new Map(CONFLICT_THEATERS.map((t) => [t.id, t]));

export function pointInPolygon(lat, lon, polygon = []) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(polygon) || polygon.length < 3) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const US_GEORGIA_CONTEXT_RE =
  /\b(georgia,\s*united\s+states|state\s+of\s+georgia|atlanta|savannah|henry\s+county|clayton\s+county|fulton\s+county|dekalb\s+county|cobb\s+county|gwinnett|georgia\s+supreme\s+court|georgia\s+tech|georgia\s+bulldogs|georgia\s+governor|georgia\s+senat)\b/i;

// ── Non-Conflict Exclusion Signals (Politics, Crime, Consumer, Essays, Metaphor) ─

// Hard non-conflict exclusions: consumer/postal disputes, ordinary crime, courts, celebrity, sports,
// entertainment, books, holidays, archaeology, weather, defense procurement, podcasts, roundups, and metaphors
const HARD_NON_CONFLICT_RE =
  /\b(celebrity|celebrities|box\s+office|netflix|oscars|grammy|emmy|football|soccer|basketball|baseball|hockey|tennis|golf|cricket|rugby|ufc|boxing|nba|nfl|mlb|nhl|fifa|premier\s+league|champions\s+league|chef|recipe|fashion|revenge\s+dress|coffee\s+roast\w*|commercial\s+coffee|fundraiser|rescued\s+dogs|anniversary|album|movie|film\s+review|stephen\s+king|books?\s+since|best\s+[\w\s]{0,20}books|ranked|podcast|ep\.\s*\d+|episode\s+\d+|thanksgiving|christmas|halloween|valentine|medieval|unearthed|archaeolog\w*|shoplift\w*|tesco|credit\s+card|phone\s+theft|burglar\w*|vandalism|bribery|liquor\s+law|noise\s+complaint\w*|late-night\s+bass|stole\s+a\s+\w+|gas\s+station|hit-and-run|hit\s+and\s+run|road\s+accidents?|rape\w*|sexual\s+assault|voyeurism|upskirting|sex\s+offender|sex\s+scandal|domestic\s+assault|domestic\s+violence|probation\s+violation|wrongly\s+convicted|school\s+shooting|murder\s+trial|murder\s+plot|guilty\s+verdict|remanded\s+over|life\s+sentence|jail\s+bookings|notice\s+of\s+claim|attorneys?\s+file|lawsuit|sued\s+for|class\s+action|supreme\s+court|judge-elect|magistrate|parole|execution\s+in\s+(?:texas|florida|alabama|oklahoma|ohio|georgia|missouri)|green\s+card|foreign\s+hiring|labor\s+department|royal\s+fail|royal\s+mail|without\s+post|mail\s+(?:delay|backlog)|postal\s+(?:delay|backlog|service|strike)|post\s+office|parcel\s+delay|letter\s+backlog|bins?\s+uncollected|pothole\w*|council\s+tax|two-way\s+traffic|highway\s+reopen\w*|traffic\s+allowed|climate\s+resilience|biodiversity|wildfires?\s+make\s+way|monsoon|snow\s+chances|severe\s+cold|missing\s+(?:mom|person|woman|man|child)|chatgpt|war\s+games?|wargam\w*|tabletop\s+exercise|cyber\s+hack\s+war\s+game|rulemaking|data\s+center\s+debate|cancer\s+battle|battle\s+with\s+cancer|legal\s+battle|custody\s+battle|court\s+battle|drawn\s+battle|tug-of-war|tug\s+of\s+war|trade\s+war|tariff\s+war|price\s+war|culture\s+war|streaming\s+war|bidding\s+war|postal\s+strike|rail\s+strike|train\s+strike|tube\s+strike|teachers?\s+strike|nurses?\s+strike|doctors?\s+strike|workers?\s+strike|union\s+strike|hunger\s+strike|bus\s+strike|airline\s+strike|strike\s+action\s+by\s+workers|recruitment\s+ban|fossil\s+fuel\s+industry\s+banned|scammers?|opium\s+poppy|world\s+bank\s+cuts|gdp\s+outlook|growth\s+outlook|growth\s+forecast|credit\s+market|startup\s+announces|unveils?\s+mock-?up|mock-?up\s+of|selects?\s+[\w\s]{1,24}\s+for\s+[\w\s]{1,32}\s+(?:project|program|contract)|shipbuilding\s+problem|commercial\s+technology|jungle\s+school\s+trains|memorial\s+for|ban\s+treaty|unemployment\s+system\w*|drug\s+war|world\s+news\s+in\s+brief|seeks\s+third\s+term)\b/i;

// Domestic politics, parliamentary debates, elections, cabinet appointments, legislative bills & opinion/essays
const POLITICAL_DEBATE_RE =
  /\b(election\s+win|wins?\s+election|after\s+election|straw\s+poll|opinion\s+poll|ballot|referendum|knesset\s+vote|parliament(?:ary)?\s+vote|senate\s+(?:dems|democrats|republicans|gop|vote|debate|bill|amendment)|house\s+(?:demands|votes|passes|bill|rebuke)|congress\s+(?:votes|debates|passes|really\s+want)|war\s+powers|ndaa|ethics\s+committee|impeach\w*|new\s+pm|first\s+day\s+as\s+pm|replaces\s+\w+\s+as\s+[\w']+\s+prime\s+minister|political\s+campaign|symbolic\s+rebuke|cabinet\s+reshuffle|coalition\s+talks|party\s+congress|lawmakers?\s+debate|diplomatic\s+row|summit\s+talks|denuclearisation\s+goal\s+talks|government\s+shuts?\s+down|congratulate\w*|ungrateful|part\s+(?:i|ii|iii|2|3)\b|aid\s+appeal|gender-based\s+violence\s+surges|oil\s+licenses|halt\s+export|would\s+support\s+joint|open\s+to\s+new\s+[\w-]+\s+attack|prepares\s+to\s+pull\s+troops|changing\s+life\s+in|rejects\s+un\s+push|isn't\s+his\s+fault|once-in-lifetime\s+chance|primary\s+factors\s+in|promise\s+and\s+peril|what\s+surprised\s+us|scorched-earth\s+policy|pushes\s+drone-killer|belies\s+nvidia|20\s+years\s+of|stirs\s+the\s+waters|writing\s+on\s+the\s+wall)\b|^(?:how|why|what|does|do|is|are|can|could|will|should|understanding)\b[\s\S]{8,}\?$/i;

// Internal civil unrest / protests / riots / political turmoil (NON-WAR!)
const CIVIL_UNREST_RE =
  /\b(protest|protests|protesters|protestors|demonstration|demonstrations|demonstrators|rally|rallies|riots|riot|rioters|rioting|civil\s+unrest|political\s+unrest|social\s+unrest|mass\s+unrest|turmoil|tear\s+gas|water\s+cannon|riot\s+police|street\s+clashes|anti-government\s+(?:march|rally|protest)|pro-\w+\s+rally|civil\s+disobedience|general\s+strike|walkout|barricades|looting|mob\s+violence|sectarian\s+clashes|communal\s+clashes|extremists?\s+set\s+(?:on\s+)?fire|church\s+set\s+on\s+fire|save\s+our\s+country\s+protest|deadliest\s+riots)\b/i;

// Commentary / defense-business publishers whose essays/procurement articles require explicit kinetic news titles
const COMMENTARY_OR_TRADE_PUBLISHERS_RE =
  /\b(war\s+on\s+the\s+rocks|defense\s+one|breaking\s+defense)\b/i;

// Non-news / tabloid / lifestyle / retail / blog domains rejected outright for GDELT
const BLOCKED_GDELT_DOMAIN_RE =
  /(^|\.)(pagesix\.com|tmz\.com|collider\.com|kentonline\.co\.uk|retailtimes\.co\.uk|prestigeonline\.com|cityam\.com|lawofficer\.com|hedgeco\.net|verticalmag\.com|ghettoradio\.co\.ke|wral\.com|kctv5\.com|wadk\.com|wjtn\.com|somersetcountygazette\.co\.uk|westerntelegraph\.co\.uk|london-now\.co\.uk|worldfishcenter\.org|greanvillepost\.com|eadt\.co\.uk|westword\.com|wcbm\.com|cbs58\.com|cbs4local\.com|fox26houston\.com|ksat\.com|wlwt\.com|wsaz\.com|abc11\.com|933thedrive\.com|news-daily\.com|ladailypost\.com|kashmirlife\.net|aol\.co\.uk|buzzfeed\.com|dailymail\.co\.uk|dailymail\.com|thesun\.co\.uk|mirror\.co\.uk|express\.co\.uk|people\.com|eonline\.com|usmagazine\.com|variety\.com|hollywoodreporter\.com|screenrant\.com|cbr\.com|ign\.com|kotaku\.com|espn\.com|bleacherreport\.com|skysports\.com|goal\.com|forbes\.com|medium\.com|substack\.com|reddit\.com|youtube\.com|tiktok\.com|instagram\.com|facebook\.com|pinterest\.com|goodreads\.com|imdb\.com|fandom\.com|futurism\.com|just-food\.com)$/i;

const BLOCKED_GDELT_URL_PATH_RE =
  /\/(celebrity-news|entertainment|lifestyle|sports|sport|movies|film|tv|tvshowbiz|music|books|gaming|recipes|food|dining|travel|fashion|style|beauty|horoscope|obituaries|opinion|editorial|commentary|blog|blogs|podcasts|newsletter|newsletter-daily|local-story|local|crime|courts|weather|traffic|business|shopping|deals|reviews)\b/i;

// ── Positive Kinetic Armed-Conflict Signals (Title-Anchored!) ─────────────────

// Tier 1: Unambiguous kinetic military / armed-conflict action in title
const STRONG_KINETIC_TITLE_RE =
  /\b(airstrike|airstrikes|air\s+strike|air\s+strikes|missile\s+(?:attack|strike|strikes|barrage|hits?|rocks?|fired|launched|interception)|ballistic\s+missile(?:s)?\s+(?:attack|strike|rock|hit|launch|fired|barrage)|cruise\s+missile|drone\s+(?:attack|attacks|strike|strikes|barrage|hits?)|shahed\s+drone|kamikaze\s+drone|drones?\s+attack|artillery\s+(?:strike|fire|shelling|barrage|duel)|shelling|bombardment|rocket\s+(?:attack|strike|barrage|fire)|mortar\s+(?:attack|fire|shelling)|frontline\s+(?:clash|combat|fighting|offensive|advance)|military\s+offensive|ground\s+offensive|counteroffensive|junta\s+airstrike|anti-ship\s+(?:missile|attack|strike|drone)|warship\s+(?:attacked|struck|hit|sunk)|tanker\s+(?:attacked|struck|hit|seized)|fighter\s+jet\s+(?:downed|shot\s+down|strikes?)|air\s+defen[cs]e\s+(?:deployed|intercepts?|shoots?\s+down)|houthis?\s+(?:attack|attacks|missile|drone|projectile|strike|strikes|hit|hits|fire|launch)|attack(?:s|ed)?\s+houthis|hamas\s+(?:attack|strike|rocket|fighters?|military\s+chief\s+killed)|hezbollah\s+(?:attack|strike|rocket|drone|clashes?)|idf\s+(?:strike|strikes|airstrike|raid|offensive|troops\s+enter)|m23\s+(?:rebels?|offensive|capture|clashes?|attack)|boko\s+haram\s+(?:attack|raid|ambush)|iswap\s+(?:attack|raid|ambush)|al-shabaab\s+(?:attack|bombing|raid|ambush)|rsf\s+(?:attack|shelling|drone|strike|offensive|siege)|suicide\s+bomb(?:ing|er)?|car\s+bomb|roadside\s+bomb|ied\s+(?:blast|attack)|car\s+explosion\s+in\s+central\s+kyiv|gunbattle|firefight|armed\s+clashes?|heavy\s+fighting|cross-border\s+(?:fire|shelling|clashes?|raid)|troops\s+(?:occupy|capture|seize|advance|clash|killed\s+in)|soldiers?\s+(?:killed|wounded|lost)|loses\s+[\d,]+\s+soldiers|russian\s+(?:attack|strike|strikes|forces\s+occupy|occupy|bombard|shelling)|russians?\s+(?:attack|strike|occupy|kill\s+[\w\s]{1,30}\s+in)|ukrainian\s+(?:attack|strike|strikes|drone|forces\s+strike)|air-raid\s+warnings?|campaign\s+assessment|condemns\s+(?:myanmar\s+airstrikes|drone\s+strike)|abduct\s+students\s+in\s+nigeria\s+school\s+raid|kill\s+teacher\s+and\s+abduct\s+students|helicopter\s+was\s+targeted\s+in\s+drone|targeted\s+by\s+drone\s+strike|plant\s+attacked\s+in\s+russia|chemical\s+plant\s+attacked|civilian\s+harm\s+in\s+ukraine|first\s+foreign\s+troops\s+cleared\s+for\s+gaza|yemen'?s\s+renewed\s+war)\b/i;

// Tier 2: Active armed-conflict reporting that requires a verified theater match in title
const THEATER_ANCHORED_CONFLICT_RE =
  /\b(ceasefire\s+(?:violat|collapse|breaks?|talks?|truce)|peace\s+plan\s+hangs|hostage(?:s)?\s+(?:rescue|killed|freed|exchange)|siege\s+of|rebels?\s+(?:ask|advance|capture|clash|seize|attack|warn)|insurgents?\s+(?:attack|clash|ambush|seize|kill)|militants?\s+(?:attack|clash|ambush|kill|raid)|militia\s+(?:attack|clash|offensive)|air\s+raid|missile\s+warning|war\s+crimes|front\s+line|crossfire|seafarers\s+caught\s+in\s+the\s+crossfire|fighting\s+escalates|clashes\s+erupt|military\s+operation\s+underway|peacekeepers?\s+(?:attacked|killed|deployed))\b/i;

// Tier 3: Flashpoint / military deterrence activity (non-war military standoff — NEVER labeled active war)
const FLASHPOINT_MILITARY_RE =
  /\b(median\s+line|pla\s+(?:drills?|incursion|warplanes?|vessels?|encirclement)|chinese\s+(?:warplanes?|coast\s+guard|warships?)\s+(?:cross|enter|ram|block|harass)|water\s+cannon\s+at\s+[\w\s]{1,24}\s+vessel|north\s+korea\s+(?:fires?|launches?|tests?)\s+(?:ballistic\s+)?missile|icbm\s+(?:test|launch)|tanker\s+seiz(?:ed|ure)|friendly\s+fire|fighter\s+jet\s+downed|electronic\s+warfare\s+into\s+joint\s+ops|military\s+drills?\s+near|border\s+skirmish|line\s+of\s+control\s+(?:fire|clash|violation)|warships?\s+transit\s+taiwan\s+strait)\b/i;

// ── Theater Matching (Whole-Word, Scored, Geographically Verified) ───────────

export function matchConflictTheater(title = "", summary = "", lat = null, lon = null, countryCode = "") {
  const titleStr = String(title || "");
  const summaryStr = String(summary || "");
  const combined = `${titleStr} ${summaryStr}`;
  const cc = String(countryCode || "").trim().toUpperCase();

  const isUsGeorgia =
    cc === "US" ||
    cc === "USA" ||
    US_GEORGIA_CONTEXT_RE.test(combined) ||
    (Number.isFinite(lat) && Number.isFinite(lon) && lon < -60 && lat > 24 && lat < 49);

  const scores = new Map();
  const addScore = (id, pts) => {
    scores.set(id, (scores.get(id) || 0) + pts);
  };

  for (const { theater, keywordRes } of COMPILED_THEATERS) {
    if (theater.id === "south-caucasus" && isUsGeorgia) continue;
    for (const { re } of keywordRes) {
      if (re.test(titleStr)) {
        addScore(theater.id, 10);
      } else if (summaryStr && re.test(summaryStr)) {
        addScore(theater.id, 3);
      }
    }
  }

  for (const rule of CONTEXTUAL_THEATER_RULES) {
    if (rule.re.test(titleStr)) {
      addScore(rule.theaterId, rule.weight);
    } else if (summaryStr && rule.re.test(summaryStr)) {
      addScore(rule.theaterId, Math.ceil(rule.weight * 0.35));
    }
  }

  // Rank candidates and enforce geographic sanity when real coordinates are available
  const ranked = [...scores.entries()]
    .map(([id, score]) => ({ theater: THEATER_BY_ID.get(id), score }))
    .filter((entry) => entry.theater && entry.score > 0)
    .sort((a, b) => b.score - a.score);

  for (const cand of ranked) {
    const t = cand.theater;
    // Reject weak summary-only matches when coordinates clearly belong to a distant continent
    if (Number.isFinite(lat) && Number.isFinite(lon) && isValidRealCoord(lat, lon)) {
      const distKm = haversineKm({ lat, lon }, { lat: t.lat, lon: t.lon });
      const inside = pointInPolygon(lat, lon, t.polygon);
      // Max reasonable strike/operational radius from theater center (covers Riyadh->Yemen ~1100km, Ust-Luga->Ukraine ~1350km)
      const maxKm = cand.score >= 10 ? 2200 : 1200;
      if (!inside && distKm > maxKm) continue;
    }
    // Require either a title match (>= 8) or multiple corroborating summary signals (>= 6)
    if (cand.score >= 6) return t;
  }

  // Tight geographic fallback ONLY inside active war / armed_conflict polygons (never 850km circles over peaceful neighbors!)
  if (Number.isFinite(lat) && Number.isFinite(lon) && isValidRealCoord(lat, lon)) {
    for (const t of CONFLICT_THEATERS) {
      if (t.category !== "war" && t.category !== "armed_conflict") continue;
      if (pointInPolygon(lat, lon, t.polygon)) return t;
    }
    let best = null;
    let bestKm = 220;
    for (const t of CONFLICT_THEATERS) {
      if (t.category !== "war" && t.category !== "armed_conflict") continue;
      const km = haversineKm({ lat, lon }, { lat: t.lat, lon: t.lon });
      if (km < bestKm) {
        bestKm = km;
        best = t;
      }
    }
    return best;
  }

  return null;
}

// ── Event Sub-Kind Classifier (Only called AFTER armed-conflict verification!) ─

export function classifyKineticKind(title = "", summary = "") {
  const t = String(title || "");
  const s = `${t} ${summary || ""}`;
  if (
    /\b(airstrike|airstrikes|air\s+strike|missile|ballistic|rocket|drone|uav|shahed|bombard|jet\s+downed|fighter\s+jet|glide\s+bomb|hypersonic|air\s+defen[cs]e|air-raid|projectile|overnight\s+[\w\s]{0,16}strike|(?:russian|ukrainian|israeli|houthi)\s+strike|russians?\s+strike|russia\s+strikes)\b/i.test(
      t,
    )
  ) {
    return { kind: "strike", label: "Air / Missile / Drone Strike", severity: "critical" };
  }
  if (
    /\b(red\s+sea|anti-ship|warship|naval|tanker\s+(?:attack|seiz|struck)|maritime\s+strike|coast\s+guard|port\s+in|ust-luga|seafarers|bab\s+el-mandeb|hormuz)\b/i.test(
      t,
    )
  ) {
    return { kind: "maritime", label: "Maritime / Naval Combat", severity: "critical" };
  }
  if (
    /\b(boko\s+haram|iswap|al-shabaab|jnim|m23|insurgent|militant|militia|gunmen|school\s+raid|abduct|ambush|suicide\s+bomb|car\s+bomb|car\s+explosion|ied)\b/i.test(
      t,
    )
  ) {
    return { kind: "insurgency", label: "Insurgent / Militant Attack", severity: "critical" };
  }
  if (
    /\b(shelling|artillery|frontline|front\s+line|combat|ground\s+offensive|military\s+offensive|counteroffensive|occupy|capture|soldiers|troops|rebel|siege|gunbattle|firefight|clashes|campaign\s+assessment|attack\s+on|attacked|russians?\s+attack|russians?\s+kill|houthi\s+attacks?|houthis?\s+hit|attack\s+houthis|russian\s+attack)\b/i.test(
      t,
    )
  ) {
    return { kind: "ground", label: "Ground Combat / Armed Attack", severity: "critical" };
  }
  if (/\b(electronic\s+warfare|jamming|spoofing|starlink\s+found\s+in\s+iranian\s+military)\b/i.test(t)) {
    return { kind: "cyber", label: "Military EW / Comms", severity: "elevated" };
  }
  if (/\b(median\s+line|drills?|deterrence|warplanes|standoff|friendly\s+fire)\b/i.test(s)) {
    return { kind: "military_posture", label: "Military Posture / Flashpoint", severity: "elevated" };
  }
  return { kind: "ceasefire_ops", label: "Armed Conflict Operations", severity: "elevated" };
}

// ── Main Multi-Stage RSS / News Dispatch Classifier ───────────────────────────

export function classifyConflictDispatch({
  title = "",
  summary = "",
  url = "",
  publisher = "",
  lat = null,
  lon = null,
} = {}) {
  const cleanTitle = String(title || "").trim();
  const cleanSummary = String(summary || "").trim();
  const cleanUrl = String(url || "").trim();
  const cleanPub = String(publisher || "").trim();
  const urlSlug = extractUrlSlugText(cleanUrl);

  if (!cleanTitle) {
    return { verdict: "non_conflict", reason: "empty_title" };
  }

  // 0. Always reject multi-country roundups & domestic electoral/term-limit political framing before kinetic check
  if (/\bworld\s+news\s+in\s+brief\b/i.test(cleanTitle)) {
    return { verdict: "non_conflict", reason: "multi_topic_roundup" };
  }
  if (
    /\b(seeks?\s+(?:a\s+)?(?:second|third|fourth)\s+term|re-?election\s+bid|draws?\s+scrutiny|election\s+win|wins?\s+election)\b/i.test(
      cleanTitle,
    )
  ) {
    return { verdict: "non_conflict", reason: "domestic_election_framing" };
  }

  // 1. Check for unambiguous kinetic warfare headline FIRST (so e.g. "Missile hits Kyiv shopping centre"
  //    or "Drone attack on Ukrainian snack plant" isn't accidentally dropped by soft political terms)
  const hasStrongKineticTitle = STRONG_KINETIC_TITLE_RE.test(cleanTitle);

  // 2. Hard Non-Conflict Exclusions (crime, consumer/postal, sports, books, holidays, archaeology,
  //    metaphorical wars/strikes, defense procurement, podcasts)
  if (HARD_NON_CONFLICT_RE.test(cleanTitle) || HARD_NON_CONFLICT_RE.test(urlSlug)) {
    if (!hasStrongKineticTitle) {
      return { verdict: "non_conflict", reason: "hard_non_conflict_exclusion" };
    }
  }

  // 3. Internal Civil Unrest / Protests / Riots / Political Turmoil (HEAVILY SEPARATED from wars!)
  const isCivilUnrestTitle = CIVIL_UNREST_RE.test(cleanTitle);
  if (isCivilUnrestTitle && !hasStrongKineticTitle) {
    // Still drop purely trivial local protests/strikes unless tied to notable geopolitical/national turmoil
    const mentionsNation = extractMentionedNations(cleanTitle, 3);
    const hasMajorUnrestSignal =
      /\b(deadliest\s+riots|riots|rioters|civil\s+unrest|political\s+unrest|mass\s+protest|protest\s+on|rally|demonstrat|tear\s+gas|crackdown|extremists?\s+set\s+(?:on\s+)?fire|church\s+set\s+on\s+fire|turmoil)\b/i.test(
        cleanTitle,
      );
    if (!hasMajorUnrestSignal) {
      return { verdict: "non_conflict", reason: "minor_domestic_dispute" };
    }
    return {
      verdict: "civil_unrest",
      reason: "internal_unrest_or_protest",
      eventCategory: "civil_unrest",
      conflictKind: "civil_unrest",
      label: "Civil Unrest / Protest (Non-War)",
      severity: "normal",
      theater: null,
      nations: mentionsNation.map((n) => ({
        iso: n.iso,
        name: n.name,
        role: "mentioned",
        detail: "Domestic Civil Unrest / Political Turmoil (Non-War)",
        lat: n.lat,
        lon: n.lon,
      })),
    };
  }

  // 4. Political debates, elections, parliamentary votes, op-eds, retrospectives, rhetoric
  if (POLITICAL_DEBATE_RE.test(cleanTitle) && !hasStrongKineticTitle) {
    return { verdict: "non_conflict", reason: "political_debate_or_commentary" };
  }

  // 5. Commentary / defense-business feeds must have an explicit active kinetic event in the title
  if (COMMENTARY_OR_TRADE_PUBLISHERS_RE.test(cleanPub) && !hasStrongKineticTitle) {
    const isFlashpointMilitary = FLASHPOINT_MILITARY_RE.test(cleanTitle);
    if (!isFlashpointMilitary) {
      return { verdict: "non_conflict", reason: "commentary_or_procurement" };
    }
  }

  // 6. Match theater using title-weighted, whole-word, geographically sanity-checked matching
  const theater = matchConflictTheater(cleanTitle, cleanSummary, lat, lon);

  // 7. Flashpoint military activity (non-war military posture / drills / standoff)
  const isFlashpointMilitary = FLASHPOINT_MILITARY_RE.test(cleanTitle);
  if (
    isFlashpointMilitary &&
    !hasStrongKineticTitle &&
    theater &&
    theater.category === "flashpoint"
  ) {
    const kindMeta = classifyKineticKind(cleanTitle, cleanSummary);
    return {
      verdict: "armed_conflict",
      eventCategory: "flashpoint_activity",
      conflictKind: kindMeta.kind === "ceasefire_ops" ? "military_posture" : kindMeta.kind,
      label: kindMeta.label,
      severity: "elevated",
      theater,
      isKinetic: false,
      verificationBasis: "Flashpoint Military Activity (No Open War)",
    };
  }

  // 8. Positive Armed-Conflict Verification Gate (TITLE-ANCHORED!)
  if (hasStrongKineticTitle) {
    const kindMeta = classifyKineticKind(cleanTitle, cleanSummary);
    const isFlashpoint = theater?.category === "flashpoint";
    return {
      verdict: "armed_conflict",
      eventCategory: isFlashpoint ? "flashpoint_activity" : "armed_conflict",
      conflictKind: kindMeta.kind,
      label: kindMeta.label,
      severity: isFlashpoint ? "elevated" : kindMeta.severity,
      theater,
      isKinetic: true,
      verificationBasis: theater
        ? `Verified Kinetic Dispatch · ${theater.shortName}`
        : "Verified Kinetic Security Dispatch (Unassigned Zone)",
    };
  }

  // 9. Theater-anchored active conflict operational reporting (e.g. ceasefire violations, rebel warnings,
  //    active war briefings ONLY when matched to a curated active war or insurgency theater!)
  if (
    theater &&
    (theater.category === "war" || theater.category === "armed_conflict") &&
    THEATER_ANCHORED_CONFLICT_RE.test(cleanTitle)
  ) {
    const kindMeta = classifyKineticKind(cleanTitle, cleanSummary);
    return {
      verdict: "armed_conflict",
      eventCategory: "armed_conflict",
      conflictKind: kindMeta.kind,
      label: kindMeta.label,
      severity: kindMeta.severity,
      theater,
      isKinetic: kindMeta.kind === "strike" || kindMeta.kind === "ground" || kindMeta.kind === "maritime" || kindMeta.kind === "insurgency",
      verificationBasis: `Verified Theater Dispatch · ${theater.shortName}`,
    };
  }

  return { verdict: "non_conflict", reason: "no_verified_armed_conflict_signal" };
}

// ── GDELT 2.0 Strict Multi-Layer Gatekeeper ───────────────────────────────────

// Strict CAMEO event-code allowlist:
// - DROPS all 17x (administrative fines, bans, arrests, deportations, court orders)
// - DROPS 151 (police alert), 180/181/182 (street/domestic crime & assault)
// - ALLOWS only verified kinetic warfare / bombing / aerial / artillery / ceasefire / military mobilization codes
const GDELT_STRICT_KINETIC_CODES = Object.freeze({
  "183": { kind: "strike", label: "Bombing / Explosive Attack", severity: "critical", strictMilitary: false },
  "1831": { kind: "strike", label: "Suicide Bombing", severity: "critical", strictMilitary: false },
  "1832": { kind: "strike", label: "Vehicle / Car Bombing", severity: "critical", strictMilitary: false },
  "1833": { kind: "strike", label: "Roadside Bomb / IED", severity: "critical", strictMilitary: false },
  "1834": { kind: "strike", label: "Location Bombing", severity: "critical", strictMilitary: false },
  "193": { kind: "ground", label: "Small Arms Combat", severity: "critical", strictMilitary: true },
  "194": { kind: "ground", label: "Artillery / Tank Combat", severity: "critical", strictMilitary: false },
  "195": { kind: "strike", label: "Aerial / Missile Weapons", severity: "critical", strictMilitary: false },
  "1951": { kind: "strike", label: "Precision-Guided Strike", severity: "critical", strictMilitary: false },
  "1952": { kind: "strike", label: "Drone / UAV Strike", severity: "critical", strictMilitary: false },
  "196": { kind: "ground", label: "Ceasefire Violation", severity: "critical", strictMilitary: false },
  "202": { kind: "strike", label: "Mass Killings / Atrocity", severity: "critical", strictMilitary: true },
  "203": { kind: "strike", label: "Ethnic Cleansing", severity: "critical", strictMilitary: true },
  "204": { kind: "strike", label: "WMD / Heavy Weapons Use", severity: "critical", strictMilitary: true },
});

// Gated military force codes: ONLY accepted with explicit military/insurgent actor types AND kinetic URL evidence
const GDELT_GATED_MILITARY_CODES = Object.freeze({
  "152": { kind: "military_posture", label: "Military Alert Increase", severity: "elevated", strictMilitary: true },
  "153": { kind: "military_posture", label: "Armed Forces Mobilization", severity: "elevated", strictMilitary: true },
  "154": { kind: "military_posture", label: "Military Force Mobilization", severity: "elevated", strictMilitary: true },
  "190": { kind: "ground", label: "Conventional Military Force", severity: "critical", strictMilitary: true },
  "191": { kind: "maritime", label: "Military Blockade", severity: "critical", strictMilitary: true },
  "192": { kind: "ground", label: "Military Territorial Occupation", severity: "critical", strictMilitary: true },
});

const MILITARY_ACTOR_TYPES = new Set(["MIL", "REB", "INS", "UAF", "SEP"]);
const NON_MILITARY_DOMESTIC_ACTOR_TYPES = new Set([
  "COP", // Police
  "JUD", // Judiciary / Courts / Magistrates
  "BUS", // Business / Industry
  "MED", // Media / Press
  "LAB", // Labor Unions
  "EDU", // Education / Schools
  "HLH", // Health / Medical
  "CRM", // Ordinary Criminals
  "ENV", // Environmental
  "MNC", // Multinational Corporations
  "LEG", // Legislature / Parliament
  "OPP", // Political Opposition
]);

const DOMESTIC_ACTOR_NAME_RE =
  /\b(police|deputies|sheriff|magistrate|judge|court|supreme\s+court|superior\s+court|attorney|lawyer|prosecutor|prison|jail|media|journalist|business|industry|company|union|teacher|student|hospital|neighborhood|bar|restaurant|shop|store|supermarket|tesco|royal\s+mail|post\s+office|politician|senator|congressman|lawmaker|mayor|governor)\b/i;

// FIPS-10-4 (used by GDELT ActionGeo_CountryCode) -> ISO2 mapping for key countries
const FIPS_TO_ISO2 = Object.freeze({
  UP: "UA",
  RS: "RU",
  BO: "BY",
  IS: "IL",
  GZ: "PS",
  WE: "PS",
  LE: "LB",
  SY: "SY",
  IR: "IR",
  IZ: "IQ",
  YM: "YE",
  SA: "SA",
  AE: "AE",
  QA: "QA",
  BA: "BH",
  EG: "EG",
  JO: "JO",
  TU: "TR",
  US: "US",
  CA: "CA",
  UK: "GB",
  FR: "FR",
  GM: "DE",
  IT: "IT",
  GR: "GR",
  NL: "NL",
  PL: "PL",
  SW: "SE",
  DA: "DK",
  NO: "NO",
  FI: "FI",
  EZ: "CZ",
  SP: "ES",
  BE: "BE",
  SU: "SD",
  OD: "SS",
  BM: "MM",
  CH: "CN",
  TW: "TW",
  RP: "PH",
  VM: "VN",
  JA: "JP",
  KN: "KP",
  KS: "KR",
  IN: "IN",
  PK: "PK",
  AF: "AF",
  CG: "CD",
  RW: "RW",
  BY: "BI",
  UG: "UG",
  SF: "ZA",
  TZ: "TZ",
  MI: "MW",
  ML: "ML",
  UV: "BF",
  NG: "NE",
  NI: "NG",
  CD: "TD",
  CM: "CM",
  SO: "SO",
  ET: "ET",
  KE: "KE",
  LY: "LY",
  HA: "HT",
  MX: "MX",
  CO: "CO",
  VE: "VE",
  EC: "EC",
  AJ: "AZ",
  AM: "AM",
  GG: "GE",
  RI: "RS",
  TH: "TH",
  CB: "KH",
  MZ: "MZ",
  AS: "AU",
});

export function extractUrlSlugText(rawUrl = "") {
  if (!rawUrl) return "";
  try {
    const u = new URL(rawUrl);
    const decoded = decodeURIComponent(u.pathname || "");
    return decoded
      .replace(/\.(html?|php|aspx?|cms|jsp)$/i, "")
      .replace(/[_/+-]+/g, " ")
      .replace(/\b\d{4,}\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return "";
  }
}

function getHostname(rawUrl = "") {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function collectActorTypes(cols, startIdx, actorCode) {
  const types = new Set();
  for (let i = startIdx; i < startIdx + 3; i++) {
    const v = String(cols[i] || "").trim().toUpperCase();
    if (v) types.add(v);
  }
  const code = String(actorCode || "").trim().toUpperCase();
  if (code.length >= 6) {
    for (let off = 3; off + 3 <= code.length; off += 3) {
      types.add(code.slice(off, off + 3));
    }
  }
  return types;
}

// Strict active kinetic warfare terms required in GDELT URL slugs (NEVER bare "war", "army", "military", "troops", or "explosion"!)
const GDELT_URL_KINETIC_RE =
  /\b(airstrike|airstrikes|air\s+strike|air\s+strikes|missile\s+(?:attack|strike|strikes|barrage|hits?|fired|launch|launched)|ballistic\s+missile|cruise\s+missile|drone\s+(?:attack|attacks|strike|strikes|hits?|barrage)|shahed|kamikaze\s+drone|shelling|artillery|bombardment|frontline|ceasefire\s+(?:violat|collapse|broken|breach)|military\s+offensive|ground\s+offensive|counteroffensive|air\s+defen[cs]e|rocket\s+(?:attack|strike|barrage|fire)|warship\s+(?:attack|struck|hit|sunk)|anti-ship|idf\s+(?:strike|raid|offensive|airstrike)|hamas\s+(?:attack|strike|rocket|fighters?)|hezbollah\s+(?:attack|strike|rocket|drone|clashes?)|houthis?\s+(?:attack|missile|drone|strike|hit)|rsf\s+(?:attack|shelling|drone|strike|offensive|siege)|junta\s+airstrike|tatmadaw|m23\s+(?:rebels?|offensive|clashes?|attack)|boko\s+haram|iswap|al-shabaab|insurgent\s+(?:attack|ambush|raid|clash)|militia\s+(?:attack|clash|offensive)|armed\s+clashes?|heavy\s+fighting|gunbattle|firefight|battlefield|siege\s+of|suicide\s+bomb\w*|car\s+bomb|roadside\s+bomb|ied\s+(?:blast|attack)|killed\s+in\s+(?:strike|airstrike|shelling|bombing)|fighter\s+jet\s+(?:downed|shot\s+down|strikes?)|troops\s+(?:killed|clash|advance|occupy|capture|enter))\b/i;

export function evaluateGdeltRow(
  cols = [],
  {
    cleanTextFn = (s) => String(s || "").trim(),
    safeLinkFn = (s) => s || null,
    curatedActiveOnly = true,
  } = {},
) {
  if (!Array.isArray(cols) || cols.length < 61) return null;

  const eventCode = String(cols[26] || "").trim();
  const baseCode = String(cols[27] || "").trim();
  const quadClass = Number(cols[29]);
  const isRootEvent = Number(cols[25]);
  const goldstein = Number(cols[30]) || 0;
  const mentions = Number(cols[31]) || 1;
  const numSources = Number(cols[32]) || 1;
  const actionGeoType = Number(cols[51]) || 0;
  const lat = Number(cols[56]);
  const lon = Number(cols[57]);
  const actionCountryFips = String(cols[53] || "").trim().toUpperCase();

  // 1. Strict CAMEO sub-code gate (17x, 151, 180-182, 185, 186 dropped completely!)
  const strictMeta =
    GDELT_STRICT_KINETIC_CODES[eventCode] || GDELT_STRICT_KINETIC_CODES[baseCode] || null;
  const gatedMeta =
    !strictMeta
      ? GDELT_GATED_MILITARY_CODES[eventCode] || GDELT_GATED_MILITARY_CODES[baseCode] || null
      : null;
  const meta = strictMeta || gatedMeta;
  if (!meta) return null;

  // 2. Must be Material Conflict (QuadClass === 4) & lead/headline event (IsRootEvent === 1)
  if (quadClass !== 4) return null;
  if (isRootEvent !== 1) return null;
  const maxGoldstein = meta.kind === "military_posture" ? -4.0 : -5.0;
  if (goldstein > maxGoldstein) return null;

  // 3. Valid real coordinates + verifiable HTTPS source URL (never null/unverifiable!)
  if (!isValidRealCoord(lat, lon)) return null;
  const sourceUrl = safeLinkFn(cols[60] || "");
  if (!sourceUrl) return null;

  // 4. URL Domain & Path Sanity Gate (blocks tabloids, local crime, lifestyle, books, KentOnline, etc.)
  const host = getHostname(sourceUrl);
  if (!host || BLOCKED_GDELT_DOMAIN_RE.test(host) || BLOCKED_GDELT_URL_PATH_RE.test(sourceUrl)) {
    return null;
  }

  const slugText = extractUrlSlugText(sourceUrl);
  if (HARD_NON_CONFLICT_RE.test(slugText) || POLITICAL_DEBATE_RE.test(slugText) || CIVIL_UNREST_RE.test(slugText)) {
    return null;
  }

  // 5. Actor Type Hygiene (block police/courts/business/media/crime/political actors unless military-involved!)
  const actor1Types = collectActorTypes(cols, 12, cols[5]);
  const actor2Types = collectActorTypes(cols, 22, cols[15]);
  const allTypes = new Set([...actor1Types, ...actor2Types]);

  const hasMilitaryActor = [...allTypes].some((t) => MILITARY_ACTOR_TYPES.has(t));
  const hasDomesticActor = [...allTypes].some((t) => NON_MILITARY_DOMESTIC_ACTOR_TYPES.has(t));

  const actor1 = cleanTextFn(cols[6] || cols[5] || "", 42);
  const actor2 = cleanTextFn(cols[16] || cols[15] || "", 42);
  const place = cleanTextFn(cols[52] || "", 72);
  if (!place && !actor1) return null;

  if (DOMESTIC_ACTOR_NAME_RE.test(`${actor1} ${actor2}`) && !hasMilitaryActor) {
    return null;
  }
  if (hasDomesticActor && !hasMilitaryActor) {
    return null;
  }
  if (meta.strictMilitary && !hasMilitaryActor) {
    return null;
  }

  // 6. Theater match with geographic verification (using FIPS country code & exact lat/lon!)
  const actionIso2 = FIPS_TO_ISO2[actionCountryFips] || actionCountryFips;
  const theater = matchConflictTheater(
    `${slugText} ${place}`,
    `${actor1} ${actor2}`,
    lat,
    lon,
    actionIso2,
  );
  const inActiveWarZone = theater && (theater.category === "war" || theater.category === "armed_conflict");

  // 7. Positive kinetic verification in URL slug (MANDATORY — opaque hex/numeric URLs without kinetic slug text are rejected!)
  const hasKineticSlug = GDELT_URL_KINETIC_RE.test(slugText);
  if (!hasKineticSlug) {
    return null;
  }

  if (!inActiveWarZone) {
    // GDELT Quarantine: by default, NEVER let GDELT 2.0 NLP invent conflict pins outside curated active wars/insurgencies!
    if (curatedActiveOnly) return null;
    // Legacy/opt-in global mode still demands strict military actor + multi-source + kinetic slug
    if (!hasMilitaryActor) return null;
    if (numSources < 2 && mentions < 5) return null;
    if (meta.kind === "military_posture" && (!theater || theater.category !== "flashpoint")) {
      return null;
    }
  } else {
    // Inside curated active war/insurgency zone: require either military actor or multi-source corroboration
    if (!hasMilitaryActor && numSources < 2 && mentions < 4) {
      return null;
    }
  }

  // 8. Sovereign Nation Attribution:
  //    - Curated theater -> use theater's curated, verified involvedNations
  //    - Unmatched live GDELT event -> NEVER assign "belligerent" ("Combatant")! Use "mentioned" ("Reported Area")
  //      anchored strictly to ActionGeo country/place!
  let involvedNations;
  if (theater) {
    involvedNations = theater.involvedNations;
  } else {
    const actionNation = actionIso2 ? NATION_BY_CODE[actionIso2] : null;
    const fallbackNations = actionNation
      ? [actionNation]
      : extractMentionedNations(place, 2);
    involvedNations = fallbackNations.map((n) => ({
      iso: n.iso,
      name: n.name,
      role: "mentioned",
      detail: "Reported Location (Live GDELT OSINT — Unverified State Role)",
      lat: n.lat,
      lon: n.lon,
    }));
  }

  const geoPrecision =
    actionGeoType === 1
      ? "country_centroid"
      : actionGeoType >= 2 && actionGeoType <= 5
        ? "exact_site"
        : "theater_area";

  const score =
    (inActiveWarZone ? 45 : theater ? 25 : 0) +
    (strictMeta ? 30 : 18) +
    (hasMilitaryActor ? 16 : 0) +
    (hasKineticSlug ? 14 : 0) +
    Math.min(20, numSources * 6 + mentions * 2) +
    Math.abs(Math.min(0, goldstein)) * 2;

  return {
    id: `gdelt:${cols[0]}`,
    eventCode,
    baseCode,
    rootCode: Number(cols[28]) || 0,
    meta,
    eventCategory: theater?.category === "flashpoint" ? "flashpoint_activity" : "armed_conflict",
    conflictDomain: theater?.conflictDomain || "emerging_crisis",
    verificationTier: numSources >= 2 ? "multi_wire" : "single_wire",
    corroboratingSources: Math.max(1, numSources),
    attributionSource: theater ? "curated" : "live_osint",
    geoPrecision,
    lat: Number(lat.toFixed(5)),
    lon: Number(lon.toFixed(5)),
    place: place || theater?.name || "Verified Conflict Zone",
    actor1,
    actor2,
    mentions,
    numSources,
    goldstein,
    url: sourceUrl,
    theater,
    involvedNations,
    score,
    classifierVersion: CONFLICT_CLASSIFIER_VERSION,
  };
}

// ── Authoritative Conflict Registries (Wikipedia UCDP/ACLED, UCDP GED, ReliefWeb) ─

function cleanWikiTableCell(raw = "") {
  const cut = String(raw || "").split(/\n?\|\}|\n?\{\||\n==+/)[0];
  return cut
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<ref[^>]*\/>/gi, "")
    .replace(/\{\{nts\|([^}|]+)[^}]*\}\}/gi, (_, num) => {
      const digits = num.replace(/,/g, "").trim();
      const parsed = Number(digits);
      return Number.isFinite(parsed) && parsed >= 1000
        ? parsed.toLocaleString("en-US")
        : num;
    })
    .replace(/\{\{flag(?:icon|country)?\|([^}|]+)[^}]*\}\}/gi, "$1")
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/['*]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseWikiOngoingConflicts(wikitext = "") {
  const text = String(wikitext || "");
  const wikiStatsByTheater = {};
  const wikiRegistryByIso = {};
  let totalConflictsCount = 0;
  if (!text) return { wikiStatsByTheater, wikiRegistryByIso, totalConflictsCount };

  const headerYears = [...text.matchAll(/!\s*Fatalities\s+in\s+(20\d{2})/gi)].map((m) => m[1]);
  const prevYearLabel = headerYears[0] || "Prev Yr";
  const currYearLabel = headerYears[1] || "Current Yr";
  const sourceUrl = "https://en.wikipedia.org/wiki/List_of_ongoing_armed_conflicts";

  // Split by severity headings so every ongoing conflict gets its exact UCDP/ACLED fatality tier
  const sectionRe = /^===\s*([^=\n]+?)\s*===/gm;
  const sections = [];
  let match;
  while ((match = sectionRe.exec(text)) !== null) {
    sections.push({ heading: match[1].trim(), start: match.index + match[0].length });
  }
  const chunks = sections.length
    ? sections.map((sec, idx) => ({
        heading: sec.heading,
        body: text.slice(sec.start, idx + 1 < sections.length ? sections[idx + 1].start : text.length),
      }))
    : [{ heading: "Ongoing armed conflicts", body: text }];

  const inferTier = (heading = "") => {
    const h = heading.toLowerCase();
    if (/major\s+war/.test(h)) return "major_war";
    if (/minor\s+war|^wars?\b/.test(h)) return "war";
    if (/conflict/.test(h)) return "minor_conflict";
    if (/skirmish|clash/.test(h)) return "skirmish";
    return "ongoing";
  };

  for (const chunk of chunks) {
    if (/deaths\s+by\s+country|see\s+also|references|notes/i.test(chunk.heading)) continue;
    const severityTier = inferTier(chunk.heading);
    const rows = chunk.body.split(/\n\|-\s*\n/);
    for (const row of rows) {
      const cols = row.split(/\n\|(?![-}])/);
      if (cols.length < 7) continue;
      const titleCell = cleanWikiTableCell(cols[1]);
      if (!titleCell || titleCell.length < 4) continue;
      const locationCell = cleanWikiTableCell(cols[3]);
      const cumulative = cleanWikiTableCell(cols[4]).replace(/^[^0-9]+/, "").slice(0, 36);
      const prevYr = cleanWikiTableCell(cols[5]).replace(/^[^0-9]+/, "").slice(0, 28);
      const currYr = cleanWikiTableCell(cols[6]).replace(/^[^0-9]+/, "").slice(0, 28);
      totalConflictsCount++;

      const entry = {
        conflictTitle: titleCell.slice(0, 72),
        severityTier,
        location: locationCell.slice(0, 80),
        cumulative: cumulative || null,
        prevYearFatalities: prevYr || null,
        recentFatalities: currYr || prevYr || null,
        prevYearLabel,
        currYearLabel,
        sourceUrl,
      };

      const matched = CONFLICT_THEATERS.find((t) => t.wikiMatchRe?.test(titleCell));
      if (matched && !wikiStatsByTheater[matched.id]) {
        wikiStatsByTheater[matched.id] = entry;
      }

      // Register every sovereign state named in the conflict's location/title into the live allowlist
      const nations = extractMentionedNations(`${locationCell} ${titleCell}`, 6);
      for (const n of nations) {
        if (!wikiRegistryByIso[n.iso]) {
          wikiRegistryByIso[n.iso] = entry;
        }
      }
    }
  }

  return { wikiStatsByTheater, wikiRegistryByIso, totalConflictsCount };
}

export function parseUcdpEventsPayload(json = {}, { maxEvents = 35 } = {}) {
  const rows = Array.isArray(json?.Result) ? json.Result : [];
  const out = [];
  for (const r of rows) {
    const lat = Number(r?.latitude);
    const lon = Number(r?.longitude);
    if (!isValidRealCoord(lat, lon)) continue;
    const title = String(r?.conflict_name || r?.dyad_name || "UCDP Armed Conflict Event").trim();
    const place = String(r?.where_description || r?.adm_2 || r?.adm_1 || r?.country || "").trim();
    const country = String(r?.country || "").trim();
    const deaths = Number(r?.best || r?.high || 0) || 0;
    const dateMs = Date.parse(r?.date_end || r?.date_start || "");
    const theater = matchConflictTheater(`${title} ${place} ${country}`, "", lat, lon);
    const nations = theater
      ? theater.involvedNations
      : extractMentionedNations(`${country} ${place}`, 2).map((n) => ({
          iso: n.iso,
          name: n.name,
          role: "mentioned",
          detail: "UCDP GED Verified Event Location",
          lat: n.lat,
          lon: n.lon,
        }));
    const geoPrecCode = Number(r?.where_prec || 6);
    const geoPrecision = geoPrecCode <= 3 ? "exact_site" : geoPrecCode <= 5 ? "theater_area" : "country_centroid";

    out.push(
      normalizeConflictEvent(
        {
          id: `ucdp:${r.id || r.relid || out.length}`,
          type: "conflict-event",
          conflictKind: r?.type_of_violence === 3 ? "insurgency" : "ground",
          subType: `UCDP GED · ${r?.side_a || "State"} vs ${r?.side_b || "Armed Group"}`,
          verificationBasis: `UCDP Georeferenced Event Dataset · ${deaths > 0 ? `${deaths} est. fatalities` : "Verified Incident"}`,
          verificationTier: "registry_verified",
          corroboratingSources: 2,
          attributionSource: "registry",
          registryVerified: true,
          geoPrecision,
          theaterId: theater?.id || null,
          theaterName: theater?.shortName || country || "UCDP Registry",
          involvedNations: nations,
          name: place || country || title,
          shortName: (place || country || title).slice(0, 22),
          headline: `${title}${place ? ` — ${place}` : ""}${deaths > 0 ? ` (${deaths} fatalities)` : ""}`,
          summary: String(r?.source_headline || r?.source_article || `UCDP verified armed-violence event in ${place || country}.`).slice(0, 240),
          lat: Number(lat.toFixed(5)),
          lon: Number(lon.toFixed(5)),
          severity: deaths >= 10 || theater?.category === "war" ? "critical" : "elevated",
          publishedAt: Number.isFinite(dateMs) ? dateMs : Date.now(),
          url: "https://ucdp.uu.se/",
          provenance: "UCDP GED",
        },
        { theater },
      ),
    );
    if (out.length >= maxEvents) break;
  }
  return out;
}

export function parseReliefWebReportsPayload(json = {}, { maxEvents = 20 } = {}) {
  const rows = Array.isArray(json?.data) ? json.data : [];
  const out = [];
  for (const row of rows) {
    const f = row?.fields || {};
    const title = String(f.title || "").trim();
    const url = String(f.url || f.url_alias || "").trim() || null;
    const countryName = f.primary_country?.name || f.country?.[0]?.name || "";
    const summary = String(f.body || f.headline?.summary || "").slice(0, 240);
    const cls = classifyConflictDispatch({
      title,
      summary: `${countryName} ${summary}`,
      url: url || "",
      publisher: "UN OCHA ReliefWeb",
    });
    if (cls.verdict !== "armed_conflict") continue;
    const theater = cls.theater || null;
    const mentioned = extractMentionedNations(`${countryName} ${title}`, 2);
    const primaryNation = mentioned[0] || null;
    const lat = theater?.lat ?? primaryNation?.lat ?? null;
    const lon = theater?.lon ?? primaryNation?.lon ?? null;
    if (!isValidRealCoord(lat, lon)) continue;
    const dateMs = Date.parse(f.date?.created || f.date?.original || "");
    out.push(
      normalizeConflictEvent(
        {
          id: `rw:${row.id || out.length}`,
          type: "conflict-event",
          conflictKind: cls.conflictKind,
          subType: `UN OCHA ReliefWeb · ${cls.label}`,
          verificationBasis: `UN OCHA ReliefWeb Verified Situation Report`,
          verificationTier: "registry_verified",
          corroboratingSources: 2,
          attributionSource: theater ? "curated" : "registry",
          registryVerified: true,
          geoPrecision: theater ? "theater_area" : "country_centroid",
          theaterId: theater?.id || null,
          theaterName: theater?.shortName || primaryNation?.name || countryName || null,
          involvedNations: theater
            ? theater.involvedNations
            : mentioned.map((n) => ({
                iso: n.iso,
                name: n.name,
                role: "mentioned",
                detail: "UN OCHA ReliefWeb Reported Area",
                lat: n.lat,
                lon: n.lon,
              })),
          name: theater ? `${theater.shortName} · ${cls.label}` : primaryNation?.name || countryName,
          shortName: (theater?.shortName || primaryNation?.name || countryName || "ReliefWeb").slice(0, 22),
          headline: title,
          summary: summary || `UN OCHA ReliefWeb verified conflict briefing (${countryName || "Regional"}).`,
          lat: Number(lat.toFixed(5)),
          lon: Number(lon.toFixed(5)),
          severity: cls.severity,
          publishedAt: Number.isFinite(dateMs) ? dateMs : Date.now(),
          url,
          provenance: "UN OCHA ReliefWeb",
        },
        { theater },
      ),
    );
    if (out.length >= maxEvents) break;
  }
  return out;
}

// ── Multi-Wire Publisher Domain Quorum for Unmatched Global Kinetic Reports ───

export function extractPublisherDomain(rawUrl = "", fallbackPublisher = "") {
  if (rawUrl) {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
      if (host && host !== "news.google.com") {
        const parts = host.split(".");
        return parts.length >= 2 ? parts.slice(-2).join(".") : host;
      }
    } catch {
      // fall through
    }
  }
  return String(fallbackPublisher || "unknown")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function incidentTokens(text = "") {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3),
  );
}

function jaccardSimilarity(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

// Clusters unmatched verified-kinetic RSS candidates by (countryIso, incidentSimilarity)
// and ONLY promotes incidents that meet EITHER:
//   (a) Multi-Wire Quorum: >= 2 independent publisher domains covering the same incident
//   (b) Registry Corroboration: country ISO appears on the live UCDP/ACLED ongoing-conflicts registry
// Single-wire uncorroborated reports outside curated theaters & registries are dropped!
export function clusterUnmatchedKineticEvents(candidates = [], wikiRegistryByIso = {}) {
  const clusters = [];
  for (const cand of candidates) {
    if (!cand?.event || !cand?.primaryNation?.iso) continue;
    const iso = cand.primaryNation.iso;
    const domain = extractPublisherDomain(cand.event.url, cand.event.provenance);
    const tokens = incidentTokens(cand.event.headline || cand.event.name);
    let matchedCluster = null;
    for (const cl of clusters) {
      if (cl.iso !== iso) continue;
      if (jaccardSimilarity(cl.tokens, tokens) >= 0.25) {
        matchedCluster = cl;
        break;
      }
    }
    if (matchedCluster) {
      matchedCluster.domains.add(domain);
      matchedCluster.publishers.add(cand.event.provenance || domain);
      matchedCluster.items.push(cand);
      for (const t of tokens) matchedCluster.tokens.add(t);
    } else {
      clusters.push({
        iso,
        tokens,
        domains: new Set([domain]),
        publishers: new Set([cand.event.provenance || domain]),
        items: [cand],
      });
    }
  }

  const promoted = [];
  let droppedSingleWireCount = 0;

  for (const cl of clusters) {
    const regEntry = wikiRegistryByIso?.[cl.iso] || null;
    const domainCount = cl.domains.size;
    if (domainCount >= 2 || regEntry) {
      const tier = regEntry ? "registry_verified" : "multi_wire";
      const basisSuffix = regEntry
        ? `Registry Verified (${regEntry.conflictTitle})`
        : `Corroborated across ${domainCount} independent publishers`;
      for (const item of cl.items) {
        const enriched = normalizeConflictEvent({
          ...item.event,
          verificationTier: tier,
          corroboratingSources: Math.max(domainCount, regEntry ? 2 : 1),
          registryVerified: Boolean(regEntry),
          verificationBasis: `${basisSuffix}${item.event.provenance ? ` · ${item.event.provenance}` : ""}`,
        });
        promoted.push({ ...item, event: enriched, registryEntry: regEntry });
      }
    } else {
      droppedSingleWireCount += cl.items.length;
    }
  }

  return { promoted, droppedSingleWireCount };
}

// ── Multi-Source Incident Deduplication & Story Merging ───────────────────────
// Collapses duplicate wire reports covering the exact same incident (e.g. 6 outlets reporting the
// Riyadh Kingdom Tower Houthi strike or 4 outlets reporting a Kyiv car bomb) into ONE crisp pin
// carrying corroboratingSources count + relatedDispatches[] links!

const INCIDENT_ANCHOR_RES = [
  /kingdom\s+tower/i,
  /car\s+(?:bomb|explosion)/i,
  /helicopter/i,
  /southern\s+bridge/i,
  /shopping\s+cent(?:re|er)|epicentr/i,
  /humanitarian\s+guesthouse/i,
  /hamas\s+military\s+chief/i,
  /friendly\s+fire/i,
  /school\s+raid|abduct\s+students/i,
  /iskander|electronics\s+plant/i,
  /ust-luga/i,
  /furniture\s+factory/i,
];

function extractAnchorSignature(text = "") {
  const hits = [];
  for (let i = 0; i < INCIDENT_ANCHOR_RES.length; i++) {
    if (INCIDENT_ANCHOR_RES[i].test(text)) hits.push(i);
  }
  return hits;
}

function eventQualityScore(ev = {}) {
  let s = 0;
  if (ev.verificationTier === "registry_verified") s += 35;
  else if (ev.verificationTier === "multi_wire") s += 20;
  if (ev.geoPrecision === "exact_site") s += 18;
  else if (ev.geoPrecision === "theater_area") s += 8;
  if (ev.url) s += 6;
  if (ev.provenance && !/^global\s+wire$/i.test(ev.provenance)) s += 8;
  if (/^live:/i.test(ev.headline || "")) s -= 5;
  return s;
}

export function mergeCorroboratedConflictEvents(events = []) {
  const list = Array.isArray(events) ? events.filter(Boolean) : [];
  if (list.length <= 1) return { events: list, mergedDuplicateCount: 0 };

  const fortyEightHoursMs = 48 * 3_600_000;
  const clusters = [];

  for (const ev of list) {
    const tokens = incidentTokens(ev.headline || ev.name);
    const anchors = extractAnchorSignature(ev.headline || "");
    const evTs = Number(ev.publishedAt) || 0;
    const evPrimaryIso = ev.involvedNations?.[0]?.iso || "";

    let target = null;
    for (const cl of clusters) {
      if (cl.eventCategory !== ev.eventCategory) continue;
      const sameZone =
        (cl.theaterId && ev.theaterId && cl.theaterId === ev.theaterId) ||
        (!cl.theaterId && !ev.theaterId && cl.primaryIso && cl.primaryIso === evPrimaryIso);
      if (!sameZone) continue;
      if (evTs && cl.latestTs && Math.abs(evTs - cl.latestTs) > fortyEightHoursMs) continue;

      const sim = jaccardSimilarity(cl.tokens, tokens);
      const sharedAnchor = anchors.length > 0 && anchors.some((a) => cl.anchors.has(a));
      const samePin =
        Number.isFinite(ev.lat) &&
        Number.isFinite(ev.lon) &&
        Number.isFinite(cl.lat) &&
        Number.isFinite(cl.lon) &&
        haversineKm({ lat: ev.lat, lon: ev.lon }, { lat: cl.lat, lon: cl.lon }) <= 30;

      if (sim >= 0.28 || (sharedAnchor && (samePin || sim >= 0.14))) {
        target = cl;
        break;
      }
    }

    if (target) {
      target.items.push(ev);
      for (const t of tokens) target.tokens.add(t);
      for (const a of anchors) target.anchors.add(a);
      if (evTs > target.latestTs) target.latestTs = evTs;
    } else {
      clusters.push({
        eventCategory: ev.eventCategory,
        theaterId: ev.theaterId || null,
        primaryIso: evPrimaryIso,
        lat: ev.lat,
        lon: ev.lon,
        latestTs: evTs,
        tokens,
        anchors: new Set(anchors),
        items: [ev],
      });
    }
  }

  const merged = [];
  let mergedDuplicateCount = 0;

  for (const cl of clusters) {
    if (cl.items.length === 1) {
      merged.push(cl.items[0]);
      continue;
    }
    mergedDuplicateCount += cl.items.length - 1;
    // Choose highest-quality representative (preferring exact_site, registry_verified, direct wire over aggregator)
    const ranked = [...cl.items].sort(
      (a, b) => eventQualityScore(b) - eventQualityScore(a) || (b.publishedAt || 0) - (a.publishedAt || 0),
    );
    const primary = ranked[0];
    const bestGeo = ranked.find((x) => x.geoPrecision === "exact_site") || primary;
    const anyRegistry = ranked.some((x) => x.verificationTier === "registry_verified" || x.registryVerified);

    const domainSet = new Set();
    const pubSet = new Set();
    const relatedDispatches = [];
    const seenUrls = new Set();

    for (const item of ranked) {
      // Extract real publisher label even from "Headline - Reuters" Google News titles
      const trailingSource = String(item.headline || "").match(/\s-\s([A-Za-z0-9 .&']{2,28})$/)?.[1]?.trim();
      const pubLabel =
        item.provenance && !/^global\s+wire$/i.test(item.provenance)
          ? item.provenance
          : trailingSource || item.provenance || "OSINT";
      pubSet.add(pubLabel);
      domainSet.add(extractPublisherDomain(item.url, pubLabel));
      const uKey = item.url || item.headline;
      if (!seenUrls.has(uKey) && relatedDispatches.length < 6) {
        seenUrls.add(uKey);
        relatedDispatches.push({
          title: item.headline,
          publisher: pubLabel,
          url: item.url || null,
          publishedAt: item.publishedAt || null,
        });
      }
    }

    const sourceCount = Math.max(
      primary.corroboratingSources || 1,
      domainSet.size,
      pubSet.size,
    );
    const verificationTier = anyRegistry
      ? "registry_verified"
      : sourceCount >= 2
        ? "multi_wire"
        : primary.verificationTier;
    const pubPreview = [...pubSet].slice(0, 3).join(", ");

    merged.push({
      ...primary,
      lat: bestGeo.lat,
      lon: bestGeo.lon,
      geoPrecision: bestGeo.geoPrecision,
      name: bestGeo.geoPrecision === "exact_site" ? bestGeo.name : primary.name,
      shortName: bestGeo.geoPrecision === "exact_site" ? bestGeo.shortName : primary.shortName,
      publishedAt: Math.max(...ranked.map((x) => x.publishedAt || 0)),
      verificationTier,
      corroboratingSources: sourceCount,
      registryVerified: anyRegistry,
      verificationBasis:
        sourceCount >= 2
          ? `Corroborated across ${sourceCount} sources (${pubPreview})${primary.theaterName ? ` · ${primary.theaterName}` : ""}`
          : primary.verificationBasis,
      relatedDispatches,
    });
  }

  return { events: merged, mergedDuplicateCount };
}
