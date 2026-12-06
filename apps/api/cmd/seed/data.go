package main

import "github.com/Assbomber/Viaco/apps/api/internal/trip"

// seedCities are the cities the dev data uses.
var seedCities = []trip.City{
	{ID: "bengaluru", Name: "Bengaluru", Region: "South India", CountryCode: "IN", Latitude: 12.9716, Longitude: 77.5946},
	{ID: "chennai", Name: "Chennai", Region: "South India", CountryCode: "IN", Latitude: 13.0827, Longitude: 80.2707},
	{ID: "hyderabad", Name: "Hyderabad", Region: "South India", CountryCode: "IN", Latitude: 17.3850, Longitude: 78.4867},
	{ID: "kochi", Name: "Kochi", Region: "South India", CountryCode: "IN", Latitude: 9.9312, Longitude: 76.2673},
	{ID: "munnar", Name: "Munnar", Region: "South India", CountryCode: "IN", Latitude: 10.0889, Longitude: 77.0595},
	{ID: "pondicherry", Name: "Pondicherry", Region: "South India", CountryCode: "IN", Latitude: 11.9416, Longitude: 79.8083},
	{ID: "hampi", Name: "Hampi", Region: "South India", CountryCode: "IN", Latitude: 15.3350, Longitude: 76.4600},
	{ID: "goa", Name: "Goa", Region: "West India", CountryCode: "IN", Latitude: 15.2993, Longitude: 73.8278},
	{ID: "mumbai", Name: "Mumbai", Region: "West India", CountryCode: "IN", Latitude: 19.0760, Longitude: 72.8777},
	{ID: "pune", Name: "Pune", Region: "West India", CountryCode: "IN", Latitude: 18.5204, Longitude: 73.8567},
	{ID: "udaipur", Name: "Udaipur", Region: "North India", CountryCode: "IN", Latitude: 24.5854, Longitude: 73.7125},
	{ID: "jaipur", Name: "Jaipur", Region: "North India", CountryCode: "IN", Latitude: 26.9124, Longitude: 75.7873},
	{ID: "delhi", Name: "Delhi", Region: "North India", CountryCode: "IN", Latitude: 28.6139, Longitude: 77.2090},
	{ID: "varanasi", Name: "Varanasi", Region: "North India", CountryCode: "IN", Latitude: 25.3176, Longitude: 82.9739},
	{ID: "rishikesh", Name: "Rishikesh", Region: "North India", CountryCode: "IN", Latitude: 30.0869, Longitude: 78.2676},
	{ID: "chandigarh", Name: "Chandigarh", Region: "North India", CountryCode: "IN", Latitude: 30.7333, Longitude: 76.7794},
	{ID: "kolkata", Name: "Kolkata", Region: "East India", CountryCode: "IN", Latitude: 22.5726, Longitude: 88.3639},
	{ID: "darjeeling", Name: "Darjeeling", Region: "East India", CountryCode: "IN", Latitude: 27.0410, Longitude: 88.2663},
	{ID: "shimla", Name: "Shimla", Region: "Himalayas", CountryCode: "IN", Latitude: 31.1048, Longitude: 77.1734},
	{ID: "manali", Name: "Manali", Region: "Himalayas", CountryCode: "IN", Latitude: 32.2432, Longitude: 77.1892},
	{ID: "leh", Name: "Leh", Region: "Ladakh", CountryCode: "IN", Latitude: 34.1526, Longitude: 77.5771},
	{ID: "kathmandu", Name: "Kathmandu", Region: "Nepal", CountryCode: "NP", Latitude: 27.7172, Longitude: 85.3240},
	{ID: "dubai", Name: "Dubai", Region: "UAE", CountryCode: "AE", Latitude: 25.2048, Longitude: 55.2708},
	{ID: "bangkok", Name: "Bangkok", Region: "Thailand", CountryCode: "TH", Latitude: 13.7563, Longitude: 100.5018},
	{ID: "singapore", Name: "Singapore", Region: "Singapore", CountryCode: "SG", Latitude: 1.3521, Longitude: 103.8198},
	{ID: "bali", Name: "Bali", Region: "Indonesia", CountryCode: "ID", Latitude: -8.3405, Longitude: 115.0920},
	{ID: "tokyo", Name: "Tokyo", Region: "Japan", CountryCode: "JP", Latitude: 35.6895, Longitude: 139.6917},
	{ID: "kyoto", Name: "Kyoto", Region: "Japan", CountryCode: "JP", Latitude: 35.0116, Longitude: 135.7681},
	{ID: "sydney", Name: "Sydney", Region: "Australia", CountryCode: "AU", Latitude: -33.8688, Longitude: 151.2093},
	{ID: "london", Name: "London", Region: "UK", CountryCode: "GB", Latitude: 51.5072, Longitude: -0.1276},
	{ID: "paris", Name: "Paris", Region: "France", CountryCode: "FR", Latitude: 48.8566, Longitude: 2.3522},
	{ID: "frankfurt", Name: "Frankfurt", Region: "Germany", CountryCode: "DE", Latitude: 50.1109, Longitude: 8.6821},
	{ID: "new-york", Name: "New York", Region: "USA", CountryCode: "US", Latitude: 40.7128, Longitude: -74.0060},
	{ID: "san-francisco", Name: "San Francisco", Region: "USA", CountryCode: "US", Latitude: 37.7749, Longitude: -122.4194},
	{ID: "sao-paulo", Name: "São Paulo", Region: "Brazil", CountryCode: "BR", Latitude: -23.5505, Longitude: -46.6333},
}

// seedHosts are the fake accounts that host the dev trips.
var seedHosts = []struct{ Name, Email string }{
	{"Aarav Mehta", "aarav@seed.viaco.dev"},
	{"Diya Sharma", "diya@seed.viaco.dev"},
	{"Kabir Rao", "kabir@seed.viaco.dev"},
	{"Meera Iyer", "meera@seed.viaco.dev"},
	{"Rohan Kapoor", "rohan@seed.viaco.dev"},
	{"Sana Qureshi", "sana@seed.viaco.dev"},
	{"Vikram Nair", "vikram@seed.viaco.dev"},
	{"Ananya Das", "ananya@seed.viaco.dev"},
	{"Leo Martins", "leo@seed.viaco.dev"},
	{"Hana Sato", "hana@seed.viaco.dev"},
	{"Omar Haddad", "omar@seed.viaco.dev"},
	{"Emma Clarke", "emma@seed.viaco.dev"},
}

// seedCorridor is a route and how many trips to host on it. Trip counts are
// shaped so the map shows heavy, medium and light corridors.
type seedCorridor struct {
	From, To string
	Trips    int
	// Per-seat cost range in major units of the trip's currency.
	MinCost, MaxCost int64
	Theme            string
}

var seedCorridors = []seedCorridor{
	{"bengaluru", "delhi", 30, 3500, 9000, "a cross-country road trip through the Deccan and the plains"},
	{"mumbai", "dubai", 28, 18000, 42000, "a long weekend of souks, desert camps and the Marina"},
	{"bengaluru", "goa", 14, 2500, 7000, "beaches, cafés and the Western Ghats on the way down"},
	{"new-york", "london", 10, 450, 1200, "a week of museums, pubs and day trips"},
	{"mumbai", "pune", 9, 800, 2500, "a monsoon drive over the Ghats"},
	{"delhi", "london", 9, 55000, 120000, "a first trip to Europe on a shared budget"},
	{"delhi", "chandigarh", 8, 1200, 3500, "a quick escape to the foothills"},
	{"bengaluru", "singapore", 8, 25000, 60000, "hawker food, Sentosa and the Gardens"},
	{"goa", "mumbai", 6, 1500, 4000, "the Konkan coast, beach by beach"},
	{"delhi", "manali", 6, 4000, 11000, "a Himalayan road trip with snow and cafés"},
	{"jaipur", "delhi", 5, 1000, 3000, "a Golden Triangle leg with forts and food"},
	{"delhi", "rishikesh", 4, 1500, 5000, "rafting, yoga and the Ganga aarti"},
	{"kyoto", "tokyo", 4, 18000, 45000, "temples to neon on the Shinkansen"},
	{"san-francisco", "tokyo", 4, 900, 2200, "a trans-Pacific food and design trip"},
	{"bengaluru", "kochi", 3, 1800, 5000, "backwaters and spice markets"},
	{"mumbai", "bangkok", 3, 15000, 35000, "street food, islands and night markets"},
	{"bengaluru", "bali", 3, 30000, 70000, "surf, rice terraces and volcano sunrises"},
	{"london", "paris", 3, 150, 450, "a Eurostar weekend"},
	{"frankfurt", "delhi", 3, 600, 1500, "a homecoming trip with friends"},
	{"dubai", "goa", 2, 600, 1800, "a slow beach holiday"},
	{"kochi", "munnar", 2, 1500, 4000, "tea estates and misty hills"},
	{"kolkata", "darjeeling", 2, 2500, 6000, "the toy train and Tiger Hill sunrise"},
	{"delhi", "kathmandu", 2, 9000, 20000, "temples, trekking and momos"},
	{"chennai", "pondicherry", 2, 1000, 3000, "French quarter cafés and Auroville"},
	{"singapore", "sydney", 2, 700, 1600, "harbour walks and coastal drives"},
	{"goa", "hampi", 1, 2000, 5000, "boulders, ruins and coracle rides"},
	{"hampi", "bengaluru", 1, 1500, 4000, "the Deccan heritage trail"},
	{"chandigarh", "shimla", 1, 1500, 4000, "the hill road to the old summer capital"},
	{"shimla", "manali", 1, 2000, 5000, "a slow drive up the Kullu valley"},
	{"manali", "leh", 1, 6000, 15000, "the high passes to Ladakh"},
	{"udaipur", "jaipur", 1, 1500, 4000, "lakes to forts across Rajasthan"},
	{"varanasi", "delhi", 1, 1500, 4000, "the ghats and back"},
	{"new-york", "sao-paulo", 1, 800, 2000, "a first look at South America"},
}

// currencyByCountry prices a trip in the origin country's currency.
var currencyByCountry = map[string]string{
	"IN": "INR", "AE": "AED", "SG": "SGD", "JP": "JPY", "US": "USD", "GB": "GBP",
	"DE": "EUR", "FR": "EUR", "AU": "AUD", "TH": "THB", "ID": "IDR", "NP": "NPR", "BR": "USD",
}

// zeroDecimalCurrencies have no minor unit (ISO 4217 exponent 0).
var zeroDecimalCurrencies = map[string]bool{"JPY": true}
