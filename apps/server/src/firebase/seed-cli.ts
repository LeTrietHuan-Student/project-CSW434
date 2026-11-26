/**
 * npm run seed:firebase -w @di-chung/server
 *
 * Builds the canonical catalogue with the existing SQL seed in an in-memory PGlite,
 * then writes cities/places to Firestore. Requires GOOGLE_CLOUD_PROJECT and, locally,
 * FIRESTORE_EMULATOR_HOST. Refuses to run against production unless --allow-production.
 */
process.env.PGLITE_DATA_DIR = ":memory:";
process.env.ENABLE_WORKER = "false";
process.env.SEED_DEMO = "false";

const { db } = await import("../db.js");
const { seed } = await import("../seed.js");
const { firestore } = await import("./admin.js");
const { seedCatalogue } = await import("./seed-catalogue.js");

if (!process.env.FIRESTORE_EMULATOR_HOST && !process.argv.includes("--allow-production")) {
  console.error(
    "Refusing to seed a cloud Firestore project. Set FIRESTORE_EMULATOR_HOST for the emulator, or pass --allow-production after the owner approves.",
  );
  process.exit(2);
}
await db.migrate();
await seed();
const cities = (await db.query("SELECT * FROM cities ORDER BY id")).rows;
const places = (await db.query("SELECT * FROM places ORDER BY id")).rows;
const report = await seedCatalogue(firestore(), cities, places);
await db.close();
console.log(JSON.stringify({ project: process.env.GOOGLE_CLOUD_PROJECT, ...report }, null, 2));
process.exit(0);
