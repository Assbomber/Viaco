package trip

import (
	"encoding/base64"
	"errors"
	"strings"
)

// Cursor is the keyset position of the last trip on the previous page.
type Cursor struct {
	DepartureDate Date
	ID            string
}

// Encode returns the opaque, URL-safe form of the cursor.
func (c Cursor) Encode() string {
	return base64.RawURLEncoding.EncodeToString([]byte(c.DepartureDate.String() + "|" + c.ID))
}

// DecodeCursor parses a cursor produced by Cursor.Encode.
func DecodeCursor(s string) (Cursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return Cursor{}, errors.New("invalid cursor")
	}
	date, id, ok := strings.Cut(string(raw), "|")
	if !ok || !isUUID(id) {
		return Cursor{}, errors.New("invalid cursor")
	}
	d, err := ParseDate(date)
	if err != nil {
		return Cursor{}, errors.New("invalid cursor")
	}
	return Cursor{DepartureDate: d, ID: id}, nil
}

// isUUID reports whether s is a canonical, hyphenated UUID.
func isUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i, r := range s {
		switch i {
		case 8, 13, 18, 23:
			if r != '-' {
				return false
			}
		default:
			if !(r >= '0' && r <= '9' || r >= 'a' && r <= 'f' || r >= 'A' && r <= 'F') {
				return false
			}
		}
	}
	return true
}
