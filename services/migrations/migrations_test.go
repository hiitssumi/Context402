package migrations_test

import (
	"context"
	"testing"

	"github.com/hiitssumi/context402/services/internal/dbtest"
	"github.com/hiitssumi/context402/services/migrations"
)

func TestApplyMigratesFreshDatabaseIdempotently(t *testing.T) {
	ctx := context.Background()
	pool := dbtest.Fresh(t)

	for i := range 2 {
		if err := migrations.Apply(ctx, pool); err != nil {
			t.Fatalf("apply #%d: %v", i+1, err)
		}
	}

	for _, table := range []string{"owners", "slices", "chunks", "quotes", "receipts", "rejections"} {
		var exists bool
		if err := pool.QueryRow(ctx, "SELECT to_regclass($1) IS NOT NULL", "public."+table).Scan(&exists); err != nil {
			t.Fatalf("check %s: %v", table, err)
		}
		if !exists {
			t.Errorf("table %s missing after migrate", table)
		}
	}

	var embeddingType string
	err := pool.QueryRow(ctx, `SELECT format_type(atttypid, atttypmod) FROM pg_attribute
		WHERE attrelid = 'chunks'::regclass AND attname = 'embedding'`).Scan(&embeddingType)
	if err != nil {
		t.Fatalf("embedding column: %v", err)
	}
	if embeddingType != "vector" {
		t.Errorf("chunks.embedding type = %q, want vector", embeddingType)
	}
}
