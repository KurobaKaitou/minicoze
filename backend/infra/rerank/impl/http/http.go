package http

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/infra/rerank"
	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/cloudwego/hertz/pkg/common/json"
)

const (
	defaultTimeoutSec = 8
	errBodyLimit      = 2048
)

type rerankRequest struct {
	Query     string   `json:"query"`
	Passages  []string `json:"passages"`
	Normalize bool     `json:"normalize"`
}

type rerankResponse struct {
	Scores []float32 `json:"scores"`
	CostMS int64     `json:"cost_ms"`
	Detail string    `json:"detail"`
}

func New() (rerank.Reranker, error) {
	addr := strings.TrimSpace(envkey.GetString("MINICOZE_REARNK_ADDR"))
	if addr == "" {
		addr = strings.TrimSpace(envkey.GetString("MINICOZE_EMBEDDING_ADDR"))
	}
	if addr == "" {
		return nil, fmt.Errorf("MINICOZE_RERANK_ADDR / MINICOZE_EMBEDDING_ADDR environment variable not set")
	}
	timeoutSec := envkey.GetIntD("MINICOZE_RERANK_TIMEOUT_SEC", defaultTimeoutSec)
	if timeoutSec <= 0 {
		timeoutSec = defaultTimeoutSec
	}
	return &impl{
		addr:   strings.TrimRight(addr, "/"),
		client: &http.Client{Timeout: time.Duration(timeoutSec) * time.Second},
	}, nil
}

type impl struct {
	addr   string
	client *http.Client
}

func (i *impl) Rerank(ctx context.Context, query string, passages []string) (*rerank.Result, error) {
	if strings.TrimSpace(query) == "" || len(passages) == 0 {
		return &rerank.Result{}, nil
	}
	body, err := json.Marshal(&rerankRequest{Query: query, Passages: passages, Normalize: true})
	if err != nil {
		return nil, fmt.Errorf("marshal rerank request failed,err=%w", err)
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, i.addr+"/rerank", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("build rerank request failed,err=%w", err)
	}
	request.Header.Set("Content-Type", "application/json")

	response, err := i.client.Do(request)
	if err != nil {
		return nil, fmt.Errorf("call rerank service(%s)/rerank failed,err=%w", i.addr, err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode != http.StatusOK {
		buf := make([]byte, errBodyLimit)
		n, _ := response.Body.Read(buf)
		return nil, fmt.Errorf("rerank service returned %d: %s", response.StatusCode, truncate(string(buf[:n]), errBodyLimit))
	}

	var parsed rerankResponse
	if err := json.NewDecoder(response.Body).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("decode rerank response failed,err=%w", err)
	}
	if parsed.Detail != "" {
		return nil, fmt.Errorf("rerank service returned %s", parsed.Detail)
	}
	if len(parsed.Scores) != len(passages) {
		return nil, fmt.Errorf("rerank score count mismatch, want %d, got %d", len(passages), len(parsed.Scores))
	}
	return &rerank.Result{Scores: parsed.Scores, CostMS: parsed.CostMS}, nil
}

func truncate(s string, n int) string {
	if len(s) < n {
		return s
	}
	return s[:n] + "..."
}
