// Command chunk runs the Chunk service. It applies schema migrations on start.
package main

import (
	"context"
	"log"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hiitssumi/context402/services/chunk"
	"github.com/hiitssumi/context402/services/internal/serve"
	"github.com/hiitssumi/context402/services/migrations"
)

func main() {
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, serve.Env("DATABASE_URL"))
	if err != nil {
		log.Fatalf("db: %v", err)
	}
	defer pool.Close()
	if err := migrations.Apply(ctx, pool); err != nil {
		log.Fatalf("migrate: %v", err)
	}
	embedder, err := chunk.NewEmbedder(serve.Env("EMBEDDINGS_PROVIDER"))
	if err != nil {
		log.Fatal(err)
	}
	if err := serve.Run(ctx, "chunk", "8081", chunk.NewHandler(pool, serve.Env("INTERNAL_SECRET"), embedder)); err != nil {
		log.Fatal(err)
	}
}
