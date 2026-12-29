// Package storage talks to S3-compatible object storage (AWS S3, Cloudflare
// R2, Backblaze B2, Google Cloud Storage's S3 mode, RustFS locally, ...)
// through the official AWS SDK. Browsers upload straight to the bucket with
// presigned URLs; the API only signs requests and checks objects, never
// proxies file bytes.
package storage

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
)

// ErrNotFound is returned by Stat when the object does not exist.
var ErrNotFound = errors.New("object not found")

// Object is the metadata Stat reports for a stored object.
type Object struct {
	Size        int64
	ContentType string
}

// PresignedUpload is a short-lived URL the browser PUTs the file to. Headers
// are part of the signature and must be sent exactly as given.
type PresignedUpload struct {
	URL       string
	Headers   map[string]string
	ExpiresAt time.Time
}

// Client signs uploads to, and reads metadata from, one bucket.
type Client struct {
	s3         *s3.Client
	presign    *s3.PresignClient
	bucket     string
	region     string
	publicBase string
	presignTTL time.Duration
}

// New creates a client for cfg.Bucket. It does not contact the server.
func New(cfg config.StorageConfig) (*Client, error) {
	endpoint, err := endpointURL(cfg.Endpoint, cfg.UseSSL)
	if err != nil {
		return nil, err
	}
	region := cfg.Region
	if region == "" {
		region = "us-east-1"
	}

	client := s3.New(s3.Options{
		Region:       region,
		BaseEndpoint: aws.String(endpoint),
		Credentials: aws.NewCredentialsCache(
			credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, "")),
		// AWS serves buckets as subdomains; most S3-compatible servers
		// (RustFS, MinIO, Ceph, a local endpoint) expect /bucket/key paths.
		UsePathStyle: !isAWSHost(cfg.Endpoint),
		// The SDK adds CRC checksums to every request by default (since
		// early 2025), which several S3-compatible providers reject. Only
		// send and verify them when an operation requires it.
		RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
		ResponseChecksumValidation: aws.ResponseChecksumValidationWhenRequired,
		HTTPClient:                 tracedHTTPClient(),
	})

	return &Client{
		s3:         client,
		presign:    s3.NewPresignClient(client),
		bucket:     cfg.Bucket,
		region:     region,
		publicBase: strings.TrimRight(cfg.PublicBaseURL, "/"),
		presignTTL: cfg.PresignTTL,
	}, nil
}

// PresignPut signs a PUT of exactly size bytes of contentType to key. Both
// headers are part of the signature, so the storage rejects any other size
// or type.
func (c *Client) PresignPut(ctx context.Context, key, contentType string, size int64) (PresignedUpload, error) {
	req, err := c.presign.PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket:        aws.String(c.bucket),
		Key:           aws.String(key),
		ContentType:   aws.String(contentType),
		ContentLength: aws.Int64(size),
	}, s3.WithPresignExpires(c.presignTTL))
	if err != nil {
		return PresignedUpload{}, fmt.Errorf("presign put %s: %w", key, err)
	}
	// Browsers set Content-Length from the body themselves and refuse to send it explicitly.
	return PresignedUpload{
		URL:       req.URL,
		Headers:   map[string]string{"Content-Type": contentType},
		ExpiresAt: time.Now().Add(c.presignTTL).UTC(),
	}, nil
}

// Stat returns the object's size and content type, or ErrNotFound.
func (c *Client) Stat(ctx context.Context, key string) (Object, error) {
	out, err := c.s3.HeadObject(ctx, &s3.HeadObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		if isStatus(err, http.StatusNotFound) {
			return Object{}, ErrNotFound
		}
		return Object{}, fmt.Errorf("stat %s: %w", key, err)
	}
	return Object{Size: aws.ToInt64(out.ContentLength), ContentType: aws.ToString(out.ContentType)}, nil
}

// Delete removes the object. S3 reports success for a key that doesn't exist.
func (c *Client) Delete(ctx context.Context, key string) error {
	if _, err := c.s3.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	}); err != nil {
		return fmt.Errorf("delete %s: %w", key, err)
	}
	return nil
}

// PublicURL is where a public object is served from (the bucket or a CDN in front of it).
func (c *Client) PublicURL(key string) string {
	return c.publicBase + "/" + key
}

// EnsureBucket creates the bucket if needed, makes the given key prefixes
// publicly readable and allows browser uploads from corsOrigins. For local
// development only: in production the bucket is provisioned with the infra
// (providers differ here, e.g. R2 sets public access and CORS in its dashboard).
func (c *Client) EnsureBucket(ctx context.Context, publicPrefixes, corsOrigins []string) error {
	_, err := c.s3.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: aws.String(c.bucket)})
	switch {
	case isStatus(err, http.StatusNotFound):
		in := &s3.CreateBucketInput{Bucket: aws.String(c.bucket)}
		// us-east-1 is the default location and must not be sent explicitly.
		if c.region != "us-east-1" {
			in.CreateBucketConfiguration = &types.CreateBucketConfiguration{
				LocationConstraint: types.BucketLocationConstraint(c.region),
			}
		}
		if _, err := c.s3.CreateBucket(ctx, in); err != nil {
			return fmt.Errorf("create bucket %s: %w", c.bucket, err)
		}
	case err != nil:
		return fmt.Errorf("check bucket %s: %w", c.bucket, err)
	}

	if len(publicPrefixes) > 0 {
		resources := make([]string, len(publicPrefixes))
		for i, p := range publicPrefixes {
			resources[i] = strconv.Quote("arn:aws:s3:::" + c.bucket + "/" + strings.TrimSuffix(p, "/") + "/*")
		}
		policy := `{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":["*"]},` +
			`"Action":["s3:GetObject"],"Resource":[` + strings.Join(resources, ",") + `]}]}`
		if _, err := c.s3.PutBucketPolicy(ctx, &s3.PutBucketPolicyInput{
			Bucket: aws.String(c.bucket),
			Policy: aws.String(policy),
		}); err != nil {
			return fmt.Errorf("set bucket policy: %w", err)
		}
	}

	if len(corsOrigins) > 0 {
		if _, err := c.s3.PutBucketCors(ctx, &s3.PutBucketCorsInput{
			Bucket: aws.String(c.bucket),
			CORSConfiguration: &types.CORSConfiguration{CORSRules: []types.CORSRule{{
				AllowedOrigins: corsOrigins,
				AllowedMethods: []string{http.MethodPut, http.MethodGet, http.MethodHead},
				AllowedHeaders: []string{"*"},
				ExposeHeaders:  []string{"ETag"},
				MaxAgeSeconds:  aws.Int32(3600),
			}}},
		}); err != nil {
			return fmt.Errorf("set bucket cors: %w", err)
		}
	}
	return nil
}

// endpointURL turns the configured host[:port] into the SDK's base URL.
func endpointURL(endpoint string, useSSL bool) (string, error) {
	if endpoint == "" || strings.Contains(endpoint, "://") || strings.Contains(endpoint, "/") {
		return "", fmt.Errorf("storage endpoint must be host[:port] without scheme or path, got %q", endpoint)
	}
	if useSSL {
		return "https://" + endpoint, nil
	}
	return "http://" + endpoint, nil
}

// isAWSHost reports whether the endpoint is Amazon S3 itself.
func isAWSHost(endpoint string) bool {
	host, _, _ := strings.Cut(endpoint, ":")
	return strings.HasSuffix(host, ".amazonaws.com") || strings.HasSuffix(host, ".amazonaws.com.cn")
}

// isStatus reports whether err is an HTTP error response with the given status.
func isStatus(err error, status int) bool {
	var re *awshttp.ResponseError
	return errors.As(err, &re) && re.HTTPStatusCode() == status
}

// tracedHTTPClient is the SDK's default HTTP client with tracing: storage
// calls (HEAD on trip create, bucket setup) show up as child spans of the API
// request, named "storage METHOD", with timing and status.
func tracedHTTPClient() *http.Client {
	const timeout = 30 * time.Second
	base := awshttp.NewBuildableClient().WithTimeout(timeout)
	return &http.Client{
		Timeout: timeout,
		Transport: otelhttp.NewTransport(base.GetTransport(),
			otelhttp.WithSpanNameFormatter(func(_ string, r *http.Request) string {
				return "storage " + r.Method
			}),
		),
	}
}
