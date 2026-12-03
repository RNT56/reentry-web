// Match each repeated URL to the same occurrence in the translated references.
// Unique URLs remain associated correctly when the source list is reordered.
export function translatedSources(sources, translations = []) {
  const occurrences = new Map();
  return sources.map((source) => {
    const occurrence = occurrences.get(source.url) || 0;
    occurrences.set(source.url, occurrence + 1);
    return translations.filter((item) => item.url === source.url)[occurrence];
  });
}
