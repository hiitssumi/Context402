package chunk_test

import (
	"net/http"
	"testing"
)

func TestNotionTokenCiphertextIsStoredAndReplacedPerOwner(t *testing.T) {
	srv := newServer(t)
	path := "/internal/owners/demo.context402.eth/notion-token"

	if status := call(t, srv, http.MethodGet, path, nil, nil); status != http.StatusNotFound {
		t.Fatalf("get before connect = %d, want 404", status)
	}
	for _, ciphertext := range []string{"v1.iv.tag.first", "v1.iv.tag.second"} {
		if status := call(t, srv, http.MethodPut, path, map[string]any{"ciphertext": ciphertext}, nil); status != http.StatusNoContent {
			t.Fatalf("put %q = %d, want 204", ciphertext, status)
		}
	}
	var got struct {
		Ciphertext string `json:"ciphertext"`
	}
	if status := call(t, srv, http.MethodGet, path, nil, &got); status != http.StatusOK {
		t.Fatalf("get = %d, want 200", status)
	}
	if got.Ciphertext != "v1.iv.tag.second" {
		t.Errorf("ciphertext = %q, want the latest", got.Ciphertext)
	}
	if status := call(t, srv, http.MethodGet, "/internal/owners/other.context402.eth/notion-token", nil, nil); status != http.StatusNotFound {
		t.Errorf("other owner's token = %d, want 404", status)
	}
}

func TestNotionTokenRejectsEmptyCiphertext(t *testing.T) {
	srv := newServer(t)
	path := "/internal/owners/demo.context402.eth/notion-token"
	if status := call(t, srv, http.MethodPut, path, map[string]any{"ciphertext": " "}, nil); status != http.StatusBadRequest {
		t.Errorf("put empty = %d, want 400", status)
	}
}

func TestSliceKeepsItsSourceURL(t *testing.T) {
	srv := newServer(t)
	var out struct {
		Slice slice `json:"slice"`
	}
	url := "https://www.notion.so/Travel-policy-1111"
	status := call(t, srv, http.MethodPost, "/internal/slices", map[string]any{
		"owner": "demo.context402.eth", "title": "Travel policy", "tags": []string{}, "visibility": "private",
		"source": "notion", "sourceUrl": url, "text": "# Flights\nBook ahead.",
	}, &out)
	if status != http.StatusCreated {
		t.Fatalf("create = %d, want 201", status)
	}
	var got slice
	if status := call(t, srv, http.MethodGet, "/internal/slices/"+out.Slice.ID, nil, &got); status != http.StatusOK {
		t.Fatalf("get = %d", status)
	}
	if got.SourceURL == nil || *got.SourceURL != url {
		t.Errorf("sourceUrl = %v, want %s", got.SourceURL, url)
	}

	plain := createSlice(t, srv, "demo.context402.eth", "Notes", "plain text")
	if plain.SourceURL != nil {
		t.Errorf("paste sourceUrl = %v, want null", *plain.SourceURL)
	}
}
