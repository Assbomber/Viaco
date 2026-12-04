package telemetry

import (
	"fmt"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/propagation"
	semconv "go.opentelemetry.io/otel/semconv/v1.34.0"
	"go.opentelemetry.io/otel/trace"
)

// EchoMiddleware traces every incoming HTTP request and records request count & latency metrics.
// It attaches the active span to c.Request().Context() so downstream SQL queries (otelpgx)
// and context-aware slog logs automatically correlate with the HTTP trace.
func EchoMiddleware(serviceName string) echo.MiddlewareFunc {
	tracer := otel.Tracer(serviceName)
	meter := otel.Meter(serviceName)

	requestDuration, _ := meter.Float64Histogram(
		"http.server.request.duration",
		metric.WithDescription("Duration of HTTP server requests"),
		metric.WithUnit("s"),
	)
	requestCount, _ := meter.Int64Counter(
		"http.server.requests",
		metric.WithDescription("Total number of HTTP server requests"),
	)

	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			req := c.Request()
			// Extract traceparent header if an upstream service (e.g. Next.js) started this trace.
			ctx := otel.GetTextMapPropagator().Extract(req.Context(), propagation.HeaderCarrier(req.Header))

			route := c.Path()
			if route == "" {
				route = req.URL.Path
			}
			spanName := fmt.Sprintf("%s %s", req.Method, route)

			ctx, span := tracer.Start(ctx, spanName,
				trace.WithSpanKind(trace.SpanKindServer),
				trace.WithAttributes(
					semconv.HTTPRequestMethodKey.String(req.Method),
					semconv.HTTPRoute(route),
					semconv.URLPath(req.URL.Path),
				),
			)
			defer span.End()

			// Replace the request's context so handlers, DB calls, and slog inherit this span.
			c.SetRequest(req.WithContext(ctx))

			start := time.Now()
			err := next(c)
			elapsed := time.Since(start).Seconds()

			status := responseStatus(c, err)
			span.SetAttributes(semconv.HTTPResponseStatusCode(status))
			if err != nil {
				span.RecordError(err)
			}
			if status >= http.StatusInternalServerError {
				span.SetStatus(codes.Error, http.StatusText(status))
			}

			metricAttrs := metric.WithAttributes(
				semconv.HTTPRequestMethodKey.String(req.Method),
				semconv.HTTPRoute(route),
				attribute.Int("http.response.status_code", status),
			)
			requestDuration.Record(ctx, elapsed, metricAttrs)
			requestCount.Add(ctx, 1, metricAttrs)

			return err
		}
	}
}

func responseStatus(c *echo.Context, err error) int {
	if resp, unwrapErr := echo.UnwrapResponse(c.Response()); unwrapErr == nil && resp.Committed {
		return resp.Status
	}
	if err != nil {
		if httpErr, ok := err.(echo.HTTPStatusCoder); ok {
			return httpErr.StatusCode()
		}
		return http.StatusInternalServerError
	}
	return http.StatusOK
}
