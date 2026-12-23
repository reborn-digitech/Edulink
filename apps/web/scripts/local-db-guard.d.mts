/** Types for scripts/local-db-guard.mjs (plain Node, so db:reset can run it before Prisma's reset). */
export type LocalDatabaseVerdict = { local: boolean; why: string };
type RawQueryClient = { $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T> };
export declare const KNOWN_LOCAL_DATABASES: readonly string[];
export declare function localDatabaseVerdict(serverAddr: string | null | undefined, options?: { ci?: boolean; database?: string; knownLocal?: readonly string[] }): LocalDatabaseVerdict;
export declare function isLocalDatabaseName(name: string | null | undefined, knownLocal?: readonly string[]): boolean;
export declare function databaseServerAddress(client: RawQueryClient): Promise<string | null>;
export declare function databaseServerIdentity(client: RawQueryClient): Promise<{ addr: string | null; name: string }>;
export declare function refuseUnlessLocalDatabase(client: RawQueryClient, what: string): Promise<LocalDatabaseVerdict>;
