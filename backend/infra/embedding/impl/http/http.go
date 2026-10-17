package http

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"sort"
	"strconv"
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

	errBodyLimit = 2048
)

type hybridRequest struct {
	Texts        []string `json:"texts"`
	ReturnDense  bool     `json:"return_dense"`
	ReturnSparse bool     `json:"return_sparse"`
	IsQuery      bool     `json:"is_query"`
}

type hybridResponse struct {
	Dense  [][]float32          `json:"dense"`
	Sparse []map[string]float64 `json:"sparse"`
	Detail string               `json:"detail"`
}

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

func (i *impl) EmbedHybrid(ctx context.Context, texts []string, isQuery bool) (*embedding.HybridResult, error) {
	if len(texts) == 0 {
		return &embedding.HybridResult{}, nil
	}
	out := &embedding.HybridResult{
		Dense:  make([][]float32, 0, len(texts)),
		Sparse: make([]embedding.SparseVector, 0, len(texts)),
	}
	for start := 0; start < len(texts); start += i.batchSize {
		end := min(start+i.batchSize, len(texts))
		dense, sparse, err := i.embeddingHybridBatch(ctx, texts[start:end], isQuery)
		if err != nil {
			return nil, err
		}
		out.Dense = append(out.Dense, dense...)
		out.Sparse = append(out.Sparse, sparse...)
	}
	return out, nil
}

func (i *impl) embeddingHybridBatch(ctx context.Context, texts []string, isQuery bool) ([][]float32, []embedding.SparseVector, error) {
	body, err := json.Marshal(&hybridRequest{Texts: texts, ReturnDense: true, ReturnSparse: true, IsQuery: isQuery})
	if err != nil {
		return nil, nil, fmt.Errorf("marshal hybrid embedding request failed,err=%w", err)
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, i.addr+"/embed", bytes.NewReader(body))
	if err != nil {
		return nil, nil, fmt.Errorf("build hybrid embedding request failed,err=%w", err)
	}
	request.Header.Set("Content-Type", "application/json")

	resp, err := i.client.Do(request)
	if err != nil {
		return nil, nil, fmt.Errorf("call embedding service(%s)/embed failed,err=%w", i.addr, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		buf := make([]byte, errBodyLimit)
		n, _ := resp.Body.Read(buf)
		return nil, nil, fmt.Errorf("embedding service /embed returned %d: %s", resp.StatusCode, truncate(string(buf[:n]), errBodyLimit))
	}

	var parsed hybridResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, nil, fmt.Errorf("decode hybrid embedding response failed,err=%w", err)
	}
	if parsed.Detail != "" {
		return nil, nil, fmt.Errorf("embedding service /embed returned %s", parsed.Detail)
	}
	if len(parsed.Dense) != len(texts) {
		return nil, nil, fmt.Errorf("hybrid embedding dense count mismatch: want %d, got %d", len(texts), len(parsed.Dense))
	}
	if len(parsed.Sparse) != len(texts) {
		return nil, nil, fmt.Errorf("hybrid embedding sparse count mismatch: want %d, got %d", len(texts), len(parsed.Sparse))
	}
	sparse := make([]embedding.SparseVector, 0, len(texts))
	for idx, m := range parsed.Sparse {
		sparseVector, err := toSparseVector(m)
		if err != nil {
			return nil, nil, fmt.Errorf("hybrid embedding sparse[%d] invalid: %w", idx, err)
		}
		sparse = append(sparse, sparseVector)
	}
	for idx, v := range parsed.Dense {
		if i.dim > 0 && len(v) != i.dim {
			return nil, nil, fmt.Errorf("hybrid embedding dim mismatch at %d: want %d, got %d", idx, i.dim, len(v))
		}
	}
	return parsed.Dense, sparse, nil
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

func toSparseVector(m map[string]float64) (embedding.SparseVector, error) {
	if len(m) == 0 {
		return embedding.SparseVector{}, nil
	}
	type pair struct {
		idx uint32
		val float32
	}
	pairs := make([]pair, 0, len(m))
	for k, v := range m {
		id, err := strconv.ParseUint(k, 10, 32)
		if err != nil {
			return embedding.SparseVector{}, fmt.Errorf("token id %q is not a uint32: %w", k, err)
		}
		pairs = append(pairs, pair{uint32(id), float32(v)})
	}
	sort.Slice(pairs, func(a, b int) bool {
		return pairs[a].idx < pairs[b].idx
	})

	out := embedding.SparseVector{Indices: make([]uint32, 0, len(pairs)), Values: make([]float32, 0, len(pairs))}
	for _, p := range pairs {
		out.Indices = append(out.Indices, p.idx)
		out.Values = append(out.Values, p.val)
	}
	return out, nil
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}
