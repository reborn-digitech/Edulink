import "server-only";

/**
 * A MORNING JOB'S ROUND OF THE COLLEGES (29 Dec 2026): each in its turn, and one that fails keeps no other college from
 * its reminders. The line in the log names the error's kind and the college, never the error's own words, which may hold
 * what a row says. Returns how many failed, for the run's record.
 */
export async function eachCollege<C extends { id: string }>(job: string, colleges: readonly C[], work: (college: C) => Promise<void>): Promise<number> {
  let failed = 0;
  for (const college of colleges) {
    try {
      await work(college);
    } catch (error) {
      failed += 1;
      console.error(`[${job}] not told`, { schoolId: college.id, error: error instanceof Error ? error.name : "unknown" });
    }
  }
  return failed;
}
