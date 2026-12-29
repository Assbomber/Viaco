// Package upload issues presigned upload URLs for user files and verifies the
// uploaded objects before other features reference them.
//
// Flow: the client asks POST /v1/uploads for a URL, PUTs the file straight to
// object storage, then sends the returned key to the feature that uses it
// (e.g. cover_image_key on POST /v1/trips), which calls Verify.
package upload

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/storage"
	"github.com/google/uuid"
)

// Purpose says what an upload is for; it decides the key prefix and limits.
type Purpose string

const (
	PurposeTripCover Purpose = "trip_cover"
	PurposePostcard  Purpose = "postcard"
)

type rule struct {
	prefix   string            // first key segment; objects under it are publicly readable
	maxBytes int64             // largest accepted file
	types    map[string]string // allowed content type -> file extension
}

var rules = map[Purpose]rule{
	PurposeTripCover: {
		prefix:   "trip-covers",
		maxBytes: 2 << 20, // 2 MiB; the web app compresses photos to fit
		types:    map[string]string{"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"},
	},
	PurposePostcard: {
		prefix:   "postcards",
		maxBytes: 1 << 20, // 1 MiB; the web app resizes and compresses before uploading
		types:    map[string]string{"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"},
	},
}

// PublicPrefixes are the key prefixes whose objects are served publicly.
func PublicPrefixes() []string {
	out := make([]string, 0, len(rules))
	for _, r := range rules {
		out = append(out, r.prefix)
	}
	return out
}

// Storage is the object storage the service signs uploads for.
type Storage interface {
	PresignPut(ctx context.Context, key, contentType string, size int64) (storage.PresignedUpload, error)
	Stat(ctx context.Context, key string) (storage.Object, error)
	PublicURL(key string) string
	Delete(ctx context.Context, key string) error
}

// Request is the body of POST /v1/uploads.
type Request struct {
	Purpose       Purpose `json:"purpose"`
	ContentType   string  `json:"content_type"`
	ContentLength int64   `json:"content_length"`
}

// Response tells the client where and how to upload the file.
type Response struct {
	Key       string            `json:"key"`
	UploadURL string            `json:"upload_url"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers"`
	ExpiresAt time.Time         `json:"expires_at"`
}

// Validate returns a message per invalid field, or nil.
func (r Request) Validate() map[string]string {
	rl, ok := rules[r.Purpose]
	if !ok {
		return map[string]string{"purpose": "is not a supported upload purpose"}
	}
	errs := map[string]string{}
	if _, ok := rl.types[strings.ToLower(r.ContentType)]; !ok {
		errs["content_type"] = "must be one of " + strings.Join(allowedTypes(rl), ", ")
	}
	if r.ContentLength < 1 || r.ContentLength > rl.maxBytes {
		errs["content_length"] = fmt.Sprintf("must be between 1 and %d bytes", rl.maxBytes)
	}
	if len(errs) == 0 {
		return nil
	}
	return errs
}

func allowedTypes(rl rule) []string {
	out := make([]string, 0, len(rl.types))
	for _, t := range []string{"image/jpeg", "image/png", "image/webp"} {
		if _, ok := rl.types[t]; ok {
			out = append(out, t)
		}
	}
	return out
}

// Service signs uploads and verifies uploaded objects.
type Service struct {
	storage Storage
}

// NewService creates a Service backed by the given storage.
func NewService(s Storage) *Service {
	return &Service{storage: s}
}

// Presign returns an upload URL for a new object owned by userID.
// The request must already be validated.
func (s *Service) Presign(ctx context.Context, userID string, req Request) (Response, error) {
	rl := rules[req.Purpose]
	contentType := strings.ToLower(req.ContentType)
	key := fmt.Sprintf("%s/%s/%s.%s", rl.prefix, userID, uuid.NewString(), rl.types[contentType])

	up, err := s.storage.PresignPut(ctx, key, contentType, req.ContentLength)
	if err != nil {
		return Response{}, err
	}
	return Response{Key: key, UploadURL: up.URL, Method: "PUT", Headers: up.Headers, ExpiresAt: up.ExpiresAt}, nil
}

var keyPattern = regexp.MustCompile(`^([a-z-]+)/([0-9a-f-]{36})/[0-9a-f-]{36}\.([a-z]+)$`)

// ErrInvalidKey means the key was not issued to this user for this purpose,
// or the object is missing or does not meet the purpose's limits. Its message
// is safe to show to the client.
type ErrInvalidKey struct{ Reason string }

func (e *ErrInvalidKey) Error() string { return e.Reason }

// Verify checks that key was issued to userID for purpose and that the object
// was uploaded within the purpose's limits.
func (s *Service) Verify(ctx context.Context, userID string, purpose Purpose, key string) error {
	rl := rules[purpose]
	m := keyPattern.FindStringSubmatch(key)
	if m == nil || m[1] != rl.prefix || m[2] != userID {
		return &ErrInvalidKey{Reason: "is not an upload of yours"}
	}

	obj, err := s.storage.Stat(ctx, key)
	if errors.Is(err, storage.ErrNotFound) {
		return &ErrInvalidKey{Reason: "was not uploaded; upload the file first"}
	}
	if err != nil {
		return err
	}
	if ext, ok := rl.types[strings.ToLower(obj.ContentType)]; !ok || ext != m[3] {
		return &ErrInvalidKey{Reason: "has an unsupported file type"}
	}
	if obj.Size < 1 || obj.Size > rl.maxBytes {
		return &ErrInvalidKey{Reason: fmt.Sprintf("must be at most %d bytes", rl.maxBytes)}
	}
	return nil
}

// VerifyTripCover checks a trip cover image key (see Verify).
func (s *Service) VerifyTripCover(ctx context.Context, userID, key string) error {
	return s.Verify(ctx, userID, PurposeTripCover, key)
}

// Delete removes an uploaded object; deleting a missing one succeeds.
func (s *Service) Delete(ctx context.Context, key string) error {
	return s.storage.Delete(ctx, key)
}

// URL is the public URL of an uploaded object.
func (s *Service) URL(key string) string {
	return s.storage.PublicURL(key)
}
