package inference_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hiitssumi/context402/services/inference"
)

const secret = "test-secret"

func TestHealthOK(t *testing.T) {
	srv := httptest.NewServer(inference.NewHandler(secret, nil))
	defer srv.Close()

	res, err := http.Get(srv.URL + "/health")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.StatusCode)
	}
}

func TestStepSharedSecretGuard(t *testing.T) {
	srv := httptest.NewServer(inference.NewHandler(secret, nil))
	defer srv.Close()

	tests := []struct {
		name, header string
		want         int
	}{
		{"missing", "", http.StatusUnauthorized},
		{"wrong", "nope", http.StatusUnauthorized},
		{"right reaches handler", secret, http.StatusBadRequest},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req, _ := http.NewRequest(http.MethodPost, srv.URL+"/internal/step", strings.NewReader(`{}`))
			if tc.header != "" {
				req.Header.Set("x-internal-secret", tc.header)
			}
			res, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			if res.StatusCode != tc.want {
				t.Fatalf("status = %d, want %d", res.StatusCode, tc.want)
			}
		})
	}
}
