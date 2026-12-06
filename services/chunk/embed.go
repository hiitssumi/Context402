package chunk

import (
	"context"
	"fmt"
	"hash/fnv"
	"math"
	"strings"
	"unicode"
)

// Embedder turns texts into vectors. Providers are chosen by EMBEDDINGS_PROVIDER.
type Embedder interface {
	Embed(ctx context.Context, texts []string) ([][]float32, error)
}

// NewEmbedder returns the embedder for provider. "hash" is the only provider until Q33 picks one.
func NewEmbedder(provider string) (Embedder, error) {
	switch provider {
	case "hash":
		return HashEmbedder{}, nil
	default:
		return nil, fmt.Errorf("unknown EMBEDDINGS_PROVIDER %q (supported: hash)", provider)
	}
}

// hashDims is the HashEmbedder's vector size.
const hashDims = 256

// HashEmbedder is a deterministic, offline bag-of-words embedder (feature hashing).
// It matches on shared words, not meaning; used in tests and until a real provider is chosen.
type HashEmbedder struct{}

// Embed implements Embedder.
func (HashEmbedder) Embed(_ context.Context, texts []string) ([][]float32, error) {
	out := make([][]float32, len(texts))
	for i, text := range texts {
		v := make([]float32, hashDims)
		for _, tok := range strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
			return !unicode.IsLetter(r) && !unicode.IsDigit(r)
		}) {
			h := fnv.New32a()
			h.Write([]byte(tok)) //nolint:errcheck // hash.Hash.Write never fails
			v[h.Sum32()%hashDims]++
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
