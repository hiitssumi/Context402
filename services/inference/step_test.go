package inference_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/hiitssumi/context402/services/inference"
)

// upstream fakes an OpenAI-compatible /chat/completions endpoint (OpenCode Go).
type upstream struct {
	mu      sync.Mutex
	reqs    []map[string]any
	headers []http.Header
	// reply returns status and body for the n-th request (0-based) to model.
	reply func(n int, model string) (int, string)
}

func (u *upstream) server(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/chat/completions" {
			http.NotFound(w, r)
			return
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("upstream decode: %v", err)
		}
		u.mu.Lock()
		n := len(u.reqs)
		u.reqs = append(u.reqs, body)
		u.headers = append(u.headers, r.Header.Clone())
		u.mu.Unlock()
		status, out := u.reply(n, body["model"].(string))
		w.WriteHeader(status)
		io.WriteString(w, out) //nolint:errcheck // test server
	}))
	t.Cleanup(srv.Close)
	return srv
}

func answer(content string) string {
	b, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": content}}}})
	return string(b)
}

func toolCalls(calls ...[3]string) string {
	var tc []any
	for _, c := range calls {
		tc = append(tc, map[string]any{"id": c[0], "type": "function", "function": map[string]any{"name": c[1], "arguments": c[2]}})
	}
	b, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": nil, "tool_calls": tc}}}})
	return string(b)
}

func newStepServer(t *testing.T, up *upstream) *httptest.Server {
	t.Helper()
	model, err := inference.NewModel(inference.Config{
		BaseURL: up.server(t).URL, APIKey: "go-key", Model: "deepseek-v4.1-flash", FallbackModel: "glm-5.3-flash",
	})
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(inference.NewHandler(secret, model))
	t.Cleanup(srv.Close)
	return srv
}

func postStep(t *testing.T, srv *httptest.Server, body string) (int, map[string]any) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/internal/step", strings.NewReader(body))
	req.Header.Set("x-internal-secret", secret)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	json.NewDecoder(res.Body).Decode(&out) //nolint:errcheck // non-JSON errors leave out nil
	return res.StatusCode, out
}

const fetchTool = `{"name":"fetch_chunks","description":"Search Slices","parameters":{"type":"object","properties":{"query":{"type":"string"}}}}`

func stepBody(messages string) string {
	return `{"sessionId":"query-123","messages":` + messages + `,"tools":[` + fetchTool + `]}`
}

const userAsks = `[{"role":"user","content":"What is the travel policy?"}]`

func TestStepReturnsAnswerAndSendsOpenAIRequest(t *testing.T) {
	up := &upstream{reply: func(int, string) (int, string) { return 200, answer("Book two weeks ahead.") }}
	srv := newStepServer(t, up)

	status, out := postStep(t, srv, stepBody(userAsks))

	if status != 200 || out["message"] != "Book two weeks ahead." || out["toolCall"] != nil {
		t.Fatalf("got %d %v", status, out)
	}
	h, req := up.headers[0], up.reqs[0]
	if h.Get("Authorization") != "Bearer go-key" || h.Get("x-opencode-session") != "query-123" {
		t.Fatalf("headers: auth=%q session=%q", h.Get("Authorization"), h.Get("x-opencode-session"))
	}
	if req["model"] != "deepseek-v4.1-flash" || req["parallel_tool_calls"] != false {
		t.Fatalf("request: %v", req)
	}
	tool := req["tools"].([]any)[0].(map[string]any)
	if tool["type"] != "function" || tool["function"].(map[string]any)["name"] != "fetch_chunks" {
		t.Fatalf("tools: %v", req["tools"])
	}
}

func TestStepReturnsFirstToolCallWithParsedArguments(t *testing.T) {
	up := &upstream{reply: func(int, string) (int, string) {
		return 200, toolCalls([3]string{"call_1", "fetch_chunks", `{"query":"travel"}`}, [3]string{"call_2", "fetch_chunks", `{"query":"meals"}`})
	}}
	srv := newStepServer(t, up)

	status, out := postStep(t, srv, stepBody(userAsks))

	want := map[string]any{"id": "call_1", "name": "fetch_chunks", "arguments": map[string]any{"query": "travel"}}
	got, _ := out["toolCall"].(map[string]any)
	if status != 200 || out["message"] != nil || !equalJSON(got, want) {
		t.Fatalf("got %d %v", status, out)
	}
}

func TestStepReplaysToolCallsAndResultsInOpenAIFormat(t *testing.T) {
	up := &upstream{reply: func(int, string) (int, string) { return 200, answer("Economy only.") }}
	srv := newStepServer(t, up)

	status, _ := postStep(t, srv, stepBody(`[
		{"role":"system","content":"Answer from Chunks."},
		{"role":"user","content":"Travel?"},
		{"role":"assistant","content":"","toolCalls":[{"id":"call_1","name":"fetch_chunks","arguments":{"query":"travel"}}]},
		{"role":"tool","toolCallId":"call_1","content":"# Travel\nEconomy only."}]`))

	if status != 200 {
		t.Fatalf("status %d", status)
	}
	msgs := up.reqs[0]["messages"].([]any)
	asst, tool := msgs[2].(map[string]any), msgs[3].(map[string]any)
	call := asst["tool_calls"].([]any)[0].(map[string]any)
	fn := call["function"].(map[string]any)
	if asst["content"] != nil {
		t.Fatalf("tool-call turn content = %q, want null", asst["content"])
	}
	if call["id"] != "call_1" || call["type"] != "function" || fn["name"] != "fetch_chunks" || fn["arguments"] != `{"query":"travel"}` {
		t.Fatalf("assistant replay: %v", asst)
	}
	if tool["role"] != "tool" || tool["tool_call_id"] != "call_1" || tool["content"] != "# Travel\nEconomy only." {
		t.Fatalf("tool replay: %v", tool)
	}
}

func TestStepFallsBackToSecondModelWhenPrimaryFails(t *testing.T) {
	up := &upstream{reply: func(_ int, model string) (int, string) {
		if model == "deepseek-v4.1-flash" {
			return 503, `{"error":"overloaded"}`
		}
		return 200, answer("from glm")
	}}
	srv := newStepServer(t, up)

	status, out := postStep(t, srv, stepBody(userAsks))

	if status != 200 || out["message"] != "from glm" || len(up.reqs) != 2 || up.reqs[1]["model"] != "glm-5.3-flash" {
		t.Fatalf("got %d %v after %d upstream calls", status, out, len(up.reqs))
	}
	if up.headers[1].Get("x-opencode-session") != "query-123" {
		t.Fatal("fallback call lost the session id")
	}
}

func TestStepProviderFailuresReturn502(t *testing.T) {
	tests := []struct {
		name   string
		status int
		body   string
		calls  int // 2 = fallback tried; 1 = request rejected, so no fallback
	}{
		{"both models 500", 500, `{"error":"down"}`, 2},
		{"rate limited", 429, `{"error":"slow down"}`, 2},
		{"not JSON", 200, `<html>`, 2},
		{"no choices", 200, `{"choices":[]}`, 2},
		{"null content and no tool call", 200, `{"choices":[{"message":{"role":"assistant","content":null}}]}`, 2},
		{"blank content and no tool call", 200, answer("  "), 2},
		{"tool arguments not JSON", 200, toolCalls([3]string{"call_1", "fetch_chunks", `{query:`}), 2},
		{"tool call without id", 200, toolCalls([3]string{"", "fetch_chunks", `{}`}), 2},
		{"tool not offered", 200, toolCalls([3]string{"call_1", "delete_everything", `{}`}), 2},
		{"bad key", 401, `{"error":"unauthorized"}`, 1},
		{"request rejected", 400, `{"error":"bad request"}`, 1},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			up := &upstream{reply: func(int, string) (int, string) { return tc.status, tc.body }}
			srv := newStepServer(t, up)
			status, _ := postStep(t, srv, stepBody(userAsks))
			if status != http.StatusBadGateway {
				t.Fatalf("status = %d, want 502", status)
			}
			if len(up.reqs) != tc.calls {
				t.Fatalf("upstream calls = %d, want %d", len(up.reqs), tc.calls)
			}
		})
	}
}

func TestStepRejectsBadInputWith400(t *testing.T) {
	tests := []struct{ name, body string }{
		{"not JSON", `{`},
		{"missing sessionId", `{"messages":` + userAsks + `}`},
		{"no messages", `{"sessionId":"q","messages":[]}`},
		{"bad role", `{"sessionId":"q","messages":[{"role":"robot","content":"hi"}]}`},
		{"tool message without toolCallId", `{"sessionId":"q","messages":[{"role":"tool","content":"x"}]}`},
		{"tool without name", `{"sessionId":"q","messages":` + userAsks + `,"tools":[{"description":"x"}]}`},
		{"tool without parameters", `{"sessionId":"q","messages":` + userAsks + `,"tools":[{"name":"fetch_chunks"}]}`},
		{"assistant tool call without id", `{"sessionId":"q","messages":[{"role":"assistant","content":"","toolCalls":[{"name":"fetch_chunks"}]}]}`},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			up := &upstream{reply: func(int, string) (int, string) { return 200, answer("x") }}
			srv := newStepServer(t, up)
			if status, _ := postStep(t, srv, tc.body); status != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", status)
			}
			if len(up.reqs) != 0 {
				t.Fatal("bad input reached the provider")
			}
		})
	}
}

func TestNewModelConfig(t *testing.T) {
	if _, err := inference.NewModel(inference.Config{}); err == nil {
		t.Fatal("want error without API key")
	}
	if _, err := inference.NewModel(inference.Config{APIKey: "k"}); err != nil {
		t.Fatalf("defaults: %v", err)
	}
}

func equalJSON(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

func TestStepNullToolArgumentsBecomeEmptyObject(t *testing.T) {
	up := &upstream{reply: func(int, string) (int, string) { return 200, toolCalls([3]string{"call_1", "fetch_chunks", `null`}) }}
	srv := newStepServer(t, up)

	status, out := postStep(t, srv, stepBody(userAsks))

	got, _ := out["toolCall"].(map[string]any)
	if status != 200 || !equalJSON(got["arguments"], map[string]any{}) {
		t.Fatalf("got %d %v", status, out)
	}
}
