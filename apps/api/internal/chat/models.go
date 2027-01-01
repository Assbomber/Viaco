// Package chat contains trip chat: the crew conversation of a trip and the
// private conversations between its host and travelers asking to join.
//
// Chat exists only while its trip is open (trips.closes_at); the worker deletes
// it afterwards (retention.go).
package chat

import (
	"errors"
	"time"
)

// Kind is the type of a conversation.
type Kind string

const (
	// KindCrew is the group conversation of a trip's host and members.
	KindCrew Kind = "crew"
	// KindRequest is the private conversation of the host and one traveler
	// who asked to join. It is writable only while the request is pending.
	KindRequest Kind = "request"
)

const (
	// MaxBodyLen is the longest message, in characters.
	MaxBodyLen = 2000
	// A sender may send at most rateLimit messages per rateWindow.
	rateLimit  = 20
	rateWindow = 30 * time.Second
	// maxConversations caps a user's inbox, most recently active first.
	maxConversations = 100
	// maxUnread caps the unread count of a conversation.
	maxUnread = 100

	defaultMessagePage = 50
	maxMessagePage     = 100
)

var (
	// ErrNotFound covers missing conversations and messages, and those the
	// viewer takes no part in, so that neither is revealed.
	ErrNotFound = errors.New("conversation not found")
	// ErrClosed is returned once the trip has closed.
	ErrClosed = errors.New("this trip's chat is closed")
	// ErrReadOnly is returned when writing to a decided join request.
	ErrReadOnly = errors.New("this conversation is read-only")
	// ErrForbidden is returned when acting on someone else's message.
	ErrForbidden = errors.New("you cannot do that to this message")
	// ErrRateLimited is returned to a sender who is too fast.
	ErrRateLimited = errors.New("you're sending messages too quickly; wait a moment")
	// ErrDuplicate is returned when a client message id is reused elsewhere.
	ErrDuplicate = errors.New("client_msg_id was already used")
)

// Person is the public face of a participant. It never carries an email.
type Person struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
}

// MessageKind says who wrote a message.
type MessageKind string

const (
	// MessageUser is written by its sender.
	MessageUser MessageKind = "user"
	// MessageTripUpdate is a notice that the host changed the trip. It can't be
	// deleted or reported.
	MessageTripUpdate MessageKind = "trip_update"
)

// Message is one chat message. A deleted message has no body.
type Message struct {
	ID             int64       `json:"id"`
	ConversationID string      `json:"conversation_id"`
	Kind           MessageKind `json:"kind"`
	Sender         Person      `json:"sender"`
	ClientMsgID    string      `json:"client_msg_id"`
	Body           string      `json:"body"`
	Deleted        bool        `json:"deleted"`
	CreatedAt      time.Time   `json:"created_at"`
}

// TripRef identifies the trip of a conversation in an inbox.
type TripRef struct {
	ID              string    `json:"id"`
	HostID          string    `json:"host_id"`
	OriginName      string    `json:"origin_name"`
	DestinationName string    `json:"destination_name"`
	ClosesAt        time.Time `json:"closes_at"`
}

// Conversation is one of the viewer's conversations.
type Conversation struct {
	ID   string  `json:"id"`
	Kind Kind    `json:"kind"`
	Trip TripRef `json:"trip"`
	// Counterpart is the other side of a request conversation; null for crew.
	Counterpart *Person  `json:"counterpart"`
	Writable    bool     `json:"writable"`
	LastMessage *Message `json:"last_message"`
	Unread      int      `json:"unread"`
}
