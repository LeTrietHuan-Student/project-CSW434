import { Timestamp } from "firebase-admin/firestore";
import { placeView } from "../../places.js";
import { dalatCatalog } from "../../dalat-catalog.js";
import { isCatalogVisible } from "./rules.js";
import type { CityRow, PlaceRow } from "./types.js";

/**
 * Converters between SQL-shaped rows and Firestore documents, following
 * docs/team/examples/firestore-model.json (cities/{cityId}, places/{placeId}).
 * The document ID carries the record ID; `id` is not stored as a field.
 */
export const SCHEMA_VERSION = 1;
const geoById = new Map<string, (typeof dalatCatalog)[number]>(
  dalatCatalog.map((p) => [p.id, p]),
);
const ts = (iso: string | null | undefined) =>
  iso ? Timestamp.fromDate(new Date(iso)) : null;

export function cityRowToDoc(row: CityRow, now = new Date()) {
  return {
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    timezone: row.timezone,
    imageUrl: row.image_url,
    createdAt: Timestamp.fromDate(now),
    updatedAt: Timestamp.fromDate(now),
    schemaVersion: SCHEMA_VERSION,
  };
}
export function cityDocToRow(id: string, d: FirebaseFirestore.DocumentData): CityRow {
  return {
    id,
    name: d.name,
    latitude: d.latitude,
    longitude: d.longitude,
    timezone: d.timezone,
    image_url: d.imageUrl,
  };
}

export function placeRowToDoc(row: PlaceRow, now = new Date()) {
  const view = placeView(row);
  const geo = view.geographyVerified ? geoById.get(row.id) : undefined;
  return {
    cityId: row.city_id,
    name: row.name,
    category: row.category,
    environment: row.environment,
    latitude: row.latitude,
    longitude: row.longitude,
    priceVnd: row.price_vnd,
    durationMin: row.duration_min,
    openHour: row.open_hour,
    closeHour: row.close_hour,
    imageUrl: row.image_url,
    description: row.description,
    dataQuality: row.data_quality,
    geographyVerified: view.geographyVerified,
    sourceUrl: geo?.sourceUrl ?? null,
    ...(geo?.sourceId ? { sourceId: geo.sourceId } : {}),
    ...(geo?.coordinateKind ? { coordinateKind: geo.coordinateKind } : {}),
    sourceTimestamp: ts(geo?.sourceTimestamp),
    catalogVisible: isCatalogVisible(row),
    visitorInfo: {
      entranceFeeVnd: view.visitorInfo.entranceFeeVnd ?? null,
      openingHours: view.visitorInfo.openingHours ?? null,
      visitDurationMin: view.visitorInfo.visitDurationMin ?? null,
      environmentEstimated: view.visitorInfo.environmentEstimated,
      verifiedAt: ts(view.visitorInfo.verifiedAt as string | null),
    },
    updatedAt: Timestamp.fromDate(now),
    schemaVersion: SCHEMA_VERSION,
  };
}
export function placeDocToRow(id: string, d: FirebaseFirestore.DocumentData): PlaceRow {
  return {
    id,
    city_id: d.cityId,
    name: d.name,
    category: d.category,
    environment: d.environment,
    latitude: d.latitude,
    longitude: d.longitude,
    price_vnd: d.priceVnd,
    duration_min: d.durationMin,
    open_hour: d.openHour,
    close_hour: d.closeHour,
    image_url: d.imageUrl,
    description: d.description,
    data_quality: d.dataQuality,
  };
}
