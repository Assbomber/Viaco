// Package membership contains join requests and trip membership.
//
// A traveler asks to join, which opens a private conversation with the host.
// The host approves or declines. Approved members take a seat and join the
// crew chat until they leave or the host removes them.
package membership

import (
	"errors"
	"slices"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
)

// Status is a traveler's relationship with a trip.
type Status string

const (
	// StatusNone and StatusHost are reported to viewers and never stored.
	StatusNone      Status = "none"
	StatusHost      Status = "host"
	StatusPending   Status = "pending"
	StatusApproved  Status = "approved"
	StatusDeclined  Status = "declined"
	StatusWithdrawn Status = "withdrawn"
	StatusLeft      Status = "left"
	// StatusRemoved travelers cannot ask to join the same trip again.
	StatusRemoved Status = "removed"
)

// maxPendingRequests caps the undecided requests a traveler has on open trips.
const maxPendingRequests = 10

var (
	// ErrNotFound is returned when the trip or the membership does not exist.
	ErrNotFound = errors.New("trip or member not found")
	// ErrForbidden is returned for host actions by others, and for member lists
	// asked for by outsiders.
	ErrForbidden = errors.New("you don't have access to this trip's crew")
	// ErrHost is returned when the host acts as a traveler on their own trip.
	ErrHost = errors.New("you host this trip")
	// ErrClosed is returned once the trip no longer takes the action.
	ErrClosed = errors.New("this trip is closed")
	// ErrFull is returned when no seat is free.
	ErrFull = errors.New("no seats are left on this trip")
	// ErrRemoved is returned to a traveler the host removed.
	ErrRemoved = errors.New("the host removed you from this trip")
	// ErrConflict is returned when the membership is not in a state that allows
	// the action, for example when two actions race.
	ErrConflict = errors.New("this request has already changed; reload and try again")
	// ErrTooManyRequests is returned at maxPendingRequests.
	ErrTooManyRequests = errors.New("you have too many pending join requests; withdraw one first")
)

// transition is an allowed change of an existing membership.
type transition struct {
	from   []Status
	to     Status
	byHost bool // the host acts; otherwise the traveler themself
	seats  int  // change to trips.seats_filled
}

var (
	withdraw = transition{from: []Status{StatusPending}, to: StatusWithdrawn}
	approve  = transition{from: []Status{StatusPending}, to: StatusApproved, byHost: true, seats: 1}
	decline  = transition{from: []Status{StatusPending}, to: StatusDeclined, byHost: true}
	leave    = transition{from: []Status{StatusApproved}, to: StatusLeft, seats: -1}
	remove   = transition{from: []Status{StatusApproved}, to: StatusRemoved, byHost: true, seats: -1}
)

// checkActor reports whether actorID may perform t on the trip at all.
func (t transition) checkActor(state trip.State, actorID string) error {
	switch isHost := actorID == state.HostID; {
	case t.byHost && !isHost:
		return ErrForbidden
	case !t.byHost && isHost:
		return ErrHost
	case !state.Open:
		return ErrClosed
	}
	return nil
}

// checkMember reports whether t applies to a membership in status current.
func (t transition) checkMember(state trip.State, current Status) error {
	switch {
	case current == StatusNone:
		return ErrNotFound
	case !slices.Contains(t.from, current):
		return ErrConflict
	case t.seats > 0 && state.SeatsAvailable < t.seats:
		return ErrFull
	}
	return nil
}

// checkRequest reports whether userID, currently in status current, may ask to
// join.
func checkRequest(state trip.State, userID string, current Status) error {
	switch {
	case userID == state.HostID:
		return ErrHost
	case !state.Joinable:
		return ErrClosed
	case current == StatusRemoved:
		return ErrRemoved
	case current == StatusPending || current == StatusApproved:
		return ErrConflict
	case state.SeatsAvailable < 1:
		return ErrFull
	}
	return nil
}

// Person is the public face of a traveler. It never carries an email.
type Person struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
}

// Viewer is the signed-in user's relationship with a trip.
type Viewer struct {
	Status Status `json:"status"`
	// CanRequest reports that asking to join would be accepted now.
	CanRequest bool `json:"can_request"`
}

// Member is one of a trip's crew.
type Member struct {
	Person
	Host bool `json:"host"`
}

// JoinRequest is an undecided request, as the host sees it.
type JoinRequest struct {
	Traveler       Person `json:"traveler"`
	ConversationID string `json:"conversation_id"`
	// Message is what the traveler first wrote with this request.
	Message string `json:"message"`
}
