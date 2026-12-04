import { initialize, db } from "./db";
initialize()
  .then(() => console.log("Database schema ready."))
  .finally(() => db().end());
