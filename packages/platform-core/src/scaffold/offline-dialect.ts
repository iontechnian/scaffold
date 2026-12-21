import { DummyDriver, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, type Dialect, type Kysely } from "kysely";

/** A Kysely dialect that never connects (Kysely's `DummyDriver`), for the checks `Scaffold.open` runs first. */
export class OfflineDialect implements Dialect {
  createAdapter() {
    return new PostgresAdapter();
  }
  createDriver() {
    return new DummyDriver();
  }
  createIntrospector(db: Kysely<any>) {
    return new PostgresIntrospector(db);
  }
  createQueryCompiler() {
    return new PostgresQueryCompiler();
  }
}
