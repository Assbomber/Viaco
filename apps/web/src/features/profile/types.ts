/** Shapes from api-spec/openapi.yaml (Profiles). */
import type { City } from "@/features/trips/types";

export type TripState = "upcoming" | "ongoing" | "completed" | "cancelled";

export type Pace = "" | "relaxed" | "balanced" | "packed";

export interface ProfileTrip {
  id: string;
  /** False when the traveler joined as crew. */
  hosted: boolean;
  state: TripState;
  /** YYYY-MM-DD */
  departure_date: string;
  end_date: string;
  /** The route in travel order. */
  cities: City[];
  /** Kept off the public profile. */
  hidden: boolean;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  progress: number;
  target: number;
}

export interface Postcard {
  id: string;
  city_id: string;
  url: string;
  caption: string;
  created_at: string;
  /** Hidden from others after reports; only the owner is told. */
  under_review: boolean;
}

export interface Profile {
  /** Absent until the API has postcards. */
  postcards?: Postcard[];
  postcards_enabled?: boolean;
  id: string;
  name: string;
  avatar_url: string;
  /** Own profile only. */
  email?: string;
  email_verified: boolean;
  member_since: string;
  bio: string;
  home_city: City | null;
  languages: string[];
  travel_styles: string[];
  pace: Pace;
  trips: ProfileTrip[];
  wishlist: Array<{ city: City; upcoming_trips: number }>;
  stats: { trips: number; cities: number; regions: number; distance_km: number; days_on_road: number };
  rank: { name: string; next_name?: string; next_at?: number };
  badges: Badge[];
  passport: Array<{ city: City; first_visited: string; visits: number }>;
}

export interface ProfileDetails {
  bio: string;
  home_city_id: string | null;
  languages: string[];
  travel_styles: string[];
  pace: Pace;
}

export const TRAVEL_STYLES: Record<string, string> = {
  road_trip: "Road trips",
  trek: "Treks",
  beach: "Beaches",
  backpacking: "Backpacking",
  city: "City breaks",
  nature: "Nature",
  food: "Food",
  culture: "Culture",
  workation: "Workations",
  pilgrimage: "Pilgrimage",
};

export const PACES: Record<Exclude<Pace, "">, string> = {
  relaxed: "Relaxed",
  balanced: "Balanced",
  packed: "Packed",
};
