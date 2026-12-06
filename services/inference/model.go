package inference

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"slices"
	"strings"
	"time"
)

// OpenCode Go defaults (ADR-0007).
const (
	OpenCodeGoBaseURL    = "https://opencode.ai/inference/go/openai/v1"
	DefaultModel         = "deepseek-v4.1-flash"
	DefaultFallbackModel = "glm-5.3-flash"
)

// ErrProvider marks a failure of the external inference provider.
var ErrProvider = errors.New("inference provider failed")

// errRejected marks a provider 4xx (bad key, bad request): another model won't help.
var errRejected = errors.New("request rejected")

// Config configures the OpenAI-compatible chat provider (INFERENCE_* env vars).
type Config struct {
	BaseURL       string // default OpenCode Go
	APIKey        string
	Model         string // default deepseek-v4.1-flash
	FallbackModel string // tried once when Model fails; default glm-5.3-flash
}

// Model runs one model Step.
type Model interface {
	Step(ctx context.Context, req StepRequest) (StepResult, error)
}

// NewModel returns an OpenAI-compatible chat model, defaulting to OpenCode Go.
func NewModel(cfg Config) (Model, error) {
	if cfg.APIKey == "" {
		return nil, errors.New("INFERENCE_API_KEY required")
	}
	cfg.BaseURL = strings.TrimRight(cmp.Or(cfg.BaseURL, OpenCodeGoBaseURL), "/")
	cfg.Model = cmp.Or(cfg.Model, DefaultModel)
	cfg.FallbackModel = cmp.Or(cfg.FallbackModel, DefaultFallbackModel)
	return &chatModel{cfg: cfg, client: &http.Client{Timeout: 25 * time.Second}}, nil
}

type chatModel struct {
	cfg    Config
	client *http.Client
}

// Step asks the primary model, then the fallback model if the primary was down
// or replied unusably. Rejected requests and caller cancellation are not retried.
func (m *chatModel) Step(ctx context.Context, req StepRequest) (StepResult, error) {
	res, err := m.complete(ctx, m.cfg.Model, req)
	if !errors.Is(err, ErrProvider) || errors.Is(err, errRejected) {
		return res, err
	}
	log.Printf("inference: %s failed, falling back to %s: %v", m.cfg.Model, m.cfg.FallbackModel, err)
	return m.complete(ctx, m.cfg.FallbackModel, req)
}

// OpenAI chat wire format.
type (
	oaFunction struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	}
	oaToolCall struct {
		ID       string     `json:"id"`
		Type     string     `json:"type"`
		Function oaFunction `json:"function"`
	}
	oaMessage struct {
		Role       string       `json:"role"`
		Content    *string      `json:"content"`
		ToolCalls  []oaToolCall `json:"tool_calls,omitempty"`
		ToolCallID string       `json:"tool_call_id,omitempty"`
	}
	oaTool struct {
		Type     string `json:"type"`
		Function Tool   `json:"function"`
	}
)

func (m *chatModel) complete(ctx context.Context, model string, req StepRequest) (StepResult, error) {
	body, err := json.Marshal(chatRequest(model, req))
	if err != nil {
		return StepResult{}, fmt.Errorf("marshal chat request: %w", err)
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, m.cfg.BaseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return StepResult{}, fmt.Errorf("build chat request: %w", err)
	}
	httpReq.Header.Set("Authorization", "Bearer "+m.cfg.APIKey)
	httpReq.Header.Set("Content-Type", "application/json")
	// OpenCode Go routes by session; one Query is one session (ADR-0007).
	httpReq.Header.Set("x-opencode-session", req.SessionID)
	res, err := m.client.Do(httpReq)
	if err != nil {
		if ctx.Err() != nil {
			return StepResult{}, ctx.Err()
		}
		return StepResult{}, fmt.Errorf("%w: %s: %w", ErrProvider, model, err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 512)) //nolint:errcheck // best-effort detail for the error
		err := fmt.Errorf("%w: %s: status %d: %s", ErrProvider, model, res.StatusCode, bytes.TrimSpace(msg))
		if res.StatusCode < 500 && res.StatusCode != http.StatusTooManyRequests {
			err = fmt.Errorf("%w: %w", errRejected, err)
		}
		return StepResult{}, err
	}
	var parsed struct {
		Choices []struct {
			Message oaMessage `json:"message"`
		} `json:"choices"`
	}
	if err := json.NewDecoder(res.Body).Decode(&parsed); err != nil {
		return StepResult{}, fmt.Errorf("%w: %s: decode: %w", ErrProvider, model, err)
	}
	if len(parsed.Choices) == 0 {
		return StepResult{}, fmt.Errorf("%w: %s: no choices", ErrProvider, model)
	}
	return stepResult(model, parsed.Choices[0].Message, req.Tools)
}

// stepResult turns the model's reply into a Step: its first tool call (which must
// be an offered tool), else its non-blank text.
func stepResult(model string, msg oaMessage, offered []Tool) (StepResult, error) {
	if len(msg.ToolCalls) > 0 {
		tc := msg.ToolCalls[0]
		var args map[string]any
		if err := json.Unmarshal([]byte(cmp.Or(tc.Function.Arguments, "{}")), &args); err != nil {
			return StepResult{}, fmt.Errorf("%w: %s: tool arguments: %w", ErrProvider, model, err)
		}
		if tc.ID == "" || !slices.ContainsFunc(offered, func(t Tool) bool { return t.Name == tc.Function.Name }) {
			return StepResult{}, fmt.Errorf("%w: %s: tool call %q (id %q) not offered or missing id", ErrProvider, model, tc.Function.Name, tc.ID)
		}
		if args == nil {
			args = map[string]any{}
		}
		return StepResult{ToolCall: &ToolCall{ID: tc.ID, Name: tc.Function.Name, Arguments: args}}, nil
	}
	if msg.Content == nil || strings.TrimSpace(*msg.Content) == "" {
		return StepResult{}, fmt.Errorf("%w: %s: empty reply", ErrProvider, model)
	}
	return StepResult{Message: msg.Content}, nil
}

func chatRequest(model string, req StepRequest) map[string]any {
	msgs := make([]oaMessage, len(req.Messages))
	for i, m := range req.Messages {
		om := oaMessage{Role: m.Role, ToolCallID: m.ToolCallID}
		if m.Content != "" || len(m.ToolCalls) == 0 {
			om.Content = &m.Content // a tool-call turn without text sends null
		}
		for _, tc := range m.ToolCalls {
			args, _ := json.Marshal(tc.Arguments) //nolint:errcheck // decoded from JSON, re-encodes
			om.ToolCalls = append(om.ToolCalls, oaToolCall{ID: tc.ID, Type: "function", Function: oaFunction{Name: tc.Name, Arguments: string(args)}})
		}
		msgs[i] = om
	}
	out := map[string]any{"model": model, "messages": msgs}
	if len(req.Tools) > 0 {
		tools := make([]oaTool, len(req.Tools))
		for i, t := range req.Tools {
			tools[i] = oaTool{Type: "function", Function: t}
		}
		out["tools"] = tools
		out["parallel_tool_calls"] = false
	}
	return out
}
