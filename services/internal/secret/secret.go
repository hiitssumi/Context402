// Package secret guards the Go services' internal API with the shared-secret header.
package secret

import (
	"crypto/subtle"
	"net/http"
)

// Header carries the secret shared by the Gateway and the Go services.
const Header = "x-internal-secret"

// Require rejects requests whose x-internal-secret header does not match want.
func Require(want string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := r.Header.Get(Header)
		if want == "" || subtle.ConstantTimeCompare([]byte(got), []byte(want)) != 1 {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}
