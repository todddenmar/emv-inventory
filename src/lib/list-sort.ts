export type ListSortBy = "created" | "name";

export function compareByName(a: string, b: string): number {
  return a.localeCompare(b, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/** Stable display order: Created keeps original indexes; Name sorts alphabetically. */
export function sortByCreatedOrName<T>(
  items: T[],
  sortBy: ListSortBy,
  getName: (item: T) => string
): T[] {
  if (sortBy === "created" || items.length < 2) return items;
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const byName = compareByName(getName(a.item), getName(b.item));
      return byName !== 0 ? byName : a.index - b.index;
    })
    .map((row) => row.item);
}
