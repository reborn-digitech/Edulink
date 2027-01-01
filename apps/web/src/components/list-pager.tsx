import type { ListPaging } from "@edulink/contracts";
import { Pager } from "@/components/ui/pager";
import type { Translate } from "@/lib/i18n/dictionary";

/** The pager under a long register, with the count of the whole list; `href` builds a page's address. */
export function ListPager({ t, paging, href }: { t: Translate; paging?: ListPaging; href: (page: number) => string }) {
  if (!paging) return null;
  return (
    <Pager
      {...paging}
      hrefFor={href}
      labels={{
        previous: t("bankDesk.previousPage"),
        next: t("bankDesk.nextPage"),
        range: t("bankDesk.rangeOf", { from: paging.from, to: paging.to, total: paging.total }),
        pageOf: t("bankDesk.pageOf", { page: paging.page, pages: paging.pages }),
      }}
    />
  );
}

/** An address with what stands at its usual value left out, so that the first page's address stays plain. */
export function addressOf(path: string, query: Record<string, string | number | undefined>): string {
  const said = Object.entries(query).filter(([, v]) => v !== undefined && v !== "" && v !== 1);
  return said.length ? `${path}?${said.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&")}` : path;
}
