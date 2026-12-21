package upload

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/labstack/echo/v5"
)

// Handler serves POST /v1/uploads.
type Handler struct {
	service *Service // nil when object storage is not configured
}

// NewHandler wires the upload endpoint. A nil service makes it answer 503.
func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

// RegisterRoutes mounts the upload endpoint onto the given group (typically "/v1").
func (h *Handler) RegisterRoutes(g *echo.Group, requireAuth echo.MiddlewareFunc) {
	g.POST("/uploads", h.CreateUpload, requireAuth)
}

// CreateUpload returns a presigned URL the signed-in user uploads one file to.
func (h *Handler) CreateUpload(c *echo.Context) error {
	ctx := c.Request().Context()
	user, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	if h.service == nil {
		return httpx.Error(c, http.StatusServiceUnavailable, "uploads are not configured")
	}

	var req Request
	if err := httpx.DecodeJSON(c, &req); err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, httpx.ErrUnsupportedMediaType) {
			status = http.StatusUnsupportedMediaType
		}
		return httpx.Error(c, status, err.Error())
	}
	if fields := req.Validate(); fields != nil {
		return httpx.ValidationFailed(c, fields)
	}

	res, err := h.service.Presign(ctx, user.ID, req)
	if err != nil {
		slog.ErrorContext(ctx, "presign upload", "err", err, "user_id", user.ID)
		return httpx.Error(c, http.StatusInternalServerError, "failed to create upload")
	}
	c.Response().Header().Set("Cache-Control", "no-store")
	return c.JSON(http.StatusCreated, res)
}
