// Command inference runs the Inference service.
package main

import (
	"context"
	"log"
	"os"

	"github.com/hiitssumi/context402/services/inference"
	"github.com/hiitssumi/context402/services/internal/serve"
)

func main() {
	model, err := inference.NewModel(inference.Config{
		BaseURL:       os.Getenv("INFERENCE_BASE_URL"),
		APIKey:        serve.Env("INFERENCE_API_KEY"),
		Model:         os.Getenv("INFERENCE_MODEL"),
		FallbackModel: os.Getenv("INFERENCE_FALLBACK_MODEL"),
	})
	if err != nil {
		log.Fatal(err)
	}
	if err := serve.Run(context.Background(), "inference", "8082", inference.NewHandler(serve.Env("INTERNAL_SECRET"), model)); err != nil {
		log.Fatal(err)
	}
}
