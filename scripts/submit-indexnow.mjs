import {
  submitIndexNow,
  indexNowKey,
  indexNowKeyPath,
} from "../server/journal/indexnow.js";

const origin = process.argv[2];
if (!origin || new URL(origin).origin !== origin)
  throw Error(
    "Usage: node scripts/submit-indexnow.mjs https://your-site.example",
  );
const proof = await fetch(origin + indexNowKeyPath, {
  signal: AbortSignal.timeout(10000),
});
if (!proof.ok || (await proof.text()).trim() !== indexNowKey)
  throw Error(
    "Deploy and verify the IndexNow ownership key before submission.",
  );
const sitemap = await fetch(origin + "/sitemap.xml", {
  signal: AbortSignal.timeout(10000),
});
if (!sitemap.ok) throw Error("Could not read the public sitemap.");
const urls = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
  (match) => match[1].replaceAll("&amp;", "&"),
);
console.log(await submitIndexNow(origin, urls));
