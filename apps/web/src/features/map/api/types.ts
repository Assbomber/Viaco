/** Wire types of GET /v1/map/routes (Go: internal/mapfeed/models.go). */

export interface MapHubDto {
  id: string;
  name: string;
  region: string;
  country_code: string;
  latitude: number;
  longitude: number;
  travelers: number;
}

export interface MapCorridorDto {
  id: string;
  origin_city_id: string;
  destination_city_id: string;
  trips: number;
  travelers: number;
  seats_available: number;
  next_departure: string;
}

export interface MapRoutesResponse {
  window_days: number;
  generated_at: string;
  hubs: MapHubDto[];
  routes: MapCorridorDto[];
}
