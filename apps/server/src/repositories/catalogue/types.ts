/**
 * Catalogue rows keep the legacy snake_case row shape so the existing serializers
 * (cityView, placeView) produce identical API DTOs from either backend.
 */
export type CityRow = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  timezone: string;
  image_url: string;
};
export type PlaceRow = {
  id: string;
  city_id: string;
  name: string;
  category: string;
  environment: "INDOOR" | "OUTDOOR";
  latitude: number;
  longitude: number;
  price_vnd: number;
  duration_min: number;
  open_hour: number;
  close_hour: number;
  image_url: string;
  description: string;
  data_quality: string;
};
export type PlaceFilter = {
  cityId?: string;
  q?: string;
  environment?: "INDOOR" | "OUTDOOR";
  category?: string;
};
export interface CatalogueRepository {
  readonly kind: "sql" | "firestore";
  listCities(): Promise<CityRow[]>;
  /** Full list for the filter (never a first page only). Retired records are excluded. */
  listPlaces(filter: PlaceFilter): Promise<PlaceRow[]>;
  /** Includes retired records so old plans, wishlists and deep links keep working. */
  getPlace(id: string): Promise<PlaceRow | undefined>;
}
