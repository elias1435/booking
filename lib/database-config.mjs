const separateKeys = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];

export class DatabaseConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = "DatabaseConfigurationError";
  }
}

/** @param {Record<string, string | undefined>} [env] */
export function hasDatabaseConfiguration(env = process.env) {
  return (
    separateKeys.some((key) => env[key] !== undefined) || !!env.DATABASE_URL
  );
}

/**
 * Separate fields take precedence over DATABASE_URL. Passwords are passed to
 * mysql2 verbatim, including #, @, %, spaces and other URL-sensitive characters.
 * @param {Record<string, string | undefined>} [env]
 * @returns {import('mysql2').PoolOptions}
 */
export function databaseOptions(env = process.env) {
  if (separateKeys.some((key) => env[key] !== undefined)) {
    const missing = ["DB_HOST", "DB_USER", "DB_NAME"].filter(
      (key) => !env[key]?.trim(),
    );
    if (env.DB_PASSWORD === undefined) missing.push("DB_PASSWORD");
    if (missing.length) {
      throw new DatabaseConfigurationError(
        `Missing database environment variables: ${missing.join(", ")}. Set all four DB_* fields or remove them to use DATABASE_URL.`,
      );
    }
    const port = env.DB_PORT ?? "3306";
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
      throw new DatabaseConfigurationError(
        "DB_PORT must be a number from 1 to 65535.",
      );
    }
    return {
      host: env.DB_HOST.trim(),
      port: Number(port),
      user: env.DB_USER.trim(),
      password: env.DB_PASSWORD,
      database: env.DB_NAME.trim(),
    };
  }

  if (!env.DATABASE_URL) {
    throw new DatabaseConfigurationError(
      "Database not configured. Set DB_HOST, DB_USER, DB_PASSWORD and DB_NAME, or DATABASE_URL.",
    );
  }

  try {
    const url = new URL(env.DATABASE_URL);
    if (
      url.protocol !== "mysql:" ||
      !url.hostname ||
      !url.username ||
      url.pathname.length < 2 ||
      url.hash
    )
      throw new Error("Invalid MySQL URL");
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    decodeURIComponent(url.pathname);
  } catch {
    // Do not attach the original URL/parser error: it may contain the password.
    throw new DatabaseConfigurationError(
      "Invalid DATABASE_URL. URL-encode special characters in credentials, or use DB_HOST, DB_USER, DB_PASSWORD and DB_NAME instead.",
    );
  }
  return { uri: env.DATABASE_URL };
}

/** A safe deployment diagnostic which never includes the connection string. */
export function databaseErrorMessage(error) {
  if (error instanceof DatabaseConfigurationError) return error.message;
  const code =
    typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)
      ? error.code
      : "UNKNOWN";
  return `Database setup failed (${code}). Check the database credentials, hostname and external connection permissions.`;
}
