/**
 * The lists on /admin stay open while people sing, write and report: "Show
 * more" goes on by the number of rows, while new ones push everything down.
 * The recently sung list's first page is also read again when the counts change.
 */

export interface LoadedRows<T> {
  rows: T[];
  hasMore: boolean;
}

/**
 * The list after its first page was read again: new plays on top, the rows
 * read again as they are now (a song ended, so a score came). A first page
 * that no longer reaches the list starts it over, or it would have a gap.
 */
export function refreshPlays<T extends { id: string }>(loaded: LoadedRows<T>, page: LoadedRows<T>): LoadedRows<T> {
  const fresh = new Set(page.rows.map(p => p.id));
  const older = loaded.rows.filter(p => !fresh.has(p.id));
  if (older.length === loaded.rows.length) return page;
  return { rows: [...page.rows, ...older], hasMore: loaded.hasMore };
}

/** The list with the next page (the API's answer) under it, less what new rows pushed from this page onto that one. */
export function appendPage<T extends { id: string | number }>(loaded: LoadedRows<T>, page: { data: T[]; hasMore: boolean }): LoadedRows<T> {
  const known = new Set(loaded.rows.map(p => p.id));
  return { rows: [...loaded.rows, ...page.data.filter(p => !known.has(p.id))], hasMore: page.hasMore };
}
