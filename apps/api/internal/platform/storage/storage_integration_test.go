//go:build integration

package storage

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
)

// Runs against real S3-compatible storage (local RustFS from `make infra-up`):
//
//	STORAGE_ACCESS_KEY_ID=... STORAGE_SECRET_ACCESS_KEY=... go test -tags integration ./internal/platform/storage/
//
// It uses a throwaway bucket and deletes it afterwards.
func TestIntegrationUploadFlow(t *testing.T) {
	key, secret := os.Getenv("STORAGE_ACCESS_KEY_ID"), os.Getenv("STORAGE_SECRET_ACCESS_KEY")
	if key == "" || secret == "" {
		t.Skip("STORAGE_ACCESS_KEY_ID / STORAGE_SECRET_ACCESS_KEY not set")
	}
	endpoint := os.Getenv("STORAGE_ENDPOINT")
	if endpoint == "" {
		endpoint = "localhost:9000"
	}
	bucket := fmt.Sprintf("viaco-it-%d", time.Now().UnixNano())
	const origin = "http://localhost:3000"

	c, err := New(config.StorageConfig{
		Endpoint: endpoint, Region: "us-east-1", Bucket: bucket,
		AccessKeyID: key, SecretAccessKey: secret,
		PublicBaseURL: "http://" + endpoint + "/" + bucket, PresignTTL: 5 * time.Minute,
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Bucket setup is idempotent: create, then run again on the existing bucket.
	for range 2 {
		if err := c.EnsureBucket(ctx, []string{"trip-covers/"}, []string{origin}); err != nil {
			t.Fatalf("EnsureBucket: %v", err)
		}
	}
	t.Cleanup(func() { removeBucket(t, c, bucket) })

	const objKey = "trip-covers/user/cover.webp"
	body := bytes.Repeat([]byte("v"), 2048)

	if _, err := c.Stat(ctx, objKey); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Stat before upload: err = %v, want ErrNotFound", err)
	}

	up, err := c.PresignPut(ctx, objKey, "image/webp", int64(len(body)))
	if err != nil {
		t.Fatal(err)
	}

	t.Run("rejects a different size", func(t *testing.T) {
		if status := put(t, up.URL, "image/webp", body[:100]); status < 400 {
			t.Fatalf("status %d, want 4xx", status)
		}
	})
	t.Run("rejects a different content type", func(t *testing.T) {
		if status := put(t, up.URL, "text/html", body); status < 400 {
			t.Fatalf("status %d, want 4xx", status)
		}
	})
	t.Run("accepts the signed upload", func(t *testing.T) {
		if status := put(t, up.URL, "image/webp", body); status != http.StatusOK {
			t.Fatalf("status %d, want 200", status)
		}
	})

	obj, err := c.Stat(ctx, objKey)
	if err != nil {
		t.Fatalf("Stat after upload: %v", err)
	}
	if obj.Size != int64(len(body)) || obj.ContentType != "image/webp" {
		t.Fatalf("Stat = %+v, want size %d image/webp", obj, len(body))
	}

	t.Run("public prefix is readable anonymously", func(t *testing.T) {
		resp, err := http.Get(c.PublicURL(objKey))
		if err != nil {
			t.Fatal(err)
		}
		got, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK || !bytes.Equal(got, body) {
			t.Fatalf("GET public URL: status %d, %d bytes", resp.StatusCode, len(got))
		}
	})

	t.Run("other prefixes stay private", func(t *testing.T) {
		if _, err := c.s3.PutObject(ctx, &s3.PutObjectInput{
			Bucket: aws.String(bucket), Key: aws.String("private/x.txt"),
			Body: strings.NewReader("secret"), ContentLength: aws.Int64(6),
		}); err != nil {
			t.Fatal(err)
		}
		resp, err := http.Get(c.PublicURL("private/x.txt"))
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusForbidden {
			t.Fatalf("status %d, want 403", resp.StatusCode)
		}
	})

	t.Run("CORS allows browser uploads from the web origin", func(t *testing.T) {
		req, _ := http.NewRequest(http.MethodOptions, up.URL, nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Access-Control-Request-Method", "PUT")
		req.Header.Set("Access-Control-Request-Headers", "content-type")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK || resp.Header.Get("Access-Control-Allow-Origin") != origin {
			t.Fatalf("preflight: status %d, allow-origin %q", resp.StatusCode, resp.Header.Get("Access-Control-Allow-Origin"))
		}
	})
}

func put(t *testing.T, url, contentType string, body []byte) int {
	t.Helper()
	req, err := http.NewRequest(http.MethodPut, url, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", contentType)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	return resp.StatusCode
}

func removeBucket(t *testing.T, c *Client, bucket string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	out, err := c.s3.ListObjectsV2(ctx, &s3.ListObjectsV2Input{Bucket: aws.String(bucket)})
	if err != nil {
		t.Logf("cleanup: list %s: %v", bucket, err)
		return
	}
	for _, o := range out.Contents {
		if _, err := c.s3.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(bucket), Key: o.Key}); err != nil {
			t.Logf("cleanup: delete %s: %v", aws.ToString(o.Key), err)
		}
	}
	if _, err := c.s3.DeleteBucket(ctx, &s3.DeleteBucketInput{Bucket: aws.String(bucket)}); err != nil {
		t.Logf("cleanup: delete bucket %s: %v", bucket, err)
	}
}
