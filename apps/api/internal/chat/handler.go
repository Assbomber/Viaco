package chat

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
)

// Publisher announces committed changes (implemented by Events).
type Publisher interface {
	Publish(ctx context.Context, ev Event)
}

// Handler serves the chat endpoints.
type Handler struct {
	store   Store
	events  Publisher
	broker  Broker
	streams *streamLimiter
}

// NewHandler wires the chat handlers.
func NewHandler(store Store, events Publisher, broker Broker) *Handler {
	return &Handler{store: store, events: events, broker: broker, streams: newStreamLimiter(maxStreamsPerUser)}
}

// RegisterRoutes mounts chat endpoints onto the given route group (typically
// "/v1"). All of them act as the signed-in user.
func (h *Handler) RegisterRoutes(g *echo.Group, requireAuth echo.MiddlewareFunc) {
	private := []echo.MiddlewareFunc{requireAuth, httpx.NoStore}
	g.GET("/chat/conversations", h.ListConversations, private...)
	g.GET("/chat/conversations/:id/messages", h.ListMessages, private...)
	g.POST("/chat/conversations/:id/messages", h.SendMessage, private...)
	g.PUT("/chat/conversations/:id/read", h.MarkRead, private...)
	g.DELETE("/chat/messages/:id", h.DeleteMessage, private...)
	g.POST("/chat/messages/:id/report", h.ReportMessage, private...)
	g.GET("/chat/stream", h.Stream, requireAuth)
}

// ListConversations returns the user's conversations on open trips.
//
// Query: trip_id (optional).
func (h *Handler) ListConversations(c *echo.Context) error {
	return withUser(c, func(userID string) error {
		list, err := h.store.Conversations(c.Request().Context(), userID, c.QueryParam("trip_id"))
		if err != nil {
			return fail(c, err, "list conversations")
		}
		return c.JSON(http.StatusOK, httpx.NewList(list, ""))
	})
}

// ListMessages returns a page of a conversation, newest first.
//
// Query: cursor (from next_cursor, for older messages), limit (1-100, default 50).
func (h *Handler) ListMessages(c *echo.Context) error {
	fields := map[string]string{}
	var before int64
	if v := c.QueryParam("cursor"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n < 1 {
			fields["cursor"] = "is not a valid cursor"
		}
		before = n
	}
	limit := defaultMessagePage
	if v := c.QueryParam("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > maxMessagePage {
			fields["limit"] = "must be between 1 and " + strconv.Itoa(maxMessagePage)
		}
		limit = n
	}
	if len(fields) > 0 {
		return httpx.ValidationFailed(c, fields)
	}
	return withUser(c, func(userID string) error {
		// One extra row tells us whether there is an older page.
		list, err := h.store.Messages(c.Request().Context(), userID, c.Param("id"), before, limit+1)
		if errors.Is(err, ErrClosed) {
			err = ErrNotFound // a closed chat cannot be read at all
		}
		if err != nil {
			return fail(c, err, "list messages")
		}
		var next string
		if len(list) > limit {
			list = list[:limit]
			next = strconv.FormatInt(list[limit-1].ID, 10)
		}
		return c.JSON(http.StatusOK, httpx.NewList(list, next))
	})
}

// SendInput is a new message.
type SendInput struct {
	// ClientMsgID is a UUID chosen by the client, so that retries don't duplicate.
	ClientMsgID string `json:"client_msg_id"`
	Body        string `json:"body"`
}

// ValidateMessage normalizes a message and reports what is wrong with it,
// naming the body field bodyField.
func ValidateMessage(clientMsgID string, body *string, bodyField string) map[string]string {
	fields := map[string]string{}
	if uuid.Validate(clientMsgID) != nil {
		fields["client_msg_id"] = "must be a UUID"
	}
	*body = strings.TrimSpace(*body)
	switch {
	case *body == "":
		fields[bodyField] = "is required"
	case !utf8.ValidString(*body) || strings.ContainsRune(*body, 0):
		fields[bodyField] = "contains characters that can't be sent"
	case utf8.RuneCountInString(*body) > MaxBodyLen:
		fields[bodyField] = "must be at most " + strconv.Itoa(MaxBodyLen) + " characters"
	}
	if len(fields) == 0 {
		return nil
	}
	return fields
}

// SendMessage adds a message to a conversation.
func (h *Handler) SendMessage(c *echo.Context) error {
	var in SendInput
	if ok, err := httpx.Decode(c, &in); !ok {
		return err
	}
	if fields := ValidateMessage(in.ClientMsgID, &in.Body, "body"); fields != nil {
		return httpx.ValidationFailed(c, fields)
	}
	return withUser(c, func(userID string) error {
		ctx := c.Request().Context()
		sent, err := h.store.Send(ctx, userID, c.Param("id"), in.ClientMsgID, in.Body)
		if err != nil {
			return fail(c, err, "send message")
		}
		if sent.Event != nil {
			h.events.Publish(ctx, *sent.Event)
		}
		return c.JSON(http.StatusCreated, sent.Message)
	})
}

// MarkRead records how far the user has read.
func (h *Handler) MarkRead(c *echo.Context) error {
	var in struct {
		MessageID int64 `json:"message_id"`
	}
	if ok, err := httpx.Decode(c, &in); !ok {
		return err
	}
	return withUser(c, func(userID string) error {
		if err := h.store.MarkRead(c.Request().Context(), userID, c.Param("id"), in.MessageID); err != nil {
			return fail(c, err, "mark read")
		}
		return c.NoContent(http.StatusNoContent)
	})
}

// DeleteMessage erases a message's text.
func (h *Handler) DeleteMessage(c *echo.Context) error {
	return withMessage(c, func(userID string, messageID int64) error {
		ctx := c.Request().Context()
		ev, err := h.store.Delete(ctx, userID, messageID)
		if err != nil {
			return fail(c, err, "delete message")
		}
		h.events.Publish(ctx, ev)
		return c.NoContent(http.StatusNoContent)
	})
}

// ReportMessage flags a message for review.
func (h *Handler) ReportMessage(c *echo.Context) error {
	return withMessage(c, func(userID string, messageID int64) error {
		if err := h.store.Report(c.Request().Context(), userID, messageID); err != nil {
			return fail(c, err, "report message")
		}
		return c.NoContent(http.StatusNoContent)
	})
}

func withUser(c *echo.Context, fn func(userID string) error) error {
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	return fn(u.ID)
}

func withMessage(c *echo.Context, fn func(userID string, messageID int64) error) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return httpx.Error(c, http.StatusNotFound, "message not found")
	}
	return withUser(c, func(userID string) error { return fn(userID, id) })
}

// ErrorStatus maps chat errors to HTTP statuses (0 for unexpected errors).
func ErrorStatus(err error) int {
	switch {
	case errors.Is(err, ErrNotFound):
		return http.StatusNotFound
	case errors.Is(err, ErrForbidden):
		return http.StatusForbidden
	case errors.Is(err, ErrClosed), errors.Is(err, ErrReadOnly), errors.Is(err, ErrDuplicate):
		return http.StatusConflict
	case errors.Is(err, ErrRateLimited):
		return http.StatusTooManyRequests
	default:
		return 0
	}
}

func fail(c *echo.Context, err error, op string) error {
	if status := ErrorStatus(err); status != 0 {
		return httpx.Error(c, status, err.Error())
	}
	slog.ErrorContext(c.Request().Context(), op, "err", err)
	return httpx.Error(c, http.StatusInternalServerError, "failed to "+op)
}
