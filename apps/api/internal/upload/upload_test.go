package upload

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/storage"
)

const userID = "11111111-1111-1111-1111-111111111111"

type fakeStorage struct {
	objects   map[string]storage.Object
	presigned string // last presigned key
}

func (f *fakeStorage) PresignPut(_ context.Context, key, contentType string, _ int64) (storage.PresignedUpload, error) {
	f.presigned = key
	return storage.PresignedUpload{
		URL:       "https://s3.test/" + key,
		Headers:   map[string]string{"Content-Type": contentType},
		ExpiresAt: time.Now().Add(time.Minute),
	}, nil
}

func (f *fakeStorage) Stat(_ context.Context, key string) (storage.Object, error) {
	obj, ok := f.objects[key]
	if !ok {
		return storage.Object{}, storage.ErrNotFound
	}
	return obj, nil
}

func (f *fakeStorage) PublicURL(key string) string { return "https://cdn.test/" + key }

func (f *fakeStorage) Delete(_ context.Context, key string) error {
	delete(f.objects, key)
	return nil
}

func TestRequestValidate(t *testing.T) {
	valid := Request{Purpose: PurposeTripCover, ContentType: "image/webp", ContentLength: 1024}
	if errs := valid.Validate(); errs != nil {
		t.Fatalf("expected valid, got %v", errs)
	}
	cases := map[string]Request{
		"purpose":        {Purpose: "avatar", ContentType: "image/webp", ContentLength: 1},
		"content_type":   {Purpose: PurposeTripCover, ContentType: "text/html", ContentLength: 1},
		"content_length": {Purpose: PurposeTripCover, ContentType: "image/png", ContentLength: 2<<20 + 1},
	}
	// Postcards have a tighter limit than covers.
	big := Request{Purpose: PurposePostcard, ContentType: "image/webp", ContentLength: 1<<20 + 1}
	if errs := big.Validate(); errs["content_length"] == "" {
		t.Errorf("expected a postcard over 1 MiB to be rejected, got %v", errs)
	}
	for field, req := range cases {
		if errs := req.Validate(); errs[field] == "" {
			t.Errorf("expected an error on %q, got %v", field, errs)
		}
	}
}

func TestPresignKeyIsScopedToUser(t *testing.T) {
	store := &fakeStorage{}
	res, err := NewService(store).Presign(context.Background(), userID,
		Request{Purpose: PurposeTripCover, ContentType: "IMAGE/WEBP", ContentLength: 10})
	if err != nil {
		t.Fatal(err)
	}
	pattern := regexp.MustCompile(`^trip-covers/` + userID + `/[0-9a-f-]{36}\.webp$`)
	if !pattern.MatchString(res.Key) || res.Method != "PUT" || res.Headers["Content-Type"] != "image/webp" {
		t.Fatalf("unexpected response %+v", res)
	}
}

func TestVerify(t *testing.T) {
	key := "trip-covers/" + userID + "/22222222-2222-2222-2222-222222222222.webp"
	store := &fakeStorage{objects: map[string]storage.Object{
		key: {Size: 2048, ContentType: "image/webp"},
		"trip-covers/" + userID + "/33333333-3333-3333-3333-333333333333.webp": {Size: 2048, ContentType: "text/html"},
		"trip-covers/" + userID + "/44444444-4444-4444-4444-444444444444.png":  {Size: 2<<20 + 1, ContentType: "image/png"},
	}}
	svc := NewService(store)

	if err := svc.VerifyTripCover(context.Background(), userID, key); err != nil {
		t.Fatalf("expected valid upload, got %v", err)
	}

	cases := map[string]struct{ user, key, reason string }{
		"other user's key": {"99999999-9999-9999-9999-999999999999", key, "not an upload of yours"},
		"wrong prefix":     {userID, strings.Replace(key, "trip-covers", "avatars", 1), "not an upload of yours"},
		"path traversal":   {userID, "trip-covers/" + userID + "/../x.webp", "not an upload of yours"},
		"not uploaded":     {userID, "trip-covers/" + userID + "/55555555-5555-5555-5555-555555555555.webp", "was not uploaded"},
		"wrong type":       {userID, "trip-covers/" + userID + "/33333333-3333-3333-3333-333333333333.webp", "unsupported file type"},
		"too large":        {userID, "trip-covers/" + userID + "/44444444-4444-4444-4444-444444444444.png", "at most"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			err := svc.VerifyTripCover(context.Background(), tc.user, tc.key)
			var invalid *ErrInvalidKey
			if !errors.As(err, &invalid) || !strings.Contains(invalid.Reason, tc.reason) {
				t.Fatalf("expected ErrInvalidKey containing %q, got %v", tc.reason, err)
			}
		})
	}
}
