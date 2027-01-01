import "server-only";
import { dateKeyInZone } from "../dates";
import { teachingPostsByYear } from "../staff-posts";
import { factGroup, latestMoment } from "./context";

/**
 * THE SANCTIONED TEACHING POSTS, from the college's register of posts (staff-posts.ts): those of each year on its last
 * day, averaged over the years as the teachers set against them are. With no teaching post on the register the figure is
 * left missing, so that the number the coordinator typed stands (entered.ts); and so it is where one of the years had
 * teachers and no post, as when only the newest orders are entered: a 0 in the average would make the share too good.
 */
export const posts = factGroup("posts", ["sanctionedPosts"], async (c, { set, because }) => {
  const byYear = await teachingPostsByYear(c.schoolId, c.begun, dateKeyInZone(latestMoment(c), c.zone));
  const whole = byYear !== null && c.begun.every((y) => byYear.get(y)! > 0 || !c.fullTimeBy.get(y)?.length);
  const value = (whole && c.average((y) => byYear.get(y)!)) || null;
  set("sanctionedPosts", value);
  if (value === null) because("sanctionedPosts", "entered");
});
