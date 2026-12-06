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
	srv := httptest.NewServer(inference.NewHandler(secret))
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

func TestStepRequiresSharedSecret(t *testing.T) {
	srv := httptest.NewServer(inference.NewHandler(secret))
	defer srv.Close()

	res, err := http.Post(srv.URL+"/internal/step", "application/json", strings.NewReader(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", res.StatusCode)
	}
}

func TestStepWithSharedSecretPassesGuard(t *testing.T) {
	srv := httptest.NewServer(inference.NewHandler(secret))
	defer srv.Close()

	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/internal/step", strings.NewReader(`{}`))
	req.Header.Set("x-internal-secret", secret)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode == http.StatusUnauthorized {
		t.Fatal("request with the right secret was rejected")
	}
}
