// Types for test-database.mjs, which tasker-core/test/db.ts imports (scaffold-server typechecks its tests).
export declare const COMPOSE_TEST_DATABASE_URL: string;
export declare function testDatabaseUrl(): string;
export declare function maskedUrl(url: string): string;
