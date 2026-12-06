// Package chunk is the Chunk service: stores Slices, splits them into Chunks, embeds, and searches them.
package chunk

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hiitssumi/context402/services/internal/httpjson"
	"github.com/hiitssumi/context402/services/internal/secret"
)

// Slice is one unit of an Owner's context, as exposed on the internal API.
type Slice struct {
	ID              string   `json:"id"`
	Owner           string   `json:"owner"`
	Title           string   `json:"title"`
	Tags            []string `json:"tags"`
	Visibility      string   `json:"visibility"`
	Source          string   `json:"source"`
	SourceURL       *string  `json:"sourceUrl"`       // where the source lives (e.g. a Notion page), if anywhere
	SourceUpdatedAt *string  `json:"sourceUpdatedAt"` // RFC 3339, as asserted by the Owner
	Demo            bool     `json:"demo"`
}

// Hit is one Chunk returned by search.
type Hit struct {
	ChunkID string  `json:"chunkId"`
	SliceID string  `json:"sliceId"`
	Text    string  `json:"text"`
	Score   float64 `json:"score"`
}

type service struct {
	pool  *pgxpool.Pool
	embed Embedder
}

// NewHandler returns the Chunk service's HTTP API. /internal/* requires the shared secret.
func NewHandler(pool *pgxpool.Pool, sharedSecret string, embedder Embedder) http.Handler {
	s := &service{pool: pool, embed: embedder}

	internal := http.NewServeMux()
	internal.HandleFunc("POST /internal/slices", s.createSlice)
	internal.HandleFunc("GET /internal/slices/{id}", s.getSlice)
	internal.HandleFunc("PATCH /internal/slices/{id}", s.updateSlice)
	internal.HandleFunc("POST /internal/search", s.search)
	internal.HandleFunc("PUT /internal/owners/{ens}/notion-token", s.putNotionToken)
	internal.HandleFunc("GET /internal/owners/{ens}/notion-token", s.getNotionToken)
	internal.HandleFunc("GET /internal/owners/{ens}/slices", s.listOwnerSlices)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.health)
	mux.Handle("/internal/", secret.Require(sharedSecret, internal))
	return mux
}

func (s *service) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	// Health means: database reachable and pgvector usable.
	var ok bool
	if err := s.pool.QueryRow(ctx, "SELECT '[1,2]'::vector <-> '[1,2]'::vector = 0").Scan(&ok); err != nil || !ok {
		http.Error(w, "database unavailable", http.StatusServiceUnavailable)
		return
	}
	w.Write([]byte("ok")) //nolint:errcheck // client gone is not actionable
}

type createSliceRequest struct {
	Owner           string   `json:"owner"`
	Title           string   `json:"title"`
	Tags            []string `json:"tags"`
	Visibility      string   `json:"visibility"`
	Source          string   `json:"source"`
	SourceURL       *string  `json:"sourceUrl"`
	SourceUpdatedAt *string  `json:"sourceUpdatedAt"`
	Demo            bool     `json:"demo"`
	Text            string   `json:"text"`
}

func (s *service) createSlice(w http.ResponseWriter, r *http.Request) {
	var req createSliceRequest
	if !httpjson.Decode(w, r, &req) {
		return
	}
	sourceDate, err := parseTime(req.SourceUpdatedAt)
	switch {
	case strings.TrimSpace(req.Owner) == "":
		err = errors.New("owner required")
	case strings.TrimSpace(req.Title) == "":
		err = errors.New("title required")
	case strings.TrimSpace(req.Source) == "":
		err = errors.New("source required")
	case !validVisibility(req.Visibility):
		err = errors.New("visibility must be private or published")
	}
	chunks := Split(req.Text)
	if err == nil && len(chunks) == 0 {
		err = errors.New("text is empty")
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	vectors, err := s.embed.Embed(r.Context(), chunks)
	if err != nil {
		embedError(w, err)
		return
	}

	slice, err := s.insertSlice(r.Context(), req, sourceDate, chunks, vectors)
	if err != nil {
		serverError(w, "insert slice", err)
		return
	}
	httpjson.Write(w, http.StatusCreated, map[string]any{"slice": slice, "chunks": len(chunks)})
}

func (s *service) insertSlice(ctx context.Context, req createSliceRequest, sourceDate *time.Time, chunks []string, vectors [][]float32) (Slice, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Slice{}, err
	}
	defer tx.Rollback(context.WithoutCancel(ctx)) //nolint:errcheck // no-op after commit

	if _, err := tx.Exec(ctx, "INSERT INTO owners (ens) VALUES ($1) ON CONFLICT DO NOTHING", req.Owner); err != nil {
		return Slice{}, fmt.Errorf("owner: %w", err)
	}
	slice, err := scanSlice(tx.QueryRow(ctx, `INSERT INTO slices (owner, title, tags, visibility, source, source_url, source_updated_at, demo)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING `+sliceColumns,
		req.Owner, req.Title, cleanTags(req.Tags), req.Visibility, req.Source, req.SourceURL, sourceDate, req.Demo))
	if err != nil {
		return Slice{}, fmt.Errorf("slice: %w", err)
	}
	batch := &pgx.Batch{}
	for i, text := range chunks {
		batch.Queue("INSERT INTO chunks (slice_id, ord, text, embedding) VALUES ($1, $2, $3, $4::vector)",
			slice.ID, i, text, vectorLiteral(vectors[i]))
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return Slice{}, fmt.Errorf("chunks: %w", err)
	}
	return slice, tx.Commit(ctx)
}

func (s *service) getSlice(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !isUUID(id) {
		http.Error(w, "slice not found", http.StatusNotFound)
		return
	}
	slice, err := scanSlice(s.pool.QueryRow(r.Context(), "SELECT "+sliceColumns+" FROM slices WHERE id = $1", id))
	respondSlice(w, slice, err)
}

// listOwnerSlices returns every Slice of one Owner, oldest first. Access is the Gateway's job.
func (s *service) listOwnerSlices(w http.ResponseWriter, r *http.Request) {
	rows, _ := s.pool.Query(r.Context(), "SELECT "+sliceColumns+" FROM slices WHERE owner = $1 ORDER BY created_at, id", r.PathValue("ens"))
	slices, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Slice, error) { return scanSlice(row) })
	if err != nil {
		serverError(w, "list slices", err)
		return
	}
	httpjson.Write(w, http.StatusOK, map[string]any{"slices": slices})
}

type updateSliceRequest struct {
	Tags            *[]string `json:"tags"`
	Visibility      *string   `json:"visibility"`
	SourceUpdatedAt *string   `json:"sourceUpdatedAt"`
}

func (s *service) updateSlice(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !isUUID(id) {
		http.Error(w, "slice not found", http.StatusNotFound)
		return
	}
	var req updateSliceRequest
	if !httpjson.Decode(w, r, &req) {
		return
	}
	sourceDate, err := parseTime(req.SourceUpdatedAt)
	if err == nil && req.Visibility != nil && !validVisibility(*req.Visibility) {
		err = errors.New("visibility must be private or published")
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	var tags []string
	if req.Tags != nil {
		tags = cleanTags(*req.Tags)
	}
	slice, err := scanSlice(s.pool.QueryRow(r.Context(), `UPDATE slices SET
			tags = CASE WHEN $2 THEN $3 ELSE tags END,
			visibility = COALESCE($4, visibility),
			source_updated_at = COALESCE($5, source_updated_at),
			updated_at = now()
		WHERE id = $1 RETURNING `+sliceColumns,
		id, req.Tags != nil, tags, req.Visibility, sourceDate))
	respondSlice(w, slice, err)
}

type searchRequest struct {
	SliceIDs []string `json:"sliceIds"`
	Query    string   `json:"query"`
	K        int      `json:"k"`
}

// maxK bounds how many Chunks one search may return.
const maxK = 50

func (s *service) search(w http.ResponseWriter, r *http.Request) {
	var req searchRequest
	if !httpjson.Decode(w, r, &req) {
		return
	}
	if req.K <= 0 || req.K > maxK {
		http.Error(w, "k must be 1.."+strconv.Itoa(maxK), http.StatusBadRequest)
		return
	}
	for _, id := range req.SliceIDs {
		if !isUUID(id) {
			http.Error(w, "sliceIds must be UUIDs", http.StatusBadRequest)
			return
		}
	}
	if len(req.SliceIDs) == 0 {
		httpjson.Write(w, http.StatusOK, map[string]any{"chunks": []Hit{}})
		return
	}
	vectors, err := s.embed.Embed(r.Context(), []string{req.Query})
	if err != nil {
		embedError(w, err)
		return
	}
	// Access is decided per Slice: only Chunks of the given Slices are ever considered.
	// A Query error surfaces from CollectRows (pgx idiom).
	rows, _ := s.pool.Query(r.Context(), `SELECT id, slice_id, text, 1 - (embedding <=> $1::vector)
		FROM chunks WHERE slice_id = ANY($2::uuid[]) ORDER BY embedding <=> $1::vector LIMIT $3`,
		vectorLiteral(vectors[0]), req.SliceIDs, req.K)
	hits, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Hit, error) {
		var h Hit
		return h, row.Scan(&h.ChunkID, &h.SliceID, &h.Text, &h.Score)
	})
	if err != nil {
		serverError(w, "search", err)
		return
	}
	httpjson.Write(w, http.StatusOK, map[string]any{"chunks": hits})
}

type notionToken struct {
	Ciphertext string `json:"ciphertext"`
}

// putNotionToken stores an Owner's sealed Notion token (ADR-0008), replacing any earlier one.
func (s *service) putNotionToken(w http.ResponseWriter, r *http.Request) {
	var req notionToken
	if !httpjson.Decode(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Ciphertext) == "" {
		http.Error(w, "ciphertext required", http.StatusBadRequest)
		return
	}
	if _, err := s.pool.Exec(r.Context(), `INSERT INTO owners (ens, notion_token_ciphertext) VALUES ($1, $2)
		ON CONFLICT (ens) DO UPDATE SET notion_token_ciphertext = EXCLUDED.notion_token_ciphertext`,
		r.PathValue("ens"), req.Ciphertext); err != nil {
		serverError(w, "put notion token", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *service) getNotionToken(w http.ResponseWriter, r *http.Request) {
	var ciphertext *string
	err := s.pool.QueryRow(r.Context(), "SELECT notion_token_ciphertext FROM owners WHERE ens = $1", r.PathValue("ens")).Scan(&ciphertext)
	switch {
	case errors.Is(err, pgx.ErrNoRows) || (err == nil && ciphertext == nil):
		http.Error(w, "notion not connected", http.StatusNotFound)
	case err != nil:
		serverError(w, "get notion token", err)
	default:
		httpjson.Write(w, http.StatusOK, notionToken{Ciphertext: *ciphertext})
	}
}

const sliceColumns = "id, owner, title, tags, visibility, source, source_url, source_updated_at, demo"

func scanSlice(row pgx.Row) (Slice, error) {
	var s Slice
	var sourceDate *time.Time
	if err := row.Scan(&s.ID, &s.Owner, &s.Title, &s.Tags, &s.Visibility, &s.Source, &s.SourceURL, &sourceDate, &s.Demo); err != nil {
		return Slice{}, err
	}
	if sourceDate != nil {
		v := sourceDate.UTC().Format(time.RFC3339)
		s.SourceUpdatedAt = &v
	}
	return s, nil
}

func respondSlice(w http.ResponseWriter, slice Slice, err error) {
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		http.Error(w, "slice not found", http.StatusNotFound)
	case err != nil:
		serverError(w, "slice", err)
	default:
		httpjson.Write(w, http.StatusOK, slice)
	}
}

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func isUUID(s string) bool { return uuidPattern.MatchString(s) }

func validVisibility(v string) bool { return v == "private" || v == "published" }

func parseTime(v *string) (*time.Time, error) {
	if v == nil {
		return nil, nil
	}
	t, err := time.Parse(time.RFC3339, *v)
	if err != nil {
		return nil, errors.New("sourceUpdatedAt must be RFC 3339")
	}
	return &t, nil
}

// cleanTags trims tags and drops empty ones; never returns nil.
func cleanTags(tags []string) []string {
	out := []string{}
	for _, t := range tags {
		if t = strings.TrimSpace(t); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func vectorLiteral(v []float32) string {
	parts := make([]string, len(v))
	for i, x := range v {
		parts[i] = strconv.FormatFloat(float64(x), 'g', -1, 32)
	}
	return "[" + strings.Join(parts, ",") + "]"
}

// embedError reports a failed embedding: 502 if the external provider failed, else 500.
func embedError(w http.ResponseWriter, err error) {
	if errors.Is(err, ErrProvider) {
		log.Printf("chunk: embed: %v", err)
		http.Error(w, "embeddings provider unavailable", http.StatusBadGateway)
		return
	}
	serverError(w, "embed", err)
}

func serverError(w http.ResponseWriter, what string, err error) {
	log.Printf("chunk: %s: %v", what, err)
	http.Error(w, "internal error", http.StatusInternalServerError)
}
