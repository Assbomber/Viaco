package chat

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestAccessTo(t *testing.T) {
	cases := []struct {
		name string
		p    participation
		want access
	}{
		{"crew: host", participation{kind: KindCrew, isHost: true}, accessWrite},
		{"crew: member", participation{kind: KindCrew, isMember: true}, accessWrite},
		{"crew: outsider or removed", participation{kind: KindCrew}, accessNone},
		{"crew: traveler still pending", participation{kind: KindCrew, isRequester: true, requesterPending: true}, accessNone},
		{"request: traveler pending", participation{kind: KindRequest, isRequester: true, requesterPending: true}, accessWrite},
		{"request: host while pending", participation{kind: KindRequest, isHost: true, requesterPending: true}, accessWrite},
		{"request: traveler after decision", participation{kind: KindRequest, isRequester: true}, accessRead},
		{"request: host after decision", participation{kind: KindRequest, isHost: true}, accessRead},
		{"request: another member", participation{kind: KindRequest, isMember: true, requesterPending: true}, accessNone},
	}
	for _, tc := range cases {
		if got := accessTo(tc.p); got != tc.want {
			t.Errorf("%s: access = %d, want %d", tc.name, got, tc.want)
		}
	}
}

func TestValidateMessage(t *testing.T) {
	id := uuid.NewString()
	body := "  hello  "
	if fields := ValidateMessage(id, &body, "body"); fields != nil || body != "hello" {
		t.Fatalf("got %v, %q", fields, body)
	}
	for _, bad := range []string{" \n ", "a\x00b", strings.Repeat("é", MaxBodyLen+1)} {
		if fields := ValidateMessage(id, &bad, "body"); fields["body"] == "" {
			t.Errorf("%.20q was accepted", bad)
		}
	}
	longest := strings.Repeat("é", MaxBodyLen)
	if fields := ValidateMessage("nope", &longest, "body"); fields["client_msg_id"] == "" || fields["body"] != "" {
		t.Errorf("got %v", fields)
	}
}

func TestStreamFramesReachOnlyTheAudience(t *testing.T) {
	payload := []byte(`{"type":"message","trip_id":"t","message_id":7,"audience":["ann","bo"]}`)
	frame, ok := frameFor("bo", payload)
	if !ok || frame != "data: {\"type\":\"message\",\"trip_id\":\"t\",\"message_id\":7}\n\n" {
		t.Fatalf("got %q, %v", frame, ok)
	}
	if _, ok := frameFor("cy", payload); ok {
		t.Fatal("an outsider received the event")
	}
}

func TestStreamLimiter(t *testing.T) {
	l := newStreamLimiter(1)
	release, ok := l.acquire("ann")
	if !ok {
		t.Fatal("first stream refused")
	}
	if _, ok := l.acquire("ann"); ok {
		t.Fatal("limit not enforced")
	}
	release()
	if _, ok := l.acquire("ann"); !ok {
		t.Fatal("released slot not reusable")
	}
}
