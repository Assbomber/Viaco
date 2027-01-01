//go:build integration

package membership_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/db"
	"github.com/Assbomber/Viaco/apps/api/internal/chat"
	"github.com/Assbomber/Viaco/apps/api/internal/membership"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database/dbtest"
	"github.com/Assbomber/Viaco/apps/api/internal/projection"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Run with: make test-db (needs make infra-up).

type fixture struct {
	t       *testing.T
	ctx     context.Context
	pool    *pgxpool.Pool
	trips   *trip.PostgresStore
	members *membership.PostgresStore
	chat    *chat.PostgresStore
	host    string
}

func newFixture(t *testing.T) *fixture {
	ctx := context.Background()
	pool := dbtest.Scratch(t, ctx)
	if err := database.Migrate(ctx, pool, db.Migrations); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	for i, city := range []string{"delhi", "jaipur"} {
		if _, err := pool.Exec(ctx, `INSERT INTO cities (id, geonames_id, name, country_code, latitude, longitude)
			VALUES ($1, $2, initcap($1), 'IN', 20, 75)`, city, i+1); err != nil {
			t.Fatal(err)
		}
	}
	chatStore := chat.NewPostgresStore(pool)
	f := &fixture{
		t: t, ctx: ctx, pool: pool,
		trips: trip.NewPostgresStore(pool), members: membership.NewPostgresStore(pool, chatStore), chat: chatStore,
	}
	f.host = f.user("host")
	return f
}

func (f *fixture) user(name string) string {
	var id string
	if err := f.pool.QueryRow(f.ctx, `INSERT INTO users (email, name) VALUES ($1 || '@example.test', $1) RETURNING id`, name).Scan(&id); err != nil {
		f.t.Fatal(err)
	}
	return id
}

func (f *fixture) trip(seats int) string {
	departure := trip.NewDate(time.Now().UTC()).AddDays(5)
	t, err := f.trips.CreateTrip(f.ctx, f.host, trip.CreateTripInput{
		OriginCityID: "delhi", DepartureDate: departure, DurationDays: 2, OpenSeats: seats,
		Currency: "INR", CostPerSeatMinor: 1000,
		Destinations: []trip.DestinationInput{{CityID: "jaipur", ArrivalDate: departure.AddDays(1)}},
	})
	if err != nil {
		f.t.Fatal(err)
	}
	return t.ID
}

func (f *fixture) request(tripID, userID string) {
	if _, err := f.members.Request(f.ctx, tripID, userID, uuid.NewString(), "may I join?"); err != nil {
		f.t.Fatalf("request: %v", err)
	}
}

func (f *fixture) conversation(userID, tripID string, kind chat.Kind) chat.Conversation {
	list, err := f.chat.Conversations(f.ctx, userID, tripID)
	if err != nil {
		f.t.Fatal(err)
	}
	i := slices.IndexFunc(list, func(c chat.Conversation) bool { return c.Kind == kind })
	if i < 0 {
		f.t.Fatalf("no %s conversation in %+v", kind, list)
	}
	return list[i]
}

func (f *fixture) send(userID, conversationID string) (chat.Sent, error) {
	return f.chat.Send(f.ctx, userID, conversationID, uuid.NewString(), "hello")
}

func (f *fixture) checkProjection() {
	drift, err := projection.Reconcile(f.ctx, f.pool)
	if err != nil || drift.Total() != 0 {
		f.t.Fatalf("derived tables drifted: %v, %v", drift, err)
	}
}

func want(t *testing.T, got, target error) {
	t.Helper()
	if !errors.Is(got, target) {
		t.Fatalf("err = %v, want %v", got, target)
	}
}

func TestIntegrationJoinAndCrewChat(t *testing.T) {
	f := newFixture(t)
	tripID := f.trip(2)
	ann, bo := f.user("ann"), f.user("bo")

	// A request opens a private thread and nothing else.
	f.request(tripID, ann)
	thread := f.conversation(f.host, tripID, chat.KindRequest)
	if !thread.Writable || thread.Unread != 1 || thread.Counterpart.ID != ann {
		t.Fatalf("host sees %+v", thread)
	}
	requests, err := f.members.Requests(f.ctx, tripID, f.host)
	if err != nil || len(requests) != 1 || requests[0].Message != "may I join?" {
		t.Fatalf("requests = %+v, %v", requests, err)
	}
	_, err = f.chat.Messages(f.ctx, bo, thread.ID, 0, 10)
	want(t, err, chat.ErrNotFound)
	_, err = f.members.Crew(f.ctx, tripID, ann)
	want(t, err, membership.ErrForbidden)

	// Approval takes a seat, opens the crew chat and freezes the thread.
	if _, err := f.members.Approve(f.ctx, tripID, f.host, ann); err != nil {
		t.Fatal(err)
	}
	f.checkProjection()
	_, err = f.send(ann, thread.ID)
	want(t, err, chat.ErrReadOnly)
	crew := f.conversation(ann, tripID, chat.KindCrew)
	clientID := uuid.NewString()
	sent, err := f.chat.Send(f.ctx, ann, crew.ID, clientID, "on my way")
	if err != nil || sent.Event == nil || len(sent.Event.Audience) != 2 {
		t.Fatalf("send: %+v, %v", sent, err)
	}
	retry, err := f.chat.Send(f.ctx, ann, crew.ID, clientID, "on my way")
	if err != nil || retry.Event != nil || retry.Message.ID != sent.Message.ID {
		t.Fatalf("retry: %+v, %v", retry, err)
	}

	// Later members see the history; the host moderates, members only their own.
	f.request(tripID, bo)
	if _, err := f.members.Approve(f.ctx, tripID, f.host, bo); err != nil {
		t.Fatal(err)
	}
	history, err := f.chat.Messages(f.ctx, bo, crew.ID, 0, 10)
	if err != nil || len(history) != 1 {
		t.Fatalf("history = %+v, %v", history, err)
	}
	_, err = f.chat.Delete(f.ctx, bo, sent.Message.ID)
	want(t, err, chat.ErrForbidden)
	if _, err := f.chat.Delete(f.ctx, f.host, sent.Message.ID); err != nil {
		t.Fatal(err)
	}
	history, _ = f.chat.Messages(f.ctx, bo, crew.ID, 0, 10)
	if !history[0].Deleted || history[0].Body != "" {
		t.Fatalf("deleted message still has text: %+v", history[0])
	}

	// Removal ends access at once, frees the seat and blocks asking again.
	events, err := f.members.Remove(f.ctx, tripID, f.host, ann)
	if err != nil || !slices.Contains(events[0].Audience, ann) {
		t.Fatalf("remove: %+v, %v", events, err)
	}
	f.checkProjection()
	_, err = f.send(ann, crew.ID)
	want(t, err, chat.ErrNotFound)
	_, err = f.members.Request(f.ctx, tripID, ann, uuid.NewString(), "again?")
	want(t, err, membership.ErrRemoved)
	after, err := f.send(f.host, crew.ID)
	if err != nil || slices.Contains(after.Event.Audience, ann) {
		t.Fatalf("a removed member would still be notified: %+v, %v", after.Event, err)
	}
}

func TestIntegrationLastSeatIsGivenOnce(t *testing.T) {
	f := newFixture(t)
	tripID := f.trip(1)
	travelers := []string{f.user("ann"), f.user("bo")}
	for _, u := range travelers {
		f.request(tripID, u)
	}
	errs := make([]error, len(travelers))
	var wg sync.WaitGroup
	for i, u := range travelers {
		wg.Go(func() { _, errs[i] = f.members.Approve(f.ctx, tripID, f.host, u) })
	}
	wg.Wait()
	if (errs[0] == nil) == (errs[1] == nil) {
		t.Fatalf("exactly one approval should succeed: %v", errs)
	}
	want(t, errors.Join(errs...), membership.ErrFull)
	f.checkProjection()
}

func TestIntegrationClosedTripsAndRetention(t *testing.T) {
	f := newFixture(t)
	tripID := f.trip(2)
	ann := f.user("ann")
	f.request(tripID, ann)
	if _, err := f.members.Approve(f.ctx, tripID, f.host, ann); err != nil {
		t.Fatal(err)
	}
	crew := f.conversation(ann, tripID, chat.KindCrew)
	sent, err := f.send(ann, crew.ID)
	if err != nil {
		t.Fatal(err)
	}

	if err := f.trips.CancelTrip(f.ctx, tripID, f.host); err != nil {
		t.Fatal(err)
	}
	_, err = f.send(ann, crew.ID)
	want(t, err, chat.ErrClosed)
	_, err = f.chat.Messages(f.ctx, f.host, crew.ID, 0, 10)
	want(t, err, chat.ErrClosed)
	want(t, f.chat.Report(f.ctx, f.host, sent.Message.ID), chat.ErrClosed)
	_, err = f.members.Leave(f.ctx, tripID, ann)
	want(t, err, membership.ErrClosed)
	if list, err := f.chat.Conversations(f.ctx, ann, ""); err != nil || len(list) != 0 {
		t.Fatalf("closed chat still listed: %+v, %v", list, err)
	}

	// Still public, and part of the member's history.
	closed, err := f.trips.GetTrip(f.ctx, tripID)
	if err != nil || closed.ClosesAt.After(time.Now()) {
		t.Fatalf("closed trip: %+v, %v", closed.ClosesAt, err)
	}
	history, err := f.trips.ListTravelerTrips(f.ctx, ann, 10)
	if err != nil || len(history) != 1 {
		t.Fatalf("history = %d trips, %v", len(history), err)
	}

	// Messages stay until just before the limit, then are deleted for good.
	count := func() (n int) {
		if err := f.pool.QueryRow(f.ctx, `SELECT count(*) FROM chat_messages`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	early := closed.ClosesAt.Add(chat.RetentionLimit - 48*time.Hour)
	if deleted, _, err := chat.Purge(f.ctx, f.pool, early); err != nil || deleted != 0 || count() == 0 {
		t.Fatalf("purged early: %d, %v", deleted, err)
	}
	due := closed.ClosesAt.Add(chat.RetentionLimit - 23*time.Hour)
	deleted, overdue, err := chat.Purge(f.ctx, f.pool, due)
	if err != nil || deleted != 2 || overdue != 0 || count() != 0 {
		t.Fatalf("purge: deleted=%d overdue=%d left=%d err=%v", deleted, overdue, count(), err)
	}
}

func TestIntegrationEndedTripCannotBeCancelled(t *testing.T) {
	f := newFixture(t)
	tripID := f.trip(1)
	if _, err := f.pool.Exec(f.ctx, `UPDATE trips SET departure_date = current_date - 10, end_date = current_date - 9 WHERE id = $1`, tripID); err != nil {
		t.Fatal(err)
	}
	want(t, f.trips.CancelTrip(f.ctx, tripID, f.host), trip.ErrNotCancellable)
	_, err := f.members.Request(f.ctx, tripID, f.user("ann"), uuid.NewString(), "hi")
	want(t, err, membership.ErrClosed)
}

func TestIntegrationHostEdit(t *testing.T) {
	f := newFixture(t)
	tripID := f.trip(2)
	ann := f.user("ann")
	f.request(tripID, ann)
	if _, err := f.members.Approve(f.ctx, tripID, f.host, ann); err != nil {
		t.Fatal(err)
	}
	notices := chat.NewTripNotices(f.pool, nil)
	today := trip.NewDate(time.Now().UTC())
	current, err := f.trips.GetTrip(f.ctx, tripID)
	if err != nil {
		t.Fatal(err)
	}
	departure := current.DepartureDate.AddDays(1)
	edit := trip.UpdateTripInput{CreateTripInput: trip.CreateTripInput{
		OriginCityID: "delhi", DepartureDate: departure, DurationDays: 3, OpenSeats: 4,
		Currency: "INR", CostPerSeatMinor: 2000, Summary: "new plan",
		Destinations: []trip.DestinationInput{{CityID: "jaipur", ArrivalDate: departure.AddDays(1)}},
	}}

	_, err = f.trips.UpdateTrip(f.ctx, tripID, ann, edit, today, notices.PostUpdate)
	want(t, err, trip.ErrForbidden)
	updated, err := f.trips.UpdateTrip(f.ctx, tripID, f.host, edit, today, notices.PostUpdate)
	if err != nil || !updated.Changed || updated.Trip.OpenSeats != 4 || updated.Trip.SeatsFilled != 1 {
		t.Fatalf("update: %+v, %v", updated.Trip, err)
	}
	f.checkProjection()

	// The crew is told, and the notice can't be removed.
	crew := f.conversation(ann, tripID, chat.KindCrew)
	messages, err := f.chat.Messages(f.ctx, ann, crew.ID, 0, 10)
	if err != nil || len(messages) != 1 || messages[0].Kind != chat.MessageTripUpdate || crew.Unread != 1 {
		t.Fatalf("notice: %+v, unread %d, %v", messages, crew.Unread, err)
	}
	_, err = f.chat.Delete(f.ctx, f.host, messages[0].ID)
	want(t, err, chat.ErrForbidden)

	// Saving the same trip again changes nothing and posts nothing.
	again, err := f.trips.UpdateTrip(f.ctx, tripID, f.host, edit, today, notices.PostUpdate)
	if err != nil || again.Changed {
		t.Fatalf("repeat: changed=%v, %v", again.Changed, err)
	}
	if messages, _ = f.chat.Messages(f.ctx, ann, crew.ID, 0, 10); len(messages) != 1 {
		t.Fatalf("repeat posted a notice: %d messages", len(messages))
	}

	if err := f.trips.CancelTrip(f.ctx, tripID, f.host); err != nil {
		t.Fatal(err)
	}
	_, err = f.trips.UpdateTrip(f.ctx, tripID, f.host, edit, today, notices.PostUpdate)
	want(t, err, trip.ErrNotEditable)
}

func TestIntegrationSendRateLimit(t *testing.T) {
	f := newFixture(t)
	tripID := f.trip(1)
	ann := f.user("ann")
	f.request(tripID, ann)
	thread := f.conversation(ann, tripID, chat.KindRequest)
	var err error
	for range 25 {
		if _, err = f.send(ann, thread.ID); err != nil {
			break
		}
	}
	want(t, err, chat.ErrRateLimited)
}
