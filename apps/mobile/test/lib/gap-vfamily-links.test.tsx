/**
 * FAM-4 (23 December 2026): a page of the phone opened by its own address stays itself. The web's /hostel is the warden's
 * home and the phone's /hostel a boarder's room, so reloading a student's hostel landed on their home.
 */
import fs from "node:fs";
import path from "node:path";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import type { RoleCode } from "@edulink/contracts";
import { createApiClient } from "@edulink/api-client";
import { __setApiClient } from "@/lib/api";
import { screenFor } from "@/lib/links";
import { MENU, TABS } from "@/lib/nav";
import { useDeepLinks } from "@/lib/deep-links";
import { SessionProvider } from "@/lib/session";
import { __setKeyStore, KEYS, memoryStore } from "@/lib/storage";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }));
let mockInitialUrl = "";
jest.mock("expo-linking", () => ({
  getInitialURL: async () => mockInitialUrl,
  addEventListener: () => ({ remove: () => {} }),
  parse: (url: string) => ({ hostname: null, path: new URL(url).pathname.replace(/^\//, ""), queryParams: Object.fromEntries(new URL(url).searchParams.entries()) }),
}));

const ROLES = Object.keys(MENU) as RoleCode[];

describe("FAM-4: the phone's own addresses", () => {
  it("every screen of a role's bar and menu, opened by its address, is that screen", () => {
    const wrong = ROLES.flatMap((role) =>
      [...TABS[role].filter((x) => x.name !== "index").map((x) => `/(app)/${x.name}`), ...MENU[role].flatMap((i) => (i.screen ? [i.screen] : []))].flatMap((screen) => {
        const to = screenFor(screen.replace("/(app)", ""), role);
        return to && to.pathname !== screen ? [`${role} ${screen} -> ${to.pathname}`] : [];
      }),
    );
    expect(wrong).toEqual([]);
  });

  it("a desk's home is still the desk's: the warden's, the librarian's and the placement officer's", () => {
    expect(screenFor("/hostel", "WARDEN")).toEqual({ pathname: "/(app)" });
    expect(screenFor("/library", "LIBRARIAN")).toEqual({ pathname: "/(app)" });
    expect(screenFor("/placement", "TPO")).toEqual({ pathname: "/(app)/placement-cell" });
    expect(screenFor("/hostel?child=m1", "PARENT")).toEqual({ pathname: "/(app)/hostel", params: { child: "m1" } });
  });

  it("a screen under another (a thread, a competition) reads no word of its own address as an id", () => {
    const root = path.resolve(__dirname, "../../src/app/(app)");
    const nested = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => fs.readdirSync(path.join(root, d.name)).filter((f) => !f.startsWith("_") && f !== "index.tsx").map((f) => `/${d.name}/${f.replace(".tsx", "")}`));
    expect(nested).toContain("/mentoring/thread");
    expect(nested.filter((p) => screenFor(`${p}?threadId=t1`) !== null)).toEqual([]);
  });

  it.each([["STUDENT", "/(app)/hostel"], ["WARDEN", "/(app)"]])("the address the app is opened with waits for the person: %s", async (role, pathname) => {
    mockPush.mockReset();
    mockInitialUrl = "http://localhost:8081/hostel";
    const store = memoryStore({ [KEYS.token]: "tok" });
    __setKeyStore(store);
    const me = { user: { id: "u1", name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, locale: "en" }, active: { schoolId: "s1", role, membershipId: "m1" }, contexts: [{ schoolId: "s1", schoolName: "ZZ College", role }] };
    __setApiClient(createApiClient({ baseUrl: "http://api.test", getToken: () => store.get(KEYS.token), fetch: (async (url: string | URL | Request) => new Response(JSON.stringify(String(url).endsWith("/api/v1/me") ? me : {}), { status: String(url).endsWith("/api/v1/me") ? 200 : 404 })) as unknown as typeof globalThis.fetch }));
    await renderHook(() => useDeepLinks(), { wrapper: ({ children }: { children: ReactNode }) => <SessionProvider>{children}</SessionProvider> });
    await act(async () => {});
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush.mock.calls[0]![0]).toMatchObject({ pathname });
  });
});
