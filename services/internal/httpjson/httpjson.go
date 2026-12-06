// Package httpjson holds the JSON request/response helpers shared by the Go services.
package httpjson

import (
	"encoding/json"
	"net/http"
)

// MaxBody bounds request bodies (pasted Slices included).
const MaxBody = 5 << 20

// Decode reads r's JSON body into v, answering 400 and returning false on failure.
func Decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, MaxBody)).Decode(v); err != nil {
		http.Error(w, "invalid JSON: "+err.Error(), http.StatusBadRequest)
		return false
	}
	return true
}

// Write sends v as JSON with status.
func Write(w http.ResponseWriter, status int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v) //nolint:errcheck // client gone is not actionable
}
