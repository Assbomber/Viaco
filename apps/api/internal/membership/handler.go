package membership

import (
	"context"
	"errors"
	"log/slog"
	"net/http"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/chat"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/labstack/echo/v5"
)

// Handler serves the join request and crew endpoints.
type Handler struct {
	store  Store
	events chat.Publisher
}

// NewHandler wires the membership handlers.
func NewHandler(store Store, events chat.Publisher) *Handler {
	return &Handler{store: store, events: events}
}

// RegisterRoutes mounts membership endpoints onto the given route group
// (typically "/v1"). All of them act as the signed-in user.
func (h *Handler) RegisterRoutes(g *echo.Group, requireAuth echo.MiddlewareFunc) {
	private := []echo.MiddlewareFunc{requireAuth, httpx.NoStore}
	g.GET("/trips/:id/membership", h.GetMembership, private...)
	g.POST("/trips/:id/join-requests", h.RequestToJoin, private...)
	g.GET("/trips/:id/join-requests", h.ListRequests, private...)
	g.DELETE("/trips/:id/join-requests/mine", h.asSelf(Store.Withdraw), private...)
	g.POST("/trips/:id/join-requests/:userId/approve", h.asHost(Store.Approve), private...)
	g.POST("/trips/:id/join-requests/:userId/decline", h.asHost(Store.Decline), private...)
	g.GET("/trips/:id/members", h.ListMembers, private...)
	g.DELETE("/trips/:id/members/me", h.asSelf(Store.Leave), private...)
	g.DELETE("/trips/:id/members/:userId", h.asHost(Store.Remove), private...)
}

// GetMembership returns the signed-in user's relationship with a trip.
func (h *Handler) GetMembership(c *echo.Context) error {
	return withUser(c, func(userID string) error {
		v, err := h.store.Viewer(c.Request().Context(), c.Param("id"), userID)
		if err != nil {
			return fail(c, err, "get membership")
		}
		return c.JSON(http.StatusOK, v)
	})
}

// RequestToJoin asks the host for a seat, with a first message.
func (h *Handler) RequestToJoin(c *echo.Context) error {
	var in struct {
		ClientMsgID string `json:"client_msg_id"`
		Message     string `json:"message"`
	}
	if ok, err := httpx.Decode(c, &in); !ok {
		return err
	}
	if fields := chat.ValidateMessage(in.ClientMsgID, &in.Message, "message"); fields != nil {
		return httpx.ValidationFailed(c, fields)
	}
	return withUser(c, func(userID string) error {
		ctx := c.Request().Context()
		events, err := h.store.Request(ctx, c.Param("id"), userID, in.ClientMsgID, in.Message)
		return h.changed(c, events, err)
	})
}

// ListRequests returns the pending requests of the host's trip.
func (h *Handler) ListRequests(c *echo.Context) error {
	return withUser(c, func(userID string) error {
		list, err := h.store.Requests(c.Request().Context(), c.Param("id"), userID)
		if err != nil {
			return fail(c, err, "list join requests")
		}
		return c.JSON(http.StatusOK, httpx.NewList(list, ""))
	})
}

// ListMembers returns a trip's crew, to the crew.
func (h *Handler) ListMembers(c *echo.Context) error {
	return withUser(c, func(userID string) error {
		list, err := h.store.Crew(c.Request().Context(), c.Param("id"), userID)
		if err != nil {
			return fail(c, err, "list members")
		}
		return c.JSON(http.StatusOK, httpx.NewList(list, ""))
	})
}

// asSelf handles a traveler changing their own membership.
func (h *Handler) asSelf(action func(Store, context.Context, string, string) ([]chat.Event, error)) echo.HandlerFunc {
	return func(c *echo.Context) error {
		return withUser(c, func(userID string) error {
			events, err := action(h.store, c.Request().Context(), c.Param("id"), userID)
			return h.changed(c, events, err)
		})
	}
}

// asHost handles the host changing a traveler's membership.
func (h *Handler) asHost(action func(Store, context.Context, string, string, string) ([]chat.Event, error)) echo.HandlerFunc {
	return func(c *echo.Context) error {
		return withUser(c, func(userID string) error {
			events, err := action(h.store, c.Request().Context(), c.Param("id"), userID, c.Param("userId"))
			return h.changed(c, events, err)
		})
	}
}

// changed answers a write with 204 and announces it.
func (h *Handler) changed(c *echo.Context, events []chat.Event, err error) error {
	if err != nil {
		return fail(c, err, "update membership")
	}
	for _, ev := range events {
		h.events.Publish(c.Request().Context(), ev)
	}
	return c.NoContent(http.StatusNoContent)
}

func withUser(c *echo.Context, fn func(userID string) error) error {
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	return fn(u.ID)
}

func fail(c *echo.Context, err error, op string) error {
	var status int
	switch {
	case errors.Is(err, ErrNotFound):
		status = http.StatusNotFound
	case errors.Is(err, ErrForbidden), errors.Is(err, ErrRemoved):
		status = http.StatusForbidden
	case errors.Is(err, ErrHost), errors.Is(err, ErrClosed), errors.Is(err, ErrFull), errors.Is(err, ErrConflict):
		status = http.StatusConflict
	case errors.Is(err, ErrTooManyRequests):
		status = http.StatusTooManyRequests
	default:
		status = chat.ErrorStatus(err) // the request's message can be refused
	}
	if status != 0 {
		return httpx.Error(c, status, err.Error())
	}
	slog.ErrorContext(c.Request().Context(), op, "err", err)
	return httpx.Error(c, http.StatusInternalServerError, "failed to "+op)
}
