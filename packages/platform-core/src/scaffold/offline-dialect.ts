import { DummyDriver, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler, type Dialect, type Kysely } from "kysely";

/** A Kysely dialect that never connects (Kysely's `DummyDriver`), for the checks `Scaffold.open` runs first. */
export class OfflineDialect implements Dialect {
  createAdapter() {
    return new SqliteAdapter();
  }
  createDriver() {
    return new DummyDriver();
  }
  createIntrospector(db: Kysely<any>) {
    return new SqliteIntrospector(db);
  }
  createQueryCompiler() {
    return new SqliteQueryCompiler();
  }
}
