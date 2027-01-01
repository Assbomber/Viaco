package realtime_test

import (
	"context"
	"testing"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/realtime"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/realtime/realtimetest"
)

func TestHubContract(t *testing.T) {
	hub := realtime.NewHub()
	realtimetest.Run(t, hub, hub)
}

func TestHubDropsSlowSubscribersAndCloses(t *testing.T) {
	ctx := context.Background()
	hub := realtime.NewHub()
	slow, end := hub.Subscribe()
	defer end()
	for range 1000 {
		if err := hub.Publish(ctx, []byte("x")); err != nil {
			t.Fatal(err)
		}
	}
	received := 0
	for range slow { // ends only if the hub closed the channel
		received++
	}
	if received == 0 || received >= 1000 {
		t.Fatalf("received %d, want a partial backlog", received)
	}

	hub.Close()
	after, _ := hub.Subscribe()
	if _, open := <-after; open {
		t.Fatal("a closed hub accepted a subscriber")
	}
	if err := hub.Publish(ctx, nil); err == nil {
		t.Fatal("publishing on a closed hub succeeded")
	}
}
