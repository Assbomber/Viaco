package storage

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
)

func TestEndpointURL(t *testing.T) {
	tests := []struct {
		endpoint string
		ssl      bool
		want     string
		wantErr  bool
	}{
		{"localhost:9000", false, "http://localhost:9000", false},
		{"abc.r2.cloudflarestorage.com", true, "https://abc.r2.cloudflarestorage.com", false},
		{"", true, "", true},
		{"https://s3.amazonaws.com", true, "", true},
		{"localhost:9000/bucket", false, "", true},
	}
	for _, tt := range tests {
		got, err := endpointURL(tt.endpoint, tt.ssl)
		if (err != nil) != tt.wantErr || got != tt.want {
			t.Errorf("endpointURL(%q, %v) = %q, %v; want %q, err=%v", tt.endpoint, tt.ssl, got, err, tt.want, tt.wantErr)
		}
	}
}

func TestIsAWSHost(t *testing.T) {
	for endpoint, want := range map[string]bool{
		"s3.ap-south-1.amazonaws.com":      true,
		"s3.amazonaws.com:443":             true,
		"s3.cn-north-1.amazonaws.com.cn":   true,
		"localhost:9000":                   false,
		"abc.r2.cloudflarestorage.com":     false,
		"s3.us-west-004.backblazeb2.com":   false,
		"notamazonaws.com.example.org:443": false,
	} {
		if got := isAWSHost(endpoint); got != want {
			t.Errorf("isAWSHost(%q) = %v, want %v", endpoint, got, want)
		}
	}
}

// Presigning is local (no network): check the URL shape and that size and
// type are part of the signature, so the storage enforces them.
func TestPresignPutSignsSizeAndType(t *testing.T) {
	tests := []struct {
		name     string
		endpoint string
		ssl      bool
		wantHost string
		wantPath string
	}{
		{"path style for S3-compatible servers", "localhost:9000", false, "localhost:9000", "/viaco-media/trip-covers/u/abc.webp"},
		{"virtual-hosted style for AWS", "s3.ap-south-1.amazonaws.com", true, "viaco-media.s3.ap-south-1.amazonaws.com", "/trip-covers/u/abc.webp"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c, err := New(config.StorageConfig{
				Endpoint: tt.endpoint, UseSSL: tt.ssl, Region: "ap-south-1", Bucket: "viaco-media",
				AccessKeyID: "key", SecretAccessKey: "secret",
				PublicBaseURL: "https://cdn.example.com/", PresignTTL: 10 * time.Minute,
			})
			if err != nil {
				t.Fatal(err)
			}
			up, err := c.PresignPut(context.Background(), "trip-covers/u/abc.webp", "image/webp", 1234)
			if err != nil {
				t.Fatal(err)
			}
			u, err := url.Parse(up.URL)
			if err != nil {
				t.Fatal(err)
			}
			if u.Host != tt.wantHost || u.Path != tt.wantPath {
				t.Errorf("url = %s, want host %s path %s", up.URL, tt.wantHost, tt.wantPath)
			}
			q := u.Query()
			signed := strings.Split(q.Get("X-Amz-SignedHeaders"), ";")
			for _, h := range []string{"content-length", "content-type", "host"} {
				if !contains(signed, h) {
					t.Errorf("signed headers %v missing %q", signed, h)
				}
			}
			if q.Get("X-Amz-Expires") != "600" {
				t.Errorf("X-Amz-Expires = %q, want 600", q.Get("X-Amz-Expires"))
			}
			if strings.Contains(strings.ToLower(up.URL), "checksum") {
				t.Errorf("presigned URL should not require a checksum: %s", up.URL)
			}
			if len(up.Headers) != 1 || up.Headers["Content-Type"] != "image/webp" {
				t.Errorf("headers = %v, want only Content-Type", up.Headers)
			}
			if got := c.PublicURL("trip-covers/u/abc.webp"); got != "https://cdn.example.com/trip-covers/u/abc.webp" {
				t.Errorf("PublicURL = %s", got)
			}
		})
	}
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}
