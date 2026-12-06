package chunk_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/hiitssumi/context402/services/chunk"
	"github.com/hiitssumi/context402/services/internal/dbtest"
)

// fakeEmbeddingsAPI mimics an OpenAI-compatible /embeddings endpoint. Each input is
// embedded by keyword ("travel" or "meals") into a 1536-dim one-hot vector, and
// results are returned in reverse order to check the client reorders by index.
func fakeEmbeddingsAPI(t *testing.T, calls *atomic.Int32) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != "/embeddings" || r.Header.Get("Authorization") != "Bearer test-key" {
			http.Error(w, "bad request path or auth", http.StatusUnauthorized)
			return
		}
		var req struct {
			Model string   `json:"model"`
			Input []string `json:"input"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Model != "text-embedding-3-small" {
			http.Error(w, "bad body", http.StatusBadRequest)
			return
		}
		type item struct {
			Index     int       `json:"index"`
			Embedding []float32 `json:"embedding"`
		}
		var data []item
		for i := len(req.Input) - 1; i >= 0; i-- {
			v := make([]float32, 1536)
			switch text := strings.ToLower(req.Input[i]); {
			case strings.Contains(text, "travel"):
				v[1] = 1
			case strings.Contains(text, "meals"):
				v[2] = 1
			default:
				v[3] = 1
			}
			data = append(data, item{Index: i, Embedding: v})
		}
		json.NewEncoder(w).Encode(map[string]any{"data": data}) //nolint:errcheck // test server
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestOpenAICompatibleEmbedderPowersIndexAndSearch(t *testing.T) {
	var calls atomic.Int32
	api := fakeEmbeddingsAPI(t, &calls)
	// Model omitted: the default (text-embedding-3-small) must be sent.
	embedder, err := chunk.NewEmbedder(chunk.EmbedderConfig{Provider: "opencode", BaseURL: api.URL, APIKey: "test-key"})
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(chunk.NewHandler(dbtest.Migrated(t), secret, embedder))
	t.Cleanup(srv.Close)

	s := createSlice(t, srv, "demo.context402.eth", "Handbook", "# Meals\nUp to 40 USD.\n\n# Travel\nBook flights early.")
	var res struct {
		Chunks []hit `json:"chunks"`
	}
	if status := call(t, srv, http.MethodPost, "/internal/search", map[string]any{"sliceIds": []string{s.ID}, "query": "travel", "k": 1}, &res); status != http.StatusOK {
		t.Fatalf("search status = %d", status)
	}
	if len(res.Chunks) != 1 || !strings.HasPrefix(res.Chunks[0].Text, "# Travel") {
		t.Fatalf("top hit = %+v, want the Travel chunk", res.Chunks)
	}
	if got := calls.Load(); got != 2 { // one batched call to index, one for the query
		t.Errorf("embeddings API calls = %d, want 2", got)
	}
}

func TestEmbeddingsProviderFailureIsBadGateway(t *testing.T) {
	vec := func(n int) string { return "[" + strings.TrimSuffix(strings.Repeat("0.1,", n), ",") + "]" }
	tests := []struct {
		name   string
		status int
		body   string
	}{
		{"rate limited", http.StatusTooManyRequests, `{"error":"rate limited"}`},
		{"server error", http.StatusInternalServerError, `oops`},
		{"malformed JSON", http.StatusOK, `{"data":`},
		{"too few embeddings", http.StatusOK, `{"data":[]}`},
		{"wrong dims", http.StatusOK, `{"data":[{"index":0,"embedding":` + vec(3) + `}]}`},
		{"index out of range", http.StatusOK, `{"data":[{"index":5,"embedding":` + vec(chunk.Dims) + `}]}`},
	}
	pool := dbtest.Migrated(t)
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tc.status)
				w.Write([]byte(tc.body)) //nolint:errcheck // test server
			}))
			defer api.Close()
			embedder, err := chunk.NewEmbedder(chunk.EmbedderConfig{Provider: "opencode", BaseURL: api.URL, APIKey: "k"})
			if err != nil {
				t.Fatal(err)
			}
			srv := httptest.NewServer(chunk.NewHandler(pool, secret, embedder))
			defer srv.Close()

			status := call(t, srv, http.MethodPost, "/internal/slices", map[string]any{
				"owner": "demo.context402.eth", "title": "T", "visibility": "private", "source": "paste", "text": "single chunk body",
			}, nil)
			if status != http.StatusBadGateway {
				t.Fatalf("status = %d, want 502", status)
			}
		})
	}
}

func TestNewEmbedderRejectsIncompleteConfig(t *testing.T) {
	tests := []struct {
		name string
		cfg  chunk.EmbedderConfig
	}{
		{"unknown provider", chunk.EmbedderConfig{Provider: "nope"}},
		{"opencode without key", chunk.EmbedderConfig{Provider: "opencode", Model: "text-embedding-3-small"}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := chunk.NewEmbedder(tc.cfg); err == nil {
				t.Fatal("want error")
			}
		})
	}
}
