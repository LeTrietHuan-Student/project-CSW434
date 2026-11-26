/**
 * Runs only against the Firestore emulator; skipped otherwise.
 *   firebase emulators:exec --only firestore --project demo-di-chung "npm run test:firestore -w @di-chung/server"
 */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
process.env.GOOGLE_CLOUD_PROJECT ||= "demo-di-chung";
process.env.PGLITE_DATA_DIR = ":memory:";
process.env.ENABLE_WORKER = "false";
process.env.SEED_DEMO = "false";
const skip = emulator ? false : "FIRESTORE_EMULATOR_HOST not set (run inside the Firestore emulator)";

const { db } = await import("../src/db.js");
const { seed } = await import("../src/seed.js");
const { sqlCatalogue } = await import("../src/repositories/catalogue/sql.js");
const { firestoreCatalogue } = await import("../src/repositories/catalogue/firestore.js");
const { placeView, cityView } = await import("../src/store.js");
const { firestore } = await import("../src/firebase/admin.js");
const { seedCatalogue } = await import("../src/firebase/seed-catalogue.js");

let cities: any[] = [];
let places: any[] = [];
before(async () => {
  if (skip) return;
  await db.migrate();
  await seed();
  cities = (await db.query("SELECT * FROM cities ORDER BY id")).rows;
  places = (await db.query("SELECT * FROM places ORDER BY id")).rows;
  // Clean slate for this project in the emulator.
  await fetch(`http://${emulator}/emulator/v1/projects/${process.env.GOOGLE_CLOUD_PROJECT}/databases/(default)/documents`, { method: "DELETE" });
});
after(async () => {
  if (!skip) await db.close();
});

test("seed is idempotent and reports 95+40 rows with 80 visible Đà Lạt", { skip }, async () => {
  const first = await seedCatalogue(firestore(), cities, places);
  const second = await seedCatalogue(firestore(), cities, places);
  assert.deepEqual(second, first);
  assert.deepEqual(first.totalByCity, { dalat: 95, vungtau: 40 });
  assert.deepEqual(first.visibleByCity, { dalat: 80, vungtau: 40 });
  assert.equal((await firestore().collection("places").count().get()).data().count, 135);
});

test("Firestore catalogue returns the same DTOs as SQL", { skip }, async () => {
  assert.deepEqual(
    (await firestoreCatalogue.listCities()).map(cityView),
    (await sqlCatalogue.listCities()).map(cityView),
  );
  for (const f of [
    {},
    { cityId: "dalat" },
    { cityId: "vungtau", environment: "INDOOR" as const },
    { cityId: "dalat", q: "hồ" },
    { q: "Đà Lạt" },
    { cityId: "dalat", category: "Văn hóa" },
  ]) {
    const [fs, sql] = await Promise.all([firestoreCatalogue.listPlaces(f), sqlCatalogue.listPlaces(f)]);
    assert.deepEqual(fs.map(placeView), sql.map(placeView), JSON.stringify(f));
  }
  assert.deepEqual(placeView((await firestoreCatalogue.getPlace("dalat-02"))!), placeView((await sqlCatalogue.getPlace("dalat-02"))!));
  assert.equal(await firestoreCatalogue.getPlace("does-not-exist"), undefined);
});

test("seed never overwrites an operator-maintained place", { skip }, async () => {
  const ref = firestore().collection("places").doc("dalat-01");
  await ref.update({ dataQuality: "VẬN HÀNH: đã xác minh thực địa", priceVnd: 12345 });
  const report = await seedCatalogue(firestore(), cities, places);
  assert.deepEqual(report.places.skippedOperatorOwned, ["dalat-01"]);
  assert.equal((await ref.get()).get("priceVnd"), 12345);
});
