import { initialize, closeDatabase } from "./db";
import { databaseErrorMessage } from "./database-config.mjs";
initialize()
  .then(() => console.log("Database schema ready."))
  .catch((error) => {
    console.error(databaseErrorMessage(error));
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
