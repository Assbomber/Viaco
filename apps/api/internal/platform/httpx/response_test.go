package httpx

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
)

func decode(contentType, body string) error {
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	if contentType != "" {
		req.Header.Set(echo.HeaderContentType, contentType)
	}
	c := echo.New().NewContext(req, httptest.NewRecorder())
	var dst struct {
		Name string `json:"name"`
	}
	return DecodeJSON(c, &dst)
}

func TestDecodeJSON(t *testing.T) {
	cases := []struct {
		name, contentType, body string
		wantErr                 bool
	}{
		{"valid", "application/json", `{"name":"x"}`, false},
		{"valid with charset", "application/json; charset=utf-8", `{"name":"x"}`, false},
		{"empty body", "application/json", ``, true},
		{"malformed", "application/json", `{"name":`, true},
		{"unknown field", "application/json", `{"nope":1}`, true},
		{"trailing value", "application/json", `{"name":"x"}{"name":"y"}`, true},
		{"too large", "application/json", `{"name":"` + strings.Repeat("a", MaxJSONBodyBytes) + `"}`, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if err := decode(tc.contentType, tc.body); (err != nil) != tc.wantErr {
				t.Fatalf("wantErr=%v, got %v", tc.wantErr, err)
			}
		})
	}
}

func TestDecodeJSONRequiresJSONContentType(t *testing.T) {
	for _, ct := range []string{"", "text/plain", "application/x-www-form-urlencoded"} {
		if err := decode(ct, `{"name":"x"}`); !errors.Is(err, ErrUnsupportedMediaType) {
			t.Fatalf("Content-Type %q: expected ErrUnsupportedMediaType, got %v", ct, err)
		}
	}
}
