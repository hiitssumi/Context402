package chunk

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode"
)

// Dims is the size of every stored embedding; chunks.embedding is vector(Dims) (ADR-0006).
const Dims = 1536

// Embedder turns texts into Dims-sized vectors.
type Embedder interface {
	Embed(ctx context.Context, texts []string) ([][]float32, error)
}

// ErrProvider marks a failure of the external embeddings provider.
var ErrProvider = errors.New("embeddings provider failed")

// EmbedderConfig selects and configures an embeddings provider (EMBEDDINGS_* env vars).
type EmbedderConfig struct {
	Provider string // "opencode" or "hash"
	BaseURL  string // OpenAI-compatible base, default OpenCode Go
	APIKey   string
	Model    string // default text-embedding-3-small
}

// OpenCode Go defaults (ADR-0006).
const (
	OpenCodeGoBaseURL     = "https://opencode.ai/inference/go/openai/v1"
	DefaultEmbeddingModel = "text-embedding-3-small"
)

// NewEmbedder returns the embedder for cfg.Provider.
func NewEmbedder(cfg EmbedderConfig) (Embedder, error) {
	switch cfg.Provider {
	case "hash":
		return HashEmbedder{}, nil
	case "opencode":
		if cfg.APIKey == "" {
			return nil, errors.New("EMBEDDINGS_API_KEY required for provider opencode")
		}
		if cfg.BaseURL == "" {
			cfg.BaseURL = OpenCodeGoBaseURL
		}
		if cfg.Model == "" {
			cfg.Model = DefaultEmbeddingModel
		}
		return &openAIEmbedder{cfg: cfg, client: &http.Client{Timeout: 30 * time.Second}}, nil
	default:
		return nil, fmt.Errorf("unknown EMBEDDINGS_PROVIDER %q (supported: opencode, hash)", cfg.Provider)
	}
}

// openAIEmbedder calls an OpenAI-compatible POST {base}/embeddings endpoint.
type openAIEmbedder struct {
	cfg    EmbedderConfig
	client *http.Client
}

// embedBatch bounds inputs per request.
const embedBatch = 256

// Embed implements Embedder, batching inputs and restoring input order by index.
func (e *openAIEmbedder) Embed(ctx context.Context, texts []string) ([][]float32, error) {
	out := make([][]float32, 0, len(texts))
	for start := 0; start < len(texts); start += embedBatch {
		batch, err := e.embedBatch(ctx, texts[start:min(start+embedBatch, len(texts))])
		if err != nil {
			return nil, err
		}
		out = append(out, batch...)
	}
	return out, nil
}

// embedBatch embeds one request's worth of texts. Caller cancellation is returned
// as ctx.Err(), not ErrProvider, so it isn't blamed on the provider.
func (e *openAIEmbedder) embedBatch(ctx context.Context, texts []string) ([][]float32, error) {
	body, err := json.Marshal(map[string]any{"model": e.cfg.Model, "input": texts})
	if err != nil {
		return nil, fmt.Errorf("marshal embeddings request: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(e.cfg.BaseURL, "/")+"/embeddings", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("build embeddings request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+e.cfg.APIKey)
	req.Header.Set("Content-Type", "application/json")
	res, err := e.client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("%w: %w", ErrProvider, err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 512)) //nolint:errcheck // best-effort detail for the error
		return nil, fmt.Errorf("%w: status %d: %s", ErrProvider, res.StatusCode, bytes.TrimSpace(msg))
	}
	var parsed struct {
		Data []struct {
			Index     int       `json:"index"`
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := json.NewDecoder(res.Body).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("%w: decode: %w", ErrProvider, err)
	}
	if len(parsed.Data) != len(texts) {
		return nil, fmt.Errorf("%w: got %d embeddings for %d inputs", ErrProvider, len(parsed.Data), len(texts))
	}
	out := make([][]float32, len(texts))
	for _, d := range parsed.Data {
		if d.Index < 0 || d.Index >= len(out) || out[d.Index] != nil {
			return nil, fmt.Errorf("%w: invalid or duplicate index %d", ErrProvider, d.Index)
		}
		if len(d.Embedding) != Dims {
			return nil, fmt.Errorf("%w: model %s returned %d dims, want %d", ErrProvider, e.cfg.Model, len(d.Embedding), Dims)
		}
		out[d.Index] = d.Embedding
	}
	return out, nil
}

// HashEmbedder is a deterministic, offline bag-of-words embedder (feature hashing).
// It matches on shared words, not meaning; used in tests and local dev.
type HashEmbedder struct{}

// Embed implements Embedder.
func (HashEmbedder) Embed(_ context.Context, texts []string) ([][]float32, error) {
	out := make([][]float32, len(texts))
	for i, text := range texts {
		v := make([]float32, Dims)
		for _, tok := range strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
			return !unicode.IsLetter(r) && !unicode.IsDigit(r)
		}) {
			h := fnv.New32a()
			h.Write([]byte(tok)) //nolint:errcheck // hash.Hash.Write never fails
			v[h.Sum32()%Dims]++
		}
		out[i] = normalize(v)
	}
	return out, nil
}

// normalize scales v to unit length; an all-zero vector becomes a fixed unit vector
// so cosine distance stays defined.
func normalize(v []float32) []float32 {
	var sum float64
	for _, x := range v {
		sum += float64(x) * float64(x)
	}
	if sum == 0 {
		v[0] = 1
		return v
	}
	n := float32(math.Sqrt(sum))
	for i := range v {
		v[i] /= n
	}
	return v
}
