/**
 * A SCRIPT AT A COLLEGE'S DESK (24 December 2026), for the scripts that build the sample colleges.
 *
 * `atADesk` runs work that calls the product's own functions as a request would. Several of them end by answering in the
 * reader's language, which Next reads from the request's cookies and refuses to read where there is no request: a script
 * that made a peer-team visit on a new database stopped there. Inside it there is a request without a cookie: nobody is
 * signed in, and the words are English. `actorOf` says who is acting, as the signed-in person would be said to be.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@prisma/client";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { todayKey } from "../src/lib/dates";
import type { ActiveContext } from "../src/lib/session";

type WorkStore = NonNullable<ReturnType<typeof workAsyncStorage.getStore>>;

// Next keeps its request in a storage that only its own server starts; elsewhere the storage is empty and cannot be filled.
const request = new AsyncLocalStorage<WorkStore>();
const nextsOwn = workAsyncStorage.getStore.bind(workAsyncStorage);
workAsyncStorage.getStore = () => request.getStore() ?? nextsOwn();

export const atADesk = <T>(work: () => Promise<T>): Promise<T> => request.run({ route: "/script", forceStatic: true } as WorkStore, work);

/** One person of the college by their membership, in the role it gives. It opens no session. */
export async function actorOf(db: PrismaClient, schoolId: string, membershipId: string): Promise<ActiveContext> {
  const m = await db.membership.findFirstOrThrow({ where: { id: membershipId, schoolId, leftAt: null }, select: { role: true, user: { select: { id: true, name: true, email: true, isMinor: true } } } });
  const user = { ...m.user, preferredName: null, avatarKey: null, isSuperuser: false, isAppAdmin: false, prefs: {} as ActiveContext["user"]["prefs"] };
  return { sessionId: "sample-script", membershipId, schoolId, role: m.role as ActiveContext["role"], user };
}

const ZONE = "Asia/Kolkata";
export const todayIn = (): string => todayKey(ZONE);
/** A day of the college's year, or today where that day is still to come: nothing a college did is dated ahead. */
export const passed = (day: string): string => (day > todayIn() ? todayIn() : day);
/** The key of the day so many days from today; back for a negative number. */
export const dayFromNow = (days: number): string => new Date(Date.parse(`${todayIn()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** An hour of the day so many days ago, as an ISO moment. */
export const hourAgo = (days: number, hour: string): string => new Date(`${dayFromNow(-days)}T${hour}:00+05:30`).toISOString();
