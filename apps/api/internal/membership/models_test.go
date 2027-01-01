package membership

import (
	"errors"
	"testing"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
)

func TestCheckRequest(t *testing.T) {
	open := trip.State{HostID: "host", Open: true, Joinable: true, SeatsAvailable: 1}
	ended := trip.State{HostID: "host", Open: true, SeatsAvailable: 1}
	full := trip.State{HostID: "host", Open: true, Joinable: true}
	cases := []struct {
		name    string
		state   trip.State
		user    string
		current Status
		want    error
	}{
		{"new traveler", open, "ann", StatusNone, nil},
		{"after declined", open, "ann", StatusDeclined, nil},
		{"after leaving", open, "ann", StatusLeft, nil},
		{"after withdrawing", open, "ann", StatusWithdrawn, nil},
		{"removed stays out", open, "ann", StatusRemoved, ErrRemoved},
		{"already pending", open, "ann", StatusPending, ErrConflict},
		{"already in", open, "ann", StatusApproved, ErrConflict},
		{"host", open, "host", StatusNone, ErrHost},
		{"after the end date", ended, "ann", StatusNone, ErrClosed},
		{"full", full, "ann", StatusNone, ErrFull},
	}
	for _, tc := range cases {
		if err := checkRequest(tc.state, tc.user, tc.current); !errors.Is(err, tc.want) {
			t.Errorf("%s: err = %v, want %v", tc.name, err, tc.want)
		}
	}
}

func TestTransitions(t *testing.T) {
	open := trip.State{HostID: "host", Open: true, SeatsAvailable: 1}
	full := trip.State{HostID: "host", Open: true}
	closed := trip.State{HostID: "host"}
	cases := []struct {
		name    string
		t       transition
		state   trip.State
		actor   string
		current Status
		want    error
	}{
		{"host approves", approve, open, "host", StatusPending, nil},
		{"traveler cannot approve", approve, open, "ann", StatusPending, ErrForbidden},
		{"approve when full", approve, full, "host", StatusPending, ErrFull},
		{"decline when full", decline, full, "host", StatusPending, nil},
		{"approve a withdrawn request", approve, open, "host", StatusWithdrawn, ErrConflict},
		{"approve a stranger", approve, open, "host", StatusNone, ErrNotFound},
		{"member leaves", leave, full, "ann", StatusApproved, nil},
		{"host cannot leave", leave, open, "host", StatusApproved, ErrHost},
		{"host removes", remove, open, "host", StatusApproved, nil},
		{"no removal after closing", remove, closed, "host", StatusApproved, ErrClosed},
		{"no leaving after closing", leave, closed, "ann", StatusApproved, ErrClosed},
	}
	for _, tc := range cases {
		err := tc.t.checkActor(tc.state, tc.actor)
		if err == nil {
			err = tc.t.checkMember(tc.state, tc.current)
		}
		if !errors.Is(err, tc.want) {
			t.Errorf("%s: err = %v, want %v", tc.name, err, tc.want)
		}
	}
}
