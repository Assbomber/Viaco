package config

import (
	"fmt"
	"os"
	"strconv"
	"time"

	configfiles "github.com/Assbomber/Viaco/apps/api/config"
	"github.com/joho/godotenv"
	"gopkg.in/yaml.v3"
)

// Config holds all runtime configuration for the API server.
// Non-secret defaults come from config/<env>.yaml; secrets and overrides come from env vars.
type Config struct {
	Env       string          `yaml:"-"`
	Server    ServerConfig    `yaml:"server"`
	Web       WebConfig       `yaml:"web"`
	Database  DatabaseConfig  `yaml:"database"`
	Auth      AuthConfig      `yaml:"auth"`
	Telemetry TelemetryConfig `yaml:"telemetry"`
	Storage   StorageConfig   `yaml:"storage"`
}

// StorageConfig points at S3-compatible object storage for user uploads.
// Uploads are disabled when Endpoint or the credentials are empty.
type StorageConfig struct {
	Endpoint        string        `yaml:"endpoint"` // host[:port], no scheme
	Region          string        `yaml:"region"`
	Bucket          string        `yaml:"bucket"`
	UseSSL          bool          `yaml:"use_ssl"`
	AccessKeyID     string        `yaml:"-"`
	SecretAccessKey string        `yaml:"-"`
	PublicBaseURL   string        `yaml:"public_base_url"` // where public objects are served, e.g. a CDN
	PresignTTL      time.Duration `yaml:"presign_ttl"`
	// EnsureBucket creates and configures the bucket on startup (local dev only).
	EnsureBucket bool `yaml:"ensure_bucket"`
}

// Enabled reports whether uploads can be served.
func (s StorageConfig) Enabled() bool {
	return s.Endpoint != "" && s.Bucket != "" && s.AccessKeyID != "" && s.SecretAccessKey != ""
}

type ServerConfig struct {
	Port              string        `yaml:"port"`
	ReadHeaderTimeout time.Duration `yaml:"read_header_timeout"`
	ShutdownTimeout   time.Duration `yaml:"shutdown_timeout"`
}

type WebConfig struct {
	URL string `yaml:"url"`
}

type DatabaseConfig struct {
	URL             string        `yaml:"-"`
	MaxConns        int32         `yaml:"max_conns"`
	MinConns        int32         `yaml:"min_conns"`
	MaxConnLifetime time.Duration `yaml:"max_conn_lifetime"`
}

type AuthConfig struct {
	SessionTTL   time.Duration     `yaml:"session_ttl"`
	CookieName   string            `yaml:"cookie_name"`
	CookieSecure bool              `yaml:"cookie_secure"`
	Google       GoogleOAuthConfig `yaml:"google"`
}

type GoogleOAuthConfig struct {
	ClientID     string `yaml:"-"`
	ClientSecret string `yaml:"-"`
	RedirectURL  string `yaml:"redirect_url"`
}

type TelemetryConfig struct {
	Enabled      bool   `yaml:"enabled"`
	ServiceName  string `yaml:"service_name"`
	OTLPEndpoint string `yaml:"otlp_endpoint"`
	Insecure     bool   `yaml:"insecure"`
}

// Load reads config/<APP_ENV>.yaml (defaulting APP_ENV to "dev"),
// loads .env in dev mode if present, and applies environment variable overrides.
func Load() (Config, error) {
	env := os.Getenv("APP_ENV")
	if env == "" {
		env = "dev"
	}

	if env == "dev" {
		// Load the first .env found (apps/api/.env or repo root ../../.env).
		// Note: godotenv.Load(a, b) aborts on the first missing file, so we check each separately.
		for _, p := range []string{".env", "../../.env"} {
			if err := godotenv.Load(p); err == nil {
				break
			}
		}
	}

	data, err := readConfigFile(env)
	if err != nil {
		return Config{}, err
	}

	var cfg Config
	if err := yaml.Unmarshal(data, &cfg); err != nil {
		return Config{}, fmt.Errorf("parse %s config: %w", env, err)
	}
	cfg.Env = env

	if err := applyEnvOverrides(&cfg); err != nil {
		return Config{}, err
	}

	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}

	return cfg, nil
}

func readConfigFile(env string) ([]byte, error) {
	if customPath := os.Getenv("CONFIG_FILE"); customPath != "" {
		data, err := os.ReadFile(customPath)
		if err != nil {
			return nil, fmt.Errorf("read CONFIG_FILE %q: %w", customPath, err)
		}
		return data, nil
	}

	switch env {
	case "dev", "prod":
		data, err := configfiles.Files.ReadFile(env + ".yaml")
		if err != nil {
			return nil, fmt.Errorf("read embedded %s.yaml: %w", env, err)
		}
		return data, nil
	default:
		return nil, fmt.Errorf("unsupported APP_ENV %q (expected \"dev\" or \"prod\")", env)
	}
}

func applyEnvOverrides(cfg *Config) error {
	if v := os.Getenv("API_PORT"); v != "" {
		cfg.Server.Port = v
	}
	if v := os.Getenv("WEB_URL"); v != "" {
		cfg.Web.URL = v
	}
	if v := os.Getenv("DATABASE_URL"); v != "" {
		cfg.Database.URL = v
	}
	if v := os.Getenv("GOOGLE_CLIENT_ID"); v != "" {
		cfg.Auth.Google.ClientID = v
	}
	if v := os.Getenv("GOOGLE_CLIENT_SECRET"); v != "" {
		cfg.Auth.Google.ClientSecret = v
	}
	if v := os.Getenv("GOOGLE_REDIRECT_URL"); v != "" {
		cfg.Auth.Google.RedirectURL = v
	}
	if v := os.Getenv("COOKIE_SECURE"); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return fmt.Errorf("invalid COOKIE_SECURE %q: %w", v, err)
		}
		cfg.Auth.CookieSecure = b
	}
	if v := os.Getenv("OTEL_ENABLED"); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return fmt.Errorf("invalid OTEL_ENABLED %q: %w", v, err)
		}
		cfg.Telemetry.Enabled = b
	}
	if v := os.Getenv("OTEL_SERVICE_NAME"); v != "" {
		cfg.Telemetry.ServiceName = v
	}
	if v := os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT"); v != "" {
		cfg.Telemetry.OTLPEndpoint = v
	}
	if v := os.Getenv("STORAGE_ENDPOINT"); v != "" {
		cfg.Storage.Endpoint = v
	}
	if v := os.Getenv("STORAGE_REGION"); v != "" {
		cfg.Storage.Region = v
	}
	if v := os.Getenv("STORAGE_BUCKET"); v != "" {
		cfg.Storage.Bucket = v
	}
	if v := os.Getenv("STORAGE_USE_SSL"); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return fmt.Errorf("invalid STORAGE_USE_SSL %q: %w", v, err)
		}
		cfg.Storage.UseSSL = b
	}
	if v := os.Getenv("STORAGE_PUBLIC_BASE_URL"); v != "" {
		cfg.Storage.PublicBaseURL = v
	}
	cfg.Storage.AccessKeyID = os.Getenv("STORAGE_ACCESS_KEY_ID")
	cfg.Storage.SecretAccessKey = os.Getenv("STORAGE_SECRET_ACCESS_KEY")
	return nil
}

// Validate checks that required fields are present and sensible.
func (c Config) Validate() error {
	if c.Server.Port == "" {
		return fmt.Errorf("server.port is required")
	}
	if c.Web.URL == "" {
		return fmt.Errorf("web.url is required")
	}
	if c.Auth.SessionTTL <= 0 {
		return fmt.Errorf("auth.session_ttl must be positive")
	}
	if c.Auth.CookieName == "" {
		return fmt.Errorf("auth.cookie_name is required")
	}
	if c.Storage.Enabled() {
		if c.Storage.PublicBaseURL == "" {
			return fmt.Errorf("storage.public_base_url is required when storage is enabled")
		}
		if c.Storage.PresignTTL <= 0 || c.Storage.PresignTTL > time.Hour {
			return fmt.Errorf("storage.presign_ttl must be between 0 and 1h")
		}
	}
	if c.Env == "prod" {
		if c.Storage.EnsureBucket {
			return fmt.Errorf("storage.ensure_bucket must be false in prod")
		}
		if c.Database.URL == "" {
			return fmt.Errorf("DATABASE_URL is required in prod")
		}
		if !c.Auth.CookieSecure {
			return fmt.Errorf("auth.cookie_secure must be true in prod")
		}
	}
	return nil
}
