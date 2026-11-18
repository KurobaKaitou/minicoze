package executor

import (
	"context"
	"fmt"
	"strings"
)

func knowledgeNodeExecute(node *Node, deps Deps, graph *Graph) (nodeExecute, error) {
	config, err := parseKnowledgeConfig(node)
	if err != nil {
		return nil, err
	}
	if deps.Retriever == nil {
		return nil, configError(node.ID, "knowledge node is not enabled: retriever is not injected")
	}
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		query, warnings := ResolveTemplate(graph, node.ID, config.Query, state)
		if strings.TrimSpace(query) == "" {
			return state, configError(node.ID, "knowledge node query resolved to empty text")
		}
		result, err := deps.Retriever.Retrieve(ctx, RetrieveParams{
			KnowledgeIDs: config.KnowledgeIDs,
			Query:        query,
			TopK:         config.TopK,
			MinRerank:    config.MinRerank,
		})
		if err != nil {
			return state, runtimeError(node.ID, "knowledge retrieve", err)
		}
		chunks, hits := chunksOf(result)
		out := map[string]any{
			"chunks": chunks,
			"hits":   hits,
			"count":  len(hits),
			"query":  query,
		}
		if len(hits) == 0 {
			warnings = append(warnings, "no knowledge chunk matched the query")
		}
		mergeWarnings(out, warnings)
		setNodeOutput(state, node.ID, out)
		return state, nil
	}, nil
}

func chunksOf(result *RetrieveResult) (string, []map[string]any) {
	if result == nil || len(result.Chunks) == 0 {
		return "", []map[string]any{}
	}
	var builder strings.Builder
	hits := make([]map[string]any, 0, len(result.Chunks))
	for index, chunk := range result.Chunks {
		seq := index + 1
		fmt.Fprintf(&builder, "[%d] %s\n", seq, strings.TrimSpace(chunk.Content))
		hits = append(hits, map[string]any{
			"index":         seq,
			"slice_id":      chunk.SliceID,
			"document_id":   chunk.DocumentID,
			"knowledge_id":  chunk.KnowledgeID,
			"document_name": chunk.DocumentName,
			"score":         chunk.Score,
			"content":       chunk.Content,
		})
	}
	return strings.TrimRight(builder.String(), "\n"), hits
}
