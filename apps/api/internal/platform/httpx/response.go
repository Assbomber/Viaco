package httpx

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strings"

	"github.com/labstack/echo/v5"
)

// MaxJSONBodyBytes caps request bodies decoded by DecodeJSON.
const MaxJSONBodyBytes = 64 << 10 // 64 KiB

// ErrorResponse is the JSON error body returned by every API endpoint:
// {"error": "..."}, plus per-field messages for validation failures.
type ErrorResponse struct {
	Error  string            `json:"error"`
	Fields map[string]string `json:"fields,omitempty"`
}

// List is the envelope for collection responses: {"data": [...]}, plus
// next_cursor when another page exists. Data is never null.
type List[T any] struct {
	Data       []T    `json:"data"`
	NextCursor string `json:"next_cursor,omitempty"`
}

// NewList wraps items for a collection response.
func NewList[T any](items []T, nextCursor string) List[T] {
	if items == nil {
		items = []T{}
	}
	return List[T]{Data: items, NextCursor: nextCursor}
}

// Error writes {"error": message} with the given status.
func Error(c *echo.Context, status int, message string) error {
	return c.JSON(status, ErrorResponse{Error: message})
}

// ValidationFailed writes a 422 with a message for each invalid field.
func ValidationFailed(c *echo.Context, fields map[string]string) error {
	return c.JSON(http.StatusUnprocessableEntity, ErrorResponse{Error: "validation failed", Fields: fields})
}

// ErrUnsupportedMediaType is returned by DecodeJSON for non-JSON requests.
var ErrUnsupportedMediaType = errors.New("Content-Type must be application/json")

// DecodeJSON strictly decodes a JSON request body into dst: the request must be
// Content-Type application/json (which cross-site HTML forms cannot send), and
// the body a single JSON value of at most MaxJSONBodyBytes with no unknown
// fields. The returned error is safe to show to the client.
func DecodeJSON(c *echo.Context, dst any) error {
	r := c.Request()
	if mt, _, err := mime.ParseMediaType(r.Header.Get(echo.HeaderContentType)); err != nil || mt != echo.MIMEApplicationJSON {
		return ErrUnsupportedMediaType
	}
	if r.Body == nil {
		return errors.New("request body is required")
	}
	dec := json.NewDecoder(http.MaxBytesReader(c.Response(), r.Body, MaxJSONBodyBytes))
	dec.DisallowUnknownFields()

	if err := dec.Decode(dst); err != nil {
		var syntaxErr *json.SyntaxError
		var typeErr *json.UnmarshalTypeError
		var maxErr *http.MaxBytesError
		switch {
		case errors.Is(err, io.EOF):
			return errors.New("request body is required")
		case errors.As(err, &syntaxErr), errors.Is(err, io.ErrUnexpectedEOF):
			return errors.New("request body is not valid JSON")
		case errors.As(err, &typeErr):
			return fmt.Errorf("field %q has the wrong type", typeErr.Field)
		case errors.As(err, &maxErr):
			return fmt.Errorf("request body must not exceed %d bytes", maxErr.Limit)
		default:
			// e.g. `json: unknown field "x"` or a field's own parse error.
			return fmt.Errorf("invalid request body: %s", strings.TrimPrefix(err.Error(), "json: "))
		}
	}
	if dec.More() {
		return errors.New("request body must contain a single JSON object")
	}
	return nil
}
