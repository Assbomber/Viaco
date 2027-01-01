package httpx

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v5"
)

// Decode reads a JSON body with DecodeJSON. When it can't, ok is false and the
// error response has been written; return err from the handler.
func Decode(c *echo.Context, dst any) (ok bool, err error) {
	if err := DecodeJSON(c, dst); err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, ErrUnsupportedMediaType) {
			status = http.StatusUnsupportedMediaType
		}
		return false, Error(c, status, err.Error())
	}
	return true, nil
}

// NoStore keeps a response about one user out of every cache, including CDNs
// and proxies in front of the API.
func NoStore(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c *echo.Context) error {
		c.Response().Header().Set("Cache-Control", "private, no-store")
		return next(c)
	}
}
