import type { ListPaging } from "@edulink/contracts";

/** How many rows of a long register one answer holds. */
export const LIST_PAGE = 50;

/** Where a page stands in a list of `total` rows; one past the end gives the last page, so that a removed row never leaves an empty screen. */
export function pagingOf(total: number, asked = 1, size = LIST_PAGE): ListPaging {
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, Math.trunc(asked) || 1), pages);
  return { page, pages, from: total ? (page - 1) * size + 1 : 0, to: Math.min(page * size, total), total };
}

/** The page a row stands on, for an address that names the row and may name no page or an old one; undefined where the row is not in the list. */
export const pageWith = (rows: readonly { id: string }[], id: string | undefined, size = LIST_PAGE): number | undefined => {
  const at = id === undefined ? -1 : rows.findIndex((r) => r.id === id);
  return at < 0 ? undefined : Math.floor(at / size) + 1;
};

/** The rows a page holds, of a list already in order. */
export const rowsOf = <T,>(rows: T[], paging: ListPaging): T[] => rows.slice(paging.from ? paging.from - 1 : 0, paging.to);
