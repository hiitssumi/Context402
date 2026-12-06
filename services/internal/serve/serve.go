// Package serve runs an HTTP handler with graceful shutdown on SIGINT/SIGTERM.
package serve

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

// Env returns the named env var or exits if it is empty.
func Env(name string) string {
	v := os.Getenv(name)
	if v == "" {
		log.Fatalf("missing env %s", name)
	}
	return v
}

// Run serves h on :$PORT (or fallbackPort) until a shutdown signal arrives.
func Run(ctx context.Context, name, fallbackPort string, h http.Handler) error {
	port := os.Getenv("PORT")
	if port == "" {
		port = fallbackPort
	}
	srv := &http.Server{Addr: ":" + port, Handler: h, ReadHeaderTimeout: 10 * time.Second}

	ctx, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	errCh := make(chan error, 1)
	go func() { errCh <- srv.ListenAndServe() }()
	log.Printf("%s listening on :%s", name, port)

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			return err
		}
		if err := <-errCh; !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	}
}
