/**
 * ONE KEY FOR A PLACE HOWEVER IT WAS TYPED (CAMPUS-11). The stores keep a place as text, and a room is where most of it
 * stands: "Chemistry Lab-1", "chemistry lab 1" and "Chemistry Lab1" are the room "Chemistry Lab 1". Capitals, spaces and
 * the marks between words are not told apart, nor is a figure set against its word; the words and figures are, so
 * "Lab 1-1" is not "Lab 11".
 */
export function placeKey(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/[\u200b-\u200d]/g, "")
    .toLowerCase()
    .replace(/[\s\-\u2010-\u2015_.,:;/\\()[\]{}'"\u2018-\u201d]+/gu, " ")
    .replace(/([\p{L}\p{M}])(?=\p{N})|(\p{N})(?=\p{L})/gu, "$1$2 ")
    .trim();
}

/**
 * Which room a place is: the one of exactly that name, else the only one that shares its key. Where two rooms share a
 * key, only an exact name finds either, as nothing says which of the two was meant. Give it ALL the college's rooms, so
 * that a laboratory's name shared with a classroom's is seen.
 */
export function roomReader<R extends { name: string }>(rooms: readonly R[]): (place: string) => R | null {
  const exact = new Map(rooms.map((r) => [r.name, r]));
  const byKey = new Map<string, R | null>();
  for (const r of rooms) byKey.set(placeKey(r.name), byKey.has(placeKey(r.name)) ? null : r);
  return (place) => {
    const key = placeKey(place);
    return exact.get(place) ?? (key ? (byKey.get(key) ?? null) : null);
  };
}
