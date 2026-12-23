import "server-only";
import { factGroup } from "./context";

/** How many of the window's academic years have begun: what the college did can only come from these. */
export const windowYears = factGroup("window", ["windowYears"], (c, { set }) => {
  set("windowYears", c.begun.length || null);
});
