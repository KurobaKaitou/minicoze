package http

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/infra/embedding"
	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/cloudwego/hertz/pkg/common/json"
)

const (
	defaultModelName = "bge-m3"
	defaultBatchSize = 16
	defaultDim       = 1024

	defaultTimeout = 60 * time.Second

	maxBatchSize = 64
)

func New() (embedding.Embedder, error) {
	addr := strings.TrimSpace(envkey.GetString("MINICOZE_EMBEDDING_ADDR"))
	if addr == "" {
		return nil, fmt.Errorf("MINICOZE_EMBEDDING_ADDR environment variable not set")
	}
	batch := envkey.GetIntD("MINICOZE_EMBEDDING_BATCH", defaultBatchSize)
	if batch <= 0 {
		batch = defaultBatchSize
	}
	if batch > maxBatchSize {
		batch = maxBatchSize
	}
	return &impl{
		addr:      strings.TrimRight(addr, "/"),
		model:     envkey.GetStringD("MINICOZE_EMBEDDING_MODEL", defaultModelName),
		dim:       envkey.GetIntD("MINICOZE_EMBEDDING_DIM", defaultDim),
		batchSize: batch,
		client:    &http.Client{Timeout: defaultTimeout},
	}, nil
}

type impl struct {
	addr      string
	model     string
	dim       int
	batchSize int
	client    *http.Client
}

func (i *impl) EmbedTexts(ctx context.Context, texts []string) ([][]float32, error) {
	if len(texts) == 0 {
		return nil, nil
	}
	out := make([][]float32, 0, len(texts))
	for start := 0; start < len(texts); start += i.batchSize {
		end := min(start+i.batchSize, len(texts))
		vecs, err := i.embedBatch(ctx, texts[start:end])
		if err != nil {
			return nil, err
		}
		out = append(out, vecs...)
	}
	return out, nil
}

type embeddingRequest struct {
	Model string   `json:"model"`
	Input []string `json:"input"`
}

type embeddingResponse struct {
	Data []struct {
		Index     int       `json:"index"`
		Embedding []float32 `json:"embedding"`
	} `json:"data"`

	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

func (i *impl) embedBatch(ctx context.Context, texts []string) ([][]float32, error) {
	body, err := json.Marshal(&embeddingRequest{Model: i.model, Input: texts})
	if err != nil {
		return nil, fmt.Errorf("marshal embedding request failed,err=%w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, i.addr+"/v1/embeddings", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("build embedding request failed,err=%w", err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := i.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("call embedding service(%s) failed,err=%w", i.addr, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("embedding service returned %d", resp.StatusCode)
	}

	var parsed embeddingResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("decode embedding response failed,err=%w", err)
	}
	if parsed.Error != nil {
		return nil, fmt.Errorf("embedding service error: %s", parsed.Error.Message)
	}
	if len(parsed.Data) != len(texts) {
		return nil, fmt.Errorf("embedding count mismatch: want %d, got %d", len(texts), len(parsed.Data))
	}
	out := make([][]float32, len(texts))
	for _, d := range parsed.Data {
		if d.Index < 0 || d.Index >= len(out) {
			return nil, fmt.Errorf("embedding index %d out of range", d.Index)
		}
		if i.dim > 0 && len(d.Embedding) != i.dim {
			return nil, fmt.Errorf("embedding dim mismatch: want %d, got %d", i.dim, len(d.Embedding))
		}
		out[d.Index] = d.Embedding
	}
	for idx, v := range out {
		if v == nil {
			return nil, fmt.Errorf("embedding for index %d is missing", idx)
		}
	}
	return out, nil
}
