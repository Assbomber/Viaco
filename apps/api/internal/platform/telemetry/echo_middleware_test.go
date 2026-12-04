package telemetry

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v5"
	"go.opentelemetry.io/otel"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"
)

func TestEchoMiddlewareCreatesSpanAndPropagatesContext(t *testing.T) {
	exporter := tracetest.NewInMemoryExporter()
	tp := sdktrace.NewTracerProvider(sdktrace.WithSyncer(exporter))
	prev := otel.GetTracerProvider()
	otel.SetTracerProvider(tp)
	defer otel.SetTracerProvider(prev)

	e := echo.New()
	e.Use(EchoMiddleware("viaco-api-test"))

	var handlerTraceID trace.TraceID
	e.GET("/trips/:id", func(c *echo.Context) error {
		handlerTraceID = trace.SpanFromContext(c.Request().Context()).SpanContext().TraceID()
		return c.NoContent(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodGet, "/trips/42", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if !handlerTraceID.IsValid() {
		t.Fatalf("expected valid trace ID inside handler context")
	}

	spans := exporter.GetSpans()
	if len(spans) != 1 {
		t.Fatalf("expected 1 recorded span, got %d", len(spans))
	}
	if spans[0].Name != "GET /trips/:id" {
		t.Fatalf("expected span name %q, got %q", "GET /trips/:id", spans[0].Name)
	}
	if spans[0].SpanContext.TraceID() != handlerTraceID {
		t.Fatalf("handler trace ID did not match recorded span")
	}
}
