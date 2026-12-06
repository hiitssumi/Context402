// Command inference runs the Inference service.
package main

import (
	"context"
	"log"

	"github.com/hiitssumi/context402/services/inference"
	"github.com/hiitssumi/context402/services/internal/serve"
)

func main() {
	if err := serve.Run(context.Background(), "inference", "8082", inference.NewHandler(serve.Env("INTERNAL_SECRET"))); err != nil {
		log.Fatal(err)
	}
}
