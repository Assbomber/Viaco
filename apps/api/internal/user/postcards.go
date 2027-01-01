package user

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/Assbomber/Viaco/apps/api/internal/upload"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v5"
)

const (
	MaxPostcardsPerCity = 3
	MaxPostcards        = 100
	MaxCaptionLen       = 140
	// reportsToHide distinct reporters take a postcard off the public profile.
	reportsToHide = 3
)

var (
	// ErrPostcardLimit is returned when a user's postcard quota is used up.
	ErrPostcardLimit = errors.New("postcard limit reached")
	// ErrPostcardUsed is returned when an upload already backs a postcard.
	ErrPostcardUsed = errors.New("upload already used")
)

// Postcard is a photo shared from a city in the passport.
type Postcard struct {
	ID        string    `json:"id"`
	CityID    string    `json:"city_id"`
	Key       string    `json:"-"`
	URL       string    `json:"url"`
	Caption   string    `json:"caption"`
	CreatedAt time.Time `json:"created_at"`
	// UnderReview means reports hid it from everyone but its owner.
	UnderReview bool `json:"under_review"`
}

// Photos verifies, serves and removes uploaded images (upload.Service).
type Photos interface {
	Verify(ctx context.Context, userID string, purpose upload.Purpose, key string) error
	URL(key string) string
	Delete(ctx context.Context, key string) error
}

// visiblePostcards fills in URLs and, for the public, keeps only postcards from
// cities in the public passport (so hiding a trip hides its photos too) that
// reports haven't taken down.
func visiblePostcards(all []Postcard, passport []Stamp, own bool, url func(string) string) []Postcard {
	out := []Postcard{}
	for _, p := range all {
		stamped := slices.ContainsFunc(passport, func(s Stamp) bool { return s.City.ID == p.CityID })
		if !own && (!stamped || p.UnderReview) {
			continue
		}
		p.URL = url(p.Key)
		out = append(out, p)
	}
	return out
}

// AddPostcard attaches an uploaded photo to a city the user has been to.
func (h *Handler) AddPostcard(c *echo.Context) error {
	ctx := c.Request().Context()
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	if h.photos == nil {
		return httpx.Error(c, http.StatusServiceUnavailable, "photo sharing is not configured")
	}
	var in struct {
		CityID   string `json:"city_id"`
		ImageKey string `json:"image_key"`
		Caption  string `json:"caption"`
	}
	if ok, err := decode(c, &in); !ok {
		return err
	}
	in.Caption = strings.TrimSpace(in.Caption)
	if utf8.RuneCountInString(in.Caption) > MaxCaptionLen {
		return httpx.ValidationFailed(c, map[string]string{"caption": "must be at most 140 characters"})
	}

	trips, err := h.trips.ListTravelerTrips(ctx, u.ID, maxProfileTrips)
	if err != nil {
		return h.saved(c, err, "")
	}
	passport := achievements(trips, trip.NewDate(h.now().UTC()), u.ID).Passport
	if !slices.ContainsFunc(passport, func(s Stamp) bool { return s.City.ID == in.CityID }) {
		return httpx.ValidationFailed(c, map[string]string{"city_id": "is not stamped in your passport yet"})
	}
	if err := h.photos.Verify(ctx, u.ID, upload.PurposePostcard, in.ImageKey); err != nil {
		var invalid *upload.ErrInvalidKey
		if errors.As(err, &invalid) {
			return httpx.ValidationFailed(c, map[string]string{"image_key": invalid.Reason})
		}
		return h.saved(c, err, "")
	}

	err = h.store.AddPostcard(ctx, u.ID, in.CityID, in.ImageKey, in.Caption)
	switch {
	case errors.Is(err, ErrPostcardLimit):
		return httpx.Error(c, http.StatusConflict, "you've reached the postcard limit; delete one first")
	case errors.Is(err, ErrPostcardUsed):
		return httpx.ValidationFailed(c, map[string]string{"image_key": "is already on a postcard"})
	}
	return h.saved(c, err, "city_id")
}

// DeletePostcard removes the user's postcard and its image.
func (h *Handler) DeletePostcard(c *echo.Context) error {
	ctx := c.Request().Context()
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	if h.photos == nil {
		return httpx.Error(c, http.StatusServiceUnavailable, "photo sharing is not configured")
	}
	id := c.Param("id")
	key, err := h.store.PostcardKey(ctx, u.ID, id)
	if err == nil {
		// The file goes first: if that fails the postcard stays, to be retried.
		err = h.photos.Delete(ctx, key)
	}
	if err == nil {
		err = h.store.DeletePostcard(ctx, u.ID, id)
	}
	return h.postcardResult(c, err)
}

// ReportPostcard flags someone else's postcard.
func (h *Handler) ReportPostcard(c *echo.Context) error {
	ctx := c.Request().Context()
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	id := c.Param("id")
	err := h.store.ReportPostcard(ctx, u.ID, id)
	if err == nil {
		slog.WarnContext(ctx, "postcard reported", "postcard_id", id, "reporter_id", u.ID)
	}
	return h.postcardResult(c, err)
}

func (h *Handler) postcardResult(c *echo.Context, err error) error {
	if errors.Is(err, ErrNotFound) {
		return httpx.Error(c, http.StatusNotFound, "postcard not found")
	}
	return h.saved(c, err, "")
}

// Postcards returns the user's postcards, newest first.
func (s *PostgresStore) Postcards(ctx context.Context, userID string) ([]Postcard, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT p.id::text, p.city_id, p.image_key, p.caption, p.created_at,
		       (SELECT count(*) FROM postcard_reports r WHERE r.postcard_id = p.id) >= $2
		FROM user_postcards p
		WHERE p.user_id = $1
		ORDER BY p.created_at DESC, p.id
	`, userID, reportsToHide)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Postcard, error) {
		var p Postcard
		err := r.Scan(&p.ID, &p.CityID, &p.Key, &p.Caption, &p.CreatedAt, &p.UnderReview)
		return p, err
	})
}

// AddPostcard stores a postcard unless the user's quota is used up.
func (s *PostgresStore) AddPostcard(ctx context.Context, userID, cityID, key, caption string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Serializes one user's adds, so the limits hold.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, userID); err != nil {
			return err
		}
		var total, inCity int
		if err := tx.QueryRow(ctx, `
			SELECT count(*), count(*) FILTER (WHERE city_id = $2) FROM user_postcards WHERE user_id = $1
		`, userID, cityID).Scan(&total, &inCity); err != nil {
			return err
		}
		if total >= MaxPostcards || inCity >= MaxPostcardsPerCity {
			return ErrPostcardLimit
		}
		tag, err := tx.Exec(ctx, `
			INSERT INTO user_postcards (user_id, city_id, image_key, caption)
			VALUES ($1, $2, $3, $4) ON CONFLICT (image_key) DO NOTHING
		`, userID, cityID, key, caption)
		if err == nil && tag.RowsAffected() == 0 {
			return ErrPostcardUsed
		}
		return cityError("add postcard", err)
	})
}

// PostcardKey returns the image key of one of the user's postcards.
func (s *PostgresStore) PostcardKey(ctx context.Context, userID, id string) (string, error) {
	if uuid.Validate(id) != nil {
		return "", ErrNotFound
	}
	var key string
	err := s.pool.QueryRow(ctx, `SELECT image_key FROM user_postcards WHERE id = $1 AND user_id = $2`, id, userID).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return key, err
}

// DeletePostcard removes one of the user's postcards.
func (s *PostgresStore) DeletePostcard(ctx context.Context, userID, id string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM user_postcards WHERE id = $1 AND user_id = $2`, id, userID)
	return err
}

// ReportPostcard records one report per person; owners can't report their own.
func (s *PostgresStore) ReportPostcard(ctx context.Context, reporterID, id string) error {
	if uuid.Validate(id) != nil {
		return ErrNotFound
	}
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_postcards WHERE id = $1 AND user_id <> $2)`,
		id, reporterID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrNotFound
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO postcard_reports (postcard_id, reporter_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
	`, id, reporterID)
	return err
}
