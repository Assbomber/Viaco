package geonames

import (
	"strings"
	"testing"
)

// Rows in the cities dump format (trimmed alternate names).
const citiesDump = "1275339\tMumbai\tMumbai\tBOM,Bombay,Mumbaî\t19.07283\t72.88261\tP\tPPLA\tIN\t\t16\t22\t\t\t12691836\t\t8\tAsia/Kolkata\t2024-01-01\n" +
	"1262463\tMunnar\tMunnar\t\t10.08818\t77.06239\tP\tPPL\tIN\t\t13\t\t\t\t\t\t1500\tAsia/Kolkata\t2024-01-01\n" +
	"6946672\tSão Paulo\tSao Paulo\t\t38.9\t-9.1\tP\tPPLX\tPT\t\t14\t\t\t\t2728\t\t10\tEurope/Lisbon\t2024-01-01\n"

func TestReadCities(t *testing.T) {
	places, err := ReadCities(strings.NewReader(citiesDump))
	if err != nil {
		t.Fatal(err)
	}
	if len(places) != 2 {
		t.Fatalf("got %d places, want 2 (the PPLX city section is skipped)", len(places))
	}
	m := places[0]
	if m.ID != 1275339 || m.Name != "Mumbai" || m.CountryCode != "IN" || m.Admin1Key() != "IN.16" ||
		m.Population != 12691836 || m.Latitude != 19.07283 || m.FeatureCode != "PPLA" {
		t.Errorf("unexpected place: %+v", m)
	}
	if places[1].Population != 0 {
		t.Errorf("empty population should be zero: %+v", places[1])
	}
}

func TestReadCitiesRejectsMalformedRows(t *testing.T) {
	for _, row := range []string{
		"1\tToo\tfew\tcolumns\n",
		strings.Replace(citiesDump[:strings.Index(citiesDump, "\n")+1], "19.07283", "north", 1),
	} {
		if _, err := ReadCities(strings.NewReader(row)); err == nil {
			t.Errorf("want an error for %q", row)
		}
	}
}

func TestReadAdmin1(t *testing.T) {
	names, err := ReadAdmin1(strings.NewReader("IN.19\tKarnataka\tKarnataka\t1267701\nID.02\tBali\tBali\t1650535\n"))
	if err != nil {
		t.Fatal(err)
	}
	if names["IN.19"] != "Karnataka" || names["ID.02"] != "Bali" {
		t.Errorf("got %v", names)
	}
}

// Rows in the alternate names V2 format, as GeoNames lists them for Mumbai.
const altNamesDump = "1\t1275339\ten\tMumbai\t1\t\t\t\t\t\n" +
	"2\t1275339\tlink\thttps://en.wikipedia.org/wiki/Mumbai\t\t\t\t\t\t\n" +
	"3\t1275339\ten\tBombay\t\t\t\t1\t\t\n" +
	"4\t1275339\tzh\t孟买\t\t\t\t\t\t\n" +
	"5\t1275339\t\tMumbaî\t\t\t\t\t\t\n" +
	"6\t1275339\tiata\tBOM\t\t\t\t\t\t\n" +
	"7\t1262463\ten\tMunnar\t\t\t\t\t\t\n"

func TestReadAlternateNames(t *testing.T) {
	names, err := ReadAlternateNames(strings.NewReader(altNamesDump),
		map[string]bool{"en": true}, map[int64]bool{1275339: true})
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(names[1275339], "|"); got != "Mumbai|Bombay" {
		t.Errorf("Mumbai's names = %q, want the English names only", got)
	}
	if _, ok := names[1262463]; ok {
		t.Error("a place outside places should be skipped")
	}
	if _, err := ReadAlternateNames(strings.NewReader("1\t2\ten\n"), nil, nil); err == nil {
		t.Error("want an error for a short row")
	}
}
