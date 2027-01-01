import { View } from "react-native";
import type { ListPaging } from "@edulink/contracts";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Button } from "./button";
import { Text } from "./text";

/** Previous and next under a list the server sends a page at a time; nothing for one page, or from a server that sends no paging. */
export function PageTurner({ paging, onPage }: { paging?: ListPaging; onPage: (page: number) => void }) {
  const t = useT();
  const th = useTheme();
  if (!paging || paging.pages <= 1) return null;
  return (
    <View accessibilityLabel={t("people.pagination")} style={{ flexDirection: "row", alignItems: "center", gap: th.space[2] }}>
      <Button label={t("people.previous")} variant="secondary" disabled={paging.page <= 1} onPress={() => onPage(paging.page - 1)} />
      <Text variant="sm" tone="muted" style={{ flex: 1, textAlign: "center" }}>
        {`${t("bankDesk.rangeOf", { from: paging.from, to: paging.to, total: paging.total })} · ${t("people.pageOf", { page: paging.page, pages: paging.pages })}`}
      </Text>
      <Button label={t("people.next")} variant="secondary" disabled={paging.page >= paging.pages} onPress={() => onPage(paging.page + 1)} />
    </View>
  );
}
