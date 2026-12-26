// A single Prowlarr indexer gets multiple title and episode queries.
// Keep their original priority. After the grace period, a nonempty result
// can be returned while outstanding queries finish filling the search cache.
export async function collectSearch(searches, graceMs = 6000) {
  const results = new Array(searches.length);
  let firstError;
  let release;
  const hasResults = new Promise((resolve) => { release = resolve; });
  const complete = Promise.all(searches.map(async (search, index) => {
    try {
      const rows = await search;
      results[index] = rows;
      if (rows.length) release();
    } catch (error) {
      firstError ??= error;
    }
  }));
  let timer;
  const grace = new Promise((resolve) => { timer = setTimeout(resolve, graceMs); });
  try {
    await Promise.race([complete, Promise.all([grace, hasResults])]);
    const rows = results.flat();
    if (!rows.length && firstError) throw firstError;
    return rows;
  } finally {
    clearTimeout(timer);
  }
}
