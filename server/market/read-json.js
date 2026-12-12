/** Bound upstream data before parsing, including chunked responses. */
export async function readMarketText(response, limit = 4 * 1024 * 1024) {
  const length = Number(response.headers?.get("content-length"));
  if (length > limit) {
    await response.body?.cancel();
    throw Error("Market response too large.");
  }

  if (!response.body?.getReader) return response.text();
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw Error("Market response too large.");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size).toString("utf8");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function readMarketJSON(response, limit = 4 * 1024 * 1024) {
  if (!response.body?.getReader) {
    if (Number(response.headers?.get("content-length")) > limit)
      throw Error("Market response too large.");
    return response.json();
  }
  return JSON.parse(await readMarketText(response, limit));
}
