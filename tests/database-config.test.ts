import { test } from "node:test";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import {
  databaseOptions,
  hasDatabaseConfiguration,
  databaseErrorMessage,
} from "../lib/database-config.mjs";
const fields = {
  DB_HOST: "localhost",
  DB_USER: "test-user",
  DB_PASSWORD: "fake#pass@with%and:slash/ spaces",
  DB_NAME: "booking_test",
};
test("separate credentials retain special characters through mysql2 without URL parsing", async () => {
  const options = databaseOptions(fields);
  assert.equal(options.password, fields.DB_PASSWORD);
  assert.equal(options.port, 3306);
  const pool = mysql.createPool(options);
  const native = pool as unknown as {
    pool: {
      config: {
        connectionConfig: { password: string; host: string; database: string };
      };
    };
  };
  assert.equal(
    native.pool.config.connectionConfig.password,
    fields.DB_PASSWORD,
  );
  assert.equal(native.pool.config.connectionConfig.database, "booking_test");
  await pool.end();
});
test("separate fields override an invalid legacy URL", () => {
  const options = databaseOptions({
    ...fields,
    DATABASE_URL: "mysql://invalid:bad#password@host/database",
  });
  assert.equal(options.host, "localhost");
  assert.equal(options.uri, undefined);
});
test("partial separate configuration fails rather than falling back silently", () => {
  assert.throws(
    () =>
      databaseOptions({
        DB_HOST: "localhost",
        DATABASE_URL: "mysql://user:pass@host/database",
      }),
    /DB_USER, DB_NAME, DB_PASSWORD/,
  );
});
test("port is validated and explicit empty passwords are supported", () => {
  assert.equal(
    databaseOptions({ ...fields, DB_PASSWORD: "", DB_PORT: "3307" }).password,
    "",
  );
  assert.equal(databaseOptions({ ...fields, DB_PORT: "3307" }).port, 3307);
  for (const port of ["0", "65536", "abc", "3306.5"])
    assert.throws(
      () => databaseOptions({ ...fields, DB_PORT: port }),
      /DB_PORT/,
    );
});
test("legacy encoded URLs remain supported", () => {
  const uri = "mysql://user:fake%23password%40host@localhost:3306/booking_test";
  assert.equal(databaseOptions({ DATABASE_URL: uri }).uri, uri);
});
test("invalid URLs and connection errors never expose credential values", () => {
  const bad = "mysql://user:fake#secret@localhost/booking_test";
  try {
    databaseOptions({ DATABASE_URL: bad });
    assert.fail("expected rejection");
  } catch (error) {
    const message = databaseErrorMessage(error);
    assert.match(message, /Invalid DATABASE_URL/);
    assert(!message.includes("fake"));
    assert(!message.includes(bad));
  }
  assert.equal(
    databaseErrorMessage({ code: "ECONNREFUSED", message: bad }),
    "Database setup failed (ECONNREFUSED). Check the database credentials, hostname and external connection permissions.",
  );
});
test("preview and configured detection support both formats", () => {
  assert.equal(hasDatabaseConfiguration({}), false);
  assert.equal(hasDatabaseConfiguration(fields), true);
  assert.equal(
    hasDatabaseConfiguration({
      DATABASE_URL: "mysql://user:pass@host/database",
    }),
    true,
  );
  assert.equal(hasDatabaseConfiguration({ DB_HOST: "localhost" }), true);
  assert.throws(() => databaseOptions({}), /Database not configured/);
});
