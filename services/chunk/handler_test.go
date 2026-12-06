package chunk_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hiitssumi/context402/services/chunk"
	"github.com/hiitssumi/context402/services/internal/dbtest"
)

const secret = "test-secret"

func TestHealthOKAgainstRealPostgresWithPgvector(t *testing.T) {
	srv := httptest.NewServer(chunk.NewHandler(dbtest.Migrated(t), secret, chunk.HashEmbedder{}))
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

func TestInternalRoutesRequireSharedSecret(t *testing.T) {
	srv := httptest.NewServer(chunk.NewHandler(dbtest.Migrated(t), secret, chunk.HashEmbedder{}))
	defer srv.Close()

	for _, path := range []string{"/internal/slices", "/internal/search"} {
		for name, header := range map[string]string{"missing": "", "wrong": "nope"} {
			t.Run(path+"/"+name, func(t *testing.T) {
				req, _ := http.NewRequest(http.MethodPost, srv.URL+path, strings.NewReader(`{}`))
				if header != "" {
					req.Header.Set("x-internal-secret", header)
				}
				res, err := http.DefaultClient.Do(req)
				if err != nil {
					t.Fatal(err)
				}
				res.Body.Close()
				if res.StatusCode != http.StatusUnauthorized {
					t.Fatalf("status = %d, want 401", res.StatusCode)
				}
			})
		}
	}
}
