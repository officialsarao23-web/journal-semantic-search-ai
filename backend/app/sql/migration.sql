-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Create journal_entries table with vector embedding support
CREATE TABLE IF NOT EXISTS journal_entries (
    id BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    user_id TEXT NOT NULL,
    content TEXT NOT NULL,
    embedding VECTOR(1024),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Drop old ivfflat index (prefer HNSW for better performance)
DROP INDEX IF EXISTS idx_journal_entries_embedding;

-- Create index for user_id lookups
CREATE INDEX IF NOT EXISTS idx_journal_entries_user_id 
    ON journal_entries (user_id);

-- Create hybrid search function (keyword + vector similarity)
CREATE OR REPLACE FUNCTION hybrid_search_journal(
  query_text text,
  query_embedding vector,
  match_count int DEFAULT 3
)
RETURNS TABLE(
  id bigint,
  user_id text,
  content text,
  similarity double precision,
  created_at timestamptz
)
LANGUAGE sql
AS $$
  SELECT
    id,
    user_id,
    content,
    1 - (embedding <=> query_embedding) AS similarity,
    created_at
  FROM journal_entries
  ORDER BY embedding <=> query_embedding
  LIMIT match_count;
$$;
