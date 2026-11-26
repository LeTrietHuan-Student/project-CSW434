import { config } from "../config.js";
import { sqlCatalogue } from "./catalogue/sql.js";
import { firestoreCatalogue } from "./catalogue/firestore.js";
import type { CatalogueRepository } from "./catalogue/types.js";

/**
 * Repository selection. Each domain moves to Firestore in its own PR and is enabled
 * with FIRESTORE_DOMAINS (e.g. FIRESTORE_DOMAINS=catalogue). Default: legacy SQL.
 */
export const catalogue = (): CatalogueRepository =>
  config.firestoreDomains.has("catalogue") ? firestoreCatalogue : sqlCatalogue;

export const usesFirestore = () => config.firestoreDomains.size > 0;
