import { symbol, integer, fail } from "../platform/util.js";
import { publishedAssetFilter } from "../journal/assets.js";
import {
  articleTranslations,
  journalLanguage,
  localizeArticle,
} from "../journal/translations.js";
import { getWorldCountriesGeo } from "../globe/world-geo.js";
import {
  buildMapSpecFromGlobe,
  renderMiniMapSVG,
} from "../../src/domain/globe-minimap.js";

const parse = (value, fallback) => {
  try {
    return JSON.parse(value) ?? fallback;
  } catch {
    return fallback;
  }
};
const excerpt = (value, length = 180) =>
  String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, length);

/** Exact-listing, read-only projections. Drafts and published scenario snapshots never enter private lists. */
export function assetContextList(
  db,
  owner,
  asset,
  section,
  offset = 0,
  limit = 20,
  language = "en",
) {
  language = journalLanguage(language);
  const definitions = {
    journal: {
      from:
        "FROM articles a JOIN article_revisions r ON r.article_id=a.id AND r.revision=a.published_revision WHERE " +
        publishedAssetFilter +
        (language === "de"
          ? " AND EXISTS(SELECT 1 FROM journal_edition_translations t WHERE t.id=r.id AND json_extract(t.content, '$.de.title') IS NOT NULL)"
          : ""),
      fields:
        "r.id,a.slug,r.title,r.body,r.branches,r.sources,r.published_at,r.author,r.revision",
      order: "r.published_at DESC,a.slug",
      params: [asset, asset],
      view: (r) => {
        const article = localizeArticle(
          {
            title: r.title,
            body: r.body,
            sources: parse(r.sources, []),
            scenario: { branches: parse(r.branches, []) },
          },
          articleTranslations(db, r.id, true),
          language,
        );
        return {
          slug: r.slug,
          title: article.title,
          excerpt: excerpt(article.body),
          language,
          availableLanguages: article.availableLanguages,
          author: r.author,
          at: r.published_at,
          revision: r.revision,
        };
      },
    },
    research: {
      from: "FROM ai_jobs WHERE user_id=? AND symbol=? AND kind='research' AND status='completed'",
      fields: "id,result,finished_at,created_at",
      order: "created_at DESC,id",
      params: [owner, asset],
      view: (r) => {
        const result = parse(r.result, {});
        return {
          id: r.id,
          title: excerpt(result.summary || result.title || "Research brief"),
          at: r.finished_at || r.created_at,
        };
      },
    },
    scenarios: {
      from: "FROM scenario_sets WHERE user_id=? AND symbol=? AND json_array_length(branches)>0 AND id NOT IN (SELECT set_id FROM article_revisions)",
      fields: "id,title,branches,updated_at",
      order: "updated_at DESC,id",
      params: [owner, asset],
      view: (r) => ({
        id: r.id,
        title: r.title,
        branches: parse(r.branches, []).length,
        at: r.updated_at,
      }),
    },
  };
  if (!Object.hasOwn(definitions, section))
    throw fail("Unknown context section.", 404);
  integer(offset, 0, 100000);
  integer(limit, 1, 20);
  const q = definitions[section];
  const count = db.prepare("SELECT COUNT(*) AS n " + q.from).get(...q.params).n;
  const items = db
    .prepare(
      `SELECT ${q.fields} ${q.from} ORDER BY ${q.order} LIMIT ? OFFSET ?`,
    )
    .all(...q.params, limit, offset)
    .map(q.view);
  return {
    count,
    items,
    nextOffset: offset + items.length < count ? offset + items.length : null,
  };
}

function exposureContext(globe, owner, asset) {
  if (!globe?.getStockExposure) {
    return { count: 0, items: [], nextOffset: null, exposure: null };
  }
  const exp = globe.getStockExposure(asset, { userId: owner });
  if (!exp) return { count: 0, items: [], nextOffset: null, exposure: null };
  const geo = getWorldCountriesGeo();
  const mapSpec = buildMapSpecFromGlobe({
    nodes: exp.exposedNodeIds || [],
    markers: exp.origin
      ? [
          {
            lat: exp.origin.lat,
            lon: exp.origin.lon,
            label: exp.symbol,
            color: "#38bdf8",
            kind: "origin",
          },
        ]
      : [],
  });
  const arcs =
    exp.origin && Number.isFinite(exp.origin.lat) && Number.isFinite(exp.origin.lon)
      ? (exp.exposures || [])
          .filter((e) => Number.isFinite(e.lat) && Number.isFinite(e.lon))
          .slice(0, 6)
          .map((e) => ({
            fromLat: exp.origin.lat,
            fromLon: exp.origin.lon,
            toLat: e.lat,
            toLon: e.lon,
            color: e.direction === "tailwind" ? "#4ade80" : "#ff7849",
          }))
      : [];
  const minimapSvg = renderMiniMapSVG({
    countriesGeo: geo,
    ...mapSpec,
    arcs,
    width: 480,
    height: 210,
    showLabels: true,
    ariaLabel: `${exp.symbol} physical exposure map`,
  });
  const items = (exp.exposures || []).slice(0, 8).map((e) => ({
    id: e.id || e.name,
    title: e.name,
    status: e.status || "open",
    direction: e.direction || "headwind",
    region: e.region || "",
    reason: e.reason || "",
  }));
  return {
    count: items.length,
    items,
    nextOffset: null,
    exposure: {
      ...exp,
      minimapSvg,
    },
  };
}

export function assetContext(db, owner, asset, language = "en", { globe } = {}) {
  return {
    symbol: asset,
    ...Object.fromEntries(
      ["journal", "research", "scenarios"].map((section) => [
        section,
        assetContextList(db, owner, asset, section, 0, 1, language),
      ]),
    ),
    exposure: exposureContext(globe, owner, asset),
  };
}
export function registerAssetContextRoutes(app, { db, globe }) {
  const auth = { preHandler: app.requireUser };
  const languageFor = (req) =>
    journalLanguage(
      req.query?.lang ?? req.cookies?.["reentry-journal-language"],
    );
  app.get("/api/asset-context", auth, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return assetContext(
      db,
      req.auth.user_id,
      symbol(req.query.symbol),
      languageFor(req),
      { globe },
    );
  });
  app.get("/api/asset-context/:section", auth, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const asset = symbol(req.query.symbol);
    if (req.params.section === "exposure") {
      return {
        symbol: asset,
        language: languageFor(req),
        ...exposureContext(globe, req.auth.user_id, asset),
      };
    }
    return {
      symbol: asset,
      language: languageFor(req),
      ...assetContextList(
        db,
        req.auth.user_id,
        asset,
        req.params.section,
        integer(Number(req.query.offset || 0), 0, 100000),
        20,
        languageFor(req),
      ),
    };
  });
}
