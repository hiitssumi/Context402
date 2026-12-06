// Package inference is the Inference service: one model Step per call, returning a message or a tool call.
package inference

import (
	"errors"
	"fmt"
	"log"
	"net/http"

	"github.com/hiitssumi/context402/services/internal/httpjson"
	"github.com/hiitssumi/context402/services/internal/secret"
)

// ToolCall is the model asking the Gateway to run a tool (e.g. fetch_chunks).
type ToolCall struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Arguments map[string]any `json:"arguments"`
}

// Message is one turn of the conversation. Assistant turns may carry ToolCalls;
// tool turns answer one by ToolCallID.
type Message struct {
	Role       string     `json:"role"`
	Content    string     `json:"content"`
	ToolCalls  []ToolCall `json:"toolCalls,omitempty"`
	ToolCallID string     `json:"toolCallId,omitempty"`
}

// Tool is a function the model may call; Parameters is a JSON Schema.
type Tool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters"`
}

// StepRequest is one Step of a Query. SessionID identifies the Query.
type StepRequest struct {
	SessionID string    `json:"sessionId"`
	Messages  []Message `json:"messages"`
	Tools     []Tool    `json:"tools"`
}

// StepResult is exactly one of Message or ToolCall.
type StepResult struct {
	Message  *string   `json:"message,omitempty"`
	ToolCall *ToolCall `json:"toolCall,omitempty"`
}

// NewHandler returns the Inference service's HTTP API. /internal/* requires the shared secret.
func NewHandler(sharedSecret string, model Model) http.Handler {
	internal := http.NewServeMux()
	internal.HandleFunc("POST /internal/step", func(w http.ResponseWriter, r *http.Request) {
		var req StepRequest
		if !httpjson.Decode(w, r, &req) {
			return
		}
		if err := validate(req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		res, err := model.Step(r.Context(), req)
		switch {
		case r.Context().Err() != nil:
			return // caller gone: nothing to answer
		case errors.Is(err, ErrProvider):
			log.Printf("inference: step: %v", err)
			http.Error(w, "inference provider unavailable", http.StatusBadGateway)
		case err != nil:
			log.Printf("inference: step: %v", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
		default:
			httpjson.Write(w, http.StatusOK, res)
		}
	})

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte("ok")) //nolint:errcheck // client gone is not actionable
	})
	mux.Handle("/internal/", secret.Require(sharedSecret, internal))
	return mux
}

var roles = map[string]bool{"system": true, "user": true, "assistant": true, "tool": true}

func validate(req StepRequest) error {
	if req.SessionID == "" {
		return errors.New("sessionId required")
	}
	if len(req.Messages) == 0 {
		return errors.New("messages required")
	}
	for i, m := range req.Messages {
		if !roles[m.Role] {
			return fmt.Errorf("messages[%d]: invalid role %q", i, m.Role)
		}
		if m.Role == "tool" && m.ToolCallID == "" {
			return fmt.Errorf("messages[%d]: tool message needs toolCallId", i)
		}
		for j, tc := range m.ToolCalls {
			if tc.ID == "" || tc.Name == "" {
				return fmt.Errorf("messages[%d].toolCalls[%d]: id and name required", i, j)
			}
		}
	}
	for i, t := range req.Tools {
		if t.Name == "" || t.Parameters == nil {
			return fmt.Errorf("tools[%d]: name and parameters required", i)
		}
	}
	return nil
}
