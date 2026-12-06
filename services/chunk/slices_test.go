package chunk_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hiitssumi/context402/services/chunk"
	"github.com/hiitssumi/context402/services/internal/dbtest"
)

type slice struct {
	ID              string   `json:"id"`
	Owner           string   `json:"owner"`
	Title           string   `json:"title"`
	Tags            []string `json:"tags"`
	Visibility      string   `json:"visibility"`
	Source          string   `json:"source"`
	SourceURL       *string  `json:"sourceUrl"`
	SourceUpdatedAt *string  `json:"sourceUpdatedAt"`
	Demo            bool     `json:"demo"`
}

type hit struct {
	ChunkID string  `json:"chunkId"`
	SliceID string  `json:"sliceId"`
	Text    string  `json:"text"`
	Score   float64 `json:"score"`
}

func newServer(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(chunk.NewHandler(dbtest.Migrated(t), secret, chunk.HashEmbedder{}))
	t.Cleanup(srv.Close)
	return srv
}

// call sends an authorized internal request and decodes the JSON response into out (if non-nil).
func call(t *testing.T, srv *httptest.Server, method, path string, body any, out any) int {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	req, _ := http.NewRequest(method, srv.URL+path, &buf)
	req.Header.Set("x-internal-secret", secret)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if out != nil && res.StatusCode < 300 {
		if err := json.NewDecoder(res.Body).Decode(out); err != nil {
			t.Fatalf("decode %s %s: %v", method, path, err)
		}
	}
	return res.StatusCode
}

const handbook = `Intro line before any heading.

# Expenses
Meals are reimbursed up to 40 USD per day.

# Travel
Book flights two weeks ahead.

## Visas
Apply for visas through the travel desk.
`

func createSlice(t *testing.T, srv *httptest.Server, owner, title, text string) slice {
	t.Helper()
	var out struct {
		Slice  slice `json:"slice"`
		Chunks int   `json:"chunks"`
	}
	status := call(t, srv, http.MethodPost, "/internal/slices", map[string]any{
		"owner": owner, "title": title, "tags": []string{"ops"}, "visibility": "private",
		"source": "paste", "sourceUpdatedAt": "2026-12-01T10:00:00Z", "demo": true, "text": text,
	}, &out)
	if status != http.StatusCreated {
		t.Fatalf("create slice status = %d, want 201", status)
	}
	return out.Slice
}

func TestCreateSliceStoresMetadataAndSplitsByHeading(t *testing.T) {
	srv := newServer(t)
	var out struct {
		Slice  slice `json:"slice"`
		Chunks int   `json:"chunks"`
	}
	status := call(t, srv, http.MethodPost, "/internal/slices", map[string]any{
		"owner": "demo.context402.eth", "title": "Handbook", "tags": []string{"ops", "hr"},
		"visibility": "published", "source": "paste", "sourceUpdatedAt": "2026-12-01T10:00:00Z",
		"demo": true, "text": handbook,
	}, &out)
	if status != http.StatusCreated {
		t.Fatalf("status = %d, want 201", status)
	}
	if out.Chunks != 4 { // intro, Expenses, Travel, Visas
		t.Errorf("chunks = %d, want 4", out.Chunks)
	}

	var got slice
	if status := call(t, srv, http.MethodGet, "/internal/slices/"+out.Slice.ID, nil, &got); status != http.StatusOK {
		t.Fatalf("get status = %d", status)
	}
	if got.Owner != "demo.context402.eth" || got.Title != "Handbook" || got.Visibility != "published" ||
		got.Source != "paste" || !got.Demo || len(got.Tags) != 2 || got.Tags[0] != "ops" || got.Tags[1] != "hr" {
		t.Errorf("stored slice = %+v", got)
	}
	if got.SourceUpdatedAt == nil || *got.SourceUpdatedAt != "2026-12-01T10:00:00Z" {
		t.Errorf("sourceUpdatedAt = %v, want 2026-12-01T10:00:00Z", got.SourceUpdatedAt)
	}
}

func TestCreateSliceRejectsInvalidInput(t *testing.T) {
	srv := newServer(t)
	valid := func() map[string]any {
		return map[string]any{"owner": "demo.context402.eth", "title": "T", "tags": []string{},
			"visibility": "private", "source": "paste", "text": "# A\nbody"}
	}
	tests := []struct {
		name  string
		patch func(m map[string]any)
	}{
		{"bad visibility", func(m map[string]any) { m["visibility"] = "public" }},
		{"empty text", func(m map[string]any) { m["text"] = "  \n" }},
		{"missing owner", func(m map[string]any) { delete(m, "owner") }},
		{"missing title", func(m map[string]any) { m["title"] = "" }},
		{"bad source date", func(m map[string]any) { m["sourceUpdatedAt"] = "yesterday" }},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			body := valid()
			tc.patch(body)
			if status := call(t, srv, http.MethodPost, "/internal/slices", body, nil); status != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", status)
			}
		})
	}
}

func TestUpdateSliceChangesTagsVisibilityAndSourceDate(t *testing.T) {
	srv := newServer(t)
	s := createSlice(t, srv, "demo.context402.eth", "Handbook", handbook)

	var got slice
	status := call(t, srv, http.MethodPatch, "/internal/slices/"+s.ID, map[string]any{
		"tags": []string{"board"}, "visibility": "published", "sourceUpdatedAt": "2026-12-05T08:30:00Z",
	}, &got)
	if status != http.StatusOK {
		t.Fatalf("status = %d, want 200", status)
	}
	if len(got.Tags) != 1 || got.Tags[0] != "board" || got.Visibility != "published" ||
		got.SourceUpdatedAt == nil || *got.SourceUpdatedAt != "2026-12-05T08:30:00Z" {
		t.Errorf("updated slice = %+v", got)
	}
	if got.Title != "Handbook" {
		t.Errorf("title changed to %q by a patch that omitted it", got.Title)
	}

	if status := call(t, srv, http.MethodPatch, "/internal/slices/"+s.ID, map[string]any{"visibility": "secret"}, nil); status != http.StatusBadRequest {
		t.Errorf("bad visibility patch status = %d, want 400", status)
	}
}

func TestUnknownSliceIs404(t *testing.T) {
	srv := newServer(t)
	const id = "00000000-0000-0000-0000-000000000000"
	if status := call(t, srv, http.MethodGet, "/internal/slices/"+id, nil, nil); status != http.StatusNotFound {
		t.Errorf("get status = %d, want 404", status)
	}
	if status := call(t, srv, http.MethodPatch, "/internal/slices/"+id, map[string]any{"tags": []string{}}, nil); status != http.StatusNotFound {
		t.Errorf("patch status = %d, want 404", status)
	}
	if status := call(t, srv, http.MethodGet, "/internal/slices/not-a-uuid", nil, nil); status != http.StatusNotFound {
		t.Errorf("malformed id status = %d, want 404", status)
	}
}

func TestSearchNeverReturnsChunksOutsideGivenSlices(t *testing.T) {
	srv := newServer(t)
	allowed := createSlice(t, srv, "demo.context402.eth", "Public handbook", handbook)
	other := createSlice(t, srv, "demo.context402.eth", "Board pack", handbook+"\n# Board\nTravel budget for the board offsite.\n")
	otherOwner := createSlice(t, srv, "acme.context402.eth", "Acme travel", "# Travel\nBook flights two weeks ahead.\n")

	var res struct {
		Chunks []hit `json:"chunks"`
	}
	status := call(t, srv, http.MethodPost, "/internal/search", map[string]any{
		"sliceIds": []string{allowed.ID}, "query": "travel flights", "k": 50,
	}, &res)
	if status != http.StatusOK {
		t.Fatalf("status = %d, want 200", status)
	}
	if len(res.Chunks) == 0 {
		t.Fatal("no chunks returned from the allowed slice")
	}
	for _, c := range res.Chunks {
		if c.SliceID != allowed.ID {
			t.Errorf("chunk %s from slice %s leaked (other=%s, otherOwner=%s)", c.ChunkID, c.SliceID, other.ID, otherOwner.ID)
		}
	}
	if top := res.Chunks[0].Text; !bytes.Contains([]byte(top), []byte("flights")) {
		t.Errorf("top hit = %q, want the Travel chunk", top)
	}

	status = call(t, srv, http.MethodPost, "/internal/search", map[string]any{"sliceIds": []string{}, "query": "travel", "k": 5}, &res)
	if status != http.StatusOK || len(res.Chunks) != 0 {
		t.Errorf("empty sliceIds: status %d, %d chunks; want 200 and none", status, len(res.Chunks))
	}
}

func TestSearchRespectsK(t *testing.T) {
	srv := newServer(t)
	s := createSlice(t, srv, "demo.context402.eth", "Handbook", handbook)
	var res struct {
		Chunks []hit `json:"chunks"`
	}
	call(t, srv, http.MethodPost, "/internal/search", map[string]any{"sliceIds": []string{s.ID}, "query": "travel", "k": 2}, &res)
	if len(res.Chunks) != 2 {
		t.Errorf("got %d chunks, want k=2", len(res.Chunks))
	}
}

func TestLongSectionSplitsIntoChunksThatKeepTheirHeading(t *testing.T) {
	srv := newServer(t)
	para := strings.Repeat("Reimbursement rules apply to every trip. ", 20) // ~820 chars
	text := "# Policy\n" + para + "\n\n" + para + "\n\n" + para
	s := createSlice(t, srv, "demo.context402.eth", "Long", text)

	var res struct {
		Chunks []hit `json:"chunks"`
	}
	call(t, srv, http.MethodPost, "/internal/search", map[string]any{"sliceIds": []string{s.ID}, "query": "reimbursement", "k": 10}, &res)
	if len(res.Chunks) < 2 {
		t.Fatalf("got %d chunks, want the long section split", len(res.Chunks))
	}
	for _, c := range res.Chunks {
		if !strings.HasPrefix(c.Text, "# Policy") || len(c.Text) > 1500 {
			t.Errorf("chunk (len %d) = %.40q…, want heading-prefixed and ≤1500 chars", len(c.Text), c.Text)
		}
	}
}

func TestListOwnerSlicesReturnsOnlyThatOwnersSlicesInCreationOrder(t *testing.T) {
	srv := newServer(t)
	a1 := createSlice(t, srv, "demo.context402.eth", "Handbook", handbook)
	createSlice(t, srv, "other.context402.eth", "Secret", "# Board\nnumbers")
	a2 := createSlice(t, srv, "demo.context402.eth", "Policies", "# Travel\nEconomy only.")

	var out struct {
		Slices []slice `json:"slices"`
	}
	if status := call(t, srv, http.MethodGet, "/internal/owners/demo.context402.eth/slices", nil, &out); status != http.StatusOK {
		t.Fatalf("status = %d", status)
	}
	if len(out.Slices) != 2 || out.Slices[0].ID != a1.ID || out.Slices[1].ID != a2.ID {
		t.Fatalf("slices = %+v", out.Slices)
	}

	var none struct {
		Slices []slice `json:"slices"`
	}
	call(t, srv, http.MethodGet, "/internal/owners/nobody.context402.eth/slices", nil, &none)
	if none.Slices == nil || len(none.Slices) != 0 {
		t.Fatalf("unknown owner: %+v, want empty list", none.Slices)
	}
}
