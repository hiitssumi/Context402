// Package inference is the Inference service: one model step per call, returning a message or a tool call.
package inference

import (
	"net/http"

	"github.com/hiitssumi/context402/services/internal/secret"
)

// NewHandler returns the Inference service's HTTP API. /internal/* requires the shared secret.
func NewHandler(sharedSecret string) http.Handler {
	internal := http.NewServeMux()
	internal.HandleFunc("POST /internal/step", func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "not implemented", http.StatusNotImplemented)
	})

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte("ok")) //nolint:errcheck // client gone is not actionable
	})
	mux.Handle("/internal/", secret.Require(sharedSecret, internal))
	return mux
}
