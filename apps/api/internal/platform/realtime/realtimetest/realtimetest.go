// Package realtimetest holds the behaviour every realtime broker must have.
package realtimetest

import (
	"context"
	"testing"
	"time"
)

// Broker is the contract under test.
type Broker interface {
	Publish(ctx context.Context, payload []byte) error
	Subscribe() (<-chan []byte, func())
}

// Run checks that a payload published on publisher reaches the subscribers of
// subscriber (the same broker, or another instance sharing its transport), and
// that ended subscriptions receive nothing more.
func Run(t *testing.T, publisher, subscriber Broker) {
	t.Helper()
	first, endFirst := subscriber.Subscribe()
	second, endSecond := subscriber.Subscribe()
	defer endSecond()

	publish := func(payload string) {
		t.Helper()
		if err := publisher.Publish(context.Background(), []byte(payload)); err != nil {
			t.Fatalf("publish: %v", err)
		}
	}
	expect := func(ch <-chan []byte, want string) {
		t.Helper()
		select {
		case got := <-ch:
			if string(got) != want {
				t.Fatalf("got %q, want %q", got, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("timed out waiting for %q", want)
		}
	}

	publish("one")
	expect(first, "one")
	expect(second, "one")

	endFirst()
	endFirst() // ending twice is harmless
	publish("two")
	expect(second, "two")
	if got, open := <-first; open {
		t.Fatalf("ended subscription received %q", got)
	}
}
