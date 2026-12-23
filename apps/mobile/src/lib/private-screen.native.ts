/**
 * The phone refuses screenshots and screen recording while a private screen
 * (marks, report cards) is up. Native only: the web twin beside this file is
 * a no-op, because expo-screen-capture throws on the web target.
 */
import { useEffect } from "react";
import { Platform } from "react-native";
import { disableAppSwitcherProtectionAsync, enableAppSwitcherProtectionAsync, usePreventScreenCapture } from "expo-screen-capture";

export function usePrivateScreen(): void {
  usePreventScreenCapture();
}

/**
 * The same for a case of harassment, ragging or discipline (24 Dec 2026), whose words must not stand in the app switcher
 * either. Android's refusal of screenshots empties that picture too; an iPhone is asked for it apart.
 */
export function useSecretScreen(): void {
  usePreventScreenCapture("case");
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    void enableAppSwitcherProtectionAsync(1).catch(() => undefined);
    return () => void disableAppSwitcherProtectionAsync().catch(() => undefined);
  }, []);
}
