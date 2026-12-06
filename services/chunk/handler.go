// Package chunk is the Chunk service: splits Slices into Chunks, embeds, stores, and searches them.
package chunk

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hiitssumi/context402/services/internal/secret"
)

// NewHandler returns the Chunk service's HTTP API. /internal/* requires the shared secret.
func NewHandler(pool *pgxpool.Pool, sharedSecret string) http.Handler {
	internal := http.NewServeMux()
	internal.HandleFunc("POST /internal/index", notImplemented)
	internal.HandleFunc("POST /internal/search", notImplemented)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		// Health means: database reachable and pgvector usable.
		var ok bool
		if err := pool.QueryRow(ctx, "SELECT '[1,2]'::vector <-> '[1,2]'::vector = 0").Scan(&ok); err != nil || !ok {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("ok")) //nolint:errcheck // client gone is not actionable
	})
	mux.Handle("/internal/", secret.Require(sharedSecret, internal))
	return mux
}

func notImplemented(w http.ResponseWriter, _ *http.Request) {
	http.Error(w, "not implemented", http.StatusNotImplemented)
}
