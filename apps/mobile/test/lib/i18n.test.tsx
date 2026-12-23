import { renderHook, act, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { I18nProvider, useChildPlace, useLocale, useT, WordsPlace } from "@/lib/i18n";
import { __setKeyStore, KEYS, memoryStore } from "@/lib/storage";

describe("i18n on the phone", () => {
  it("defaults to the device language, folds English under a gap, and keeps a choice on the device", async () => {
    const store = memoryStore();
    __setKeyStore(store);
    const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
    const { result } = await renderHook(() => ({ t: useT(), ...useLocale() }), { wrapper });
    expect(result.current.locale).toBe("en");
    expect(result.current.t("login.title")).toBe("Log in");
    await act(async () => result.current.setLocale("hi"));
    await waitFor(() => expect(result.current.locale).toBe("hi"));
    expect(result.current.t("login.title")).not.toBe("Log in");
    expect(result.current.t("login.title").length).toBeGreaterThan(0);
    expect(await store.get(KEYS.locale)).toBe("hi");
  });

  it("a saved choice wins over the device language on the next start", async () => {
    const store = memoryStore({ [KEYS.locale]: "mr" });
    __setKeyStore(store);
    const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
    const { result } = await renderHook(() => useLocale(), { wrapper });
    await waitFor(() => expect(result.current.locale).toBe("mr"));
  });
});

describe("a college's own words", () => {
  const wrapper = (college: boolean) => function Wrapper({ children }: { children: ReactNode }) {
    return <I18nProvider><WordsPlace college={college}><WordsPlace>{children}</WordsPlace></WordsPlace></I18nProvider>;
  };
  beforeEach(() => __setKeyStore(memoryStore()));

  it("are answered where the person's place is a college, and a school's everywhere else", async () => {
    const at = await renderHook(() => useT(), { wrapper: wrapper(true) });
    expect(at.result.current("common.officeSetsThis")).toBe("The college office sets this up. You can read it here, not change it.");
    expect(at.result.current("login.title")).toBe("Log in");
    const school = await renderHook(() => useT(), { wrapper: wrapper(false) });
    expect(school.result.current("common.officeSetsThis")).toBe("The school office sets this up. You can read it here, not change it.");
  });

  it("follow the child a guardian's screen is on, and go back when none is chosen", async () => {
    const { result, rerender } = await renderHook(({ child }: { child: boolean | null }) => { useChildPlace(child); return useT()("common.officeSetsThis"); }, { wrapper: wrapper(false), initialProps: { child: true as boolean | null } });
    await waitFor(() => expect(result.current).toMatch(/^The college office/));
    await rerender({ child: false });
    await waitFor(() => expect(result.current).toMatch(/^The school office/));
    await rerender({ child: true });
    await waitFor(() => expect(result.current).toMatch(/^The college office/));
    await rerender({ child: null });
    await waitFor(() => expect(result.current).toMatch(/^The school office/));
  });
});
