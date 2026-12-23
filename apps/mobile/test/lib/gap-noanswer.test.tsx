import { renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { createApiClient } from "@edulink/api-client";
import { __setApiClient, api } from "@/lib/api";
import { I18nProvider, useT } from "@/lib/i18n";
import { __setKeyStore, memoryStore } from "@/lib/storage";

/**
 * A request that no answer came to (24 December 2026): the walk through the phone on a busy machine saw "signal is
 * aborted without reason", the engine's own English, in red on three screens. The person is told in their language.
 */
const realFetch = globalThis.fetch;
beforeEach(() => {
  __setKeyStore(memoryStore());
  __setApiClient(null);
  globalThis.fetch = (async () => {
    throw new Error("signal is aborted without reason");
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  __setApiClient(null);
});

const provider = (initial: "en" | "hi" | "mr") => ({ wrapper: ({ children }: { children: ReactNode }) => <I18nProvider initial={initial}>{children}</I18nProvider> });

describe("a request without an answer", () => {
  it("is told in the language the app is read in", async () => {
    for (const [locale, words] of [["en", en], ["hi", hi], ["mr", mr]] as const) {
      const { unmount } = await renderHook(() => useT(), provider(locale));
      expect(await api().get("/api/v1/me")).toMatchObject({ ok: false, status: 0, error: words.mobile.noAnswer });
      await unmount();
    }
  });

  it("keeps the engine's words for a client that is given none", async () => {
    const bare = createApiClient({ baseUrl: "http://api.test", getToken: () => null, fetch: globalThis.fetch });
    expect(await bare.get("/api/v1/me")).toMatchObject({ ok: false, status: 0, error: "signal is aborted without reason" });
  });
});
