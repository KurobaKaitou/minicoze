package elasticsearch

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strconv"
	"strings"
	"sync"

	"github.com/KurobaKaitou/minicoze/backend/infra/es"
	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/elastic/go-elasticsearch/v8"
	"github.com/elastic/go-elasticsearch/v8/esapi"
)

const (
	indexBody = `
{
  "settings": {
    "number_of_shards": 1,
    "number_of_replicas": 0,
    "refresh_interval": "10ms"
  },
  "mappings": {
    "properties": {
      "id": {
        "type": "long"
      },
      "creator_id": {
        "type": "long"
      },
      "text_content": {
        "type": "text",
        "analyzer": "ik_max_word",
        "search_analyzer": "ik_smart"
      }
    }
  }
}`
	errBodyLimit = 2048
)

func New(ctx context.Context) (es.Client, error) {
	addr := strings.TrimSpace(envkey.GetString("MINICOZE_ES_ADDR"))
	if addr == "" {
		return nil, fmt.Errorf("MINICOZE_ES_ADDR environment variable not set")
	}
	cli, err := elasticsearch.NewClient(elasticsearch.Config{Addresses: []string{addr}})
	if err != nil {
		return nil, fmt.Errorf("connect elasticsearch(%s) failed,err=%w", addr, err)
	}
	return &impl{cli: cli, ensured: make(map[string]bool)}, nil
}

type impl struct {
	cli *elasticsearch.Client

	mu      sync.Mutex
	ensured map[string]bool
}

func (i *impl) EnsureIndex(ctx context.Context, index string) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.ensured[index] {
		return nil
	}
	existRes, err := esapi.IndicesExistsRequest{Index: []string{index}}.Do(ctx, i.cli)
	if err != nil {
		return fmt.Errorf("check index(%s) exists failed,err=%w", index, err)
	}
	status := existRes.StatusCode
	_ = existRes.Body.Close()

	switch status {
	case 200:
	case 404:
		createRes, err := esapi.IndicesCreateRequest{
			Index: index,
			Body:  strings.NewReader(indexBody),
		}.Do(ctx, i.cli)

		if err != nil {
			return fmt.Errorf("create index(%s) failed,err=%w", index, err)
		}
		defer closeBody(createRes)
		if createRes.IsError() {
			return fmt.Errorf("create index(%s) failed,err=%s", index, readErrBody(createRes))
		}
		logs.CtxInfof(ctx, "[es] index(%s) created", index)
	default:
		return fmt.Errorf("check index(%s) failed,status=%d", index, status)
	}
	i.ensured[index] = true
	return nil
}

func (i *impl) IndexDocs(ctx context.Context, index string, docs []es.Doc) error {
	if len(docs) == 0 {
		return nil
	}
	if err := i.EnsureIndex(ctx, index); err != nil {
		return err
	}
	var buf bytes.Buffer
	for _, d := range docs {
		meta := map[string]any{"index": map[string]any{
			"_index": index,
			"_id":    strconv.FormatInt(d.ID, 10),
		}}
		metaLine, err := json.Marshal(meta)
		if err != nil {
			return fmt.Errorf("marshal bulk meta of slice %d failed,err=%w", d.ID, err)
		}
		docLine, err := json.Marshal(map[string]any{
			"id":           d.ID,
			"creator_id":   d.CreatorID,
			"text_content": d.TextContent,
		})
		if err != nil {
			return fmt.Errorf("marshal bulk doc of slice %d failed,err=%w", d.ID, err)
		}
		buf.Write(metaLine)
		buf.WriteByte('\n')
		buf.Write(docLine)
		buf.WriteByte('\n')
	}
	res, err := esapi.BulkRequest{Index: index, Body: bytes.NewReader(buf.Bytes())}.Do(ctx, i.cli)
	if err != nil {
		return fmt.Errorf("bulk index %d docs into %s failed,err=%w", len(docs), index, err)
	}
	defer closeBody(res)
	body, err := io.ReadAll(res.Body)
	if err != nil {
		return fmt.Errorf("read bulk response of %s failed,err=%w", index, err)
	}
	if res.IsError() {
		return fmt.Errorf("bulk index %d docs into %s failed,status=%d body=%s", len(docs), index, res.StatusCode, truncate(string(body), errBodyLimit))
	}
	var parsed bulkResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return fmt.Errorf("unmarshal bulk response of %s failed,err=%w", index, err)
	}
	if parsed.Errors {
		return fmt.Errorf("bulk index %d docs into %s partially failed,err=%s", len(docs), index, parsed.firstError())
	}
	return nil
}

func (i *impl) DeleteByIDs(ctx context.Context, index string, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	var buf bytes.Buffer
	for _, id := range ids {
		metaLine, err := json.Marshal(map[string]any{"delete": map[string]any{
			"_index": index,
			"_id":    strconv.FormatInt(id, 10),
		}})
		if err != nil {
			return fmt.Errorf("marshal bulk delete meta of slice %d failed,err=%w", id, err)
		}
		buf.Write(metaLine)
		buf.WriteByte('\n')
	}
	res, err := esapi.BulkRequest{Index: index, Body: bytes.NewReader(buf.Bytes())}.Do(ctx, i.cli)
	if err != nil {
		return fmt.Errorf("bulk delete %d docs from %s failed,err=%w", len(ids), index, err)
	}
	defer closeBody(res)

	body, err := io.ReadAll(res.Body)
	if err != nil {
		return fmt.Errorf("read bulk delete response of %s failed,err=%w", index, err)
	}
	if res.StatusCode == 404 || isIndexNotFound(body) {
		return nil
	}
	if res.IsError() {
		return fmt.Errorf("bulk delete %d docs from %s failed,status=%d body=%s", len(ids), index, res.StatusCode, truncate(string(body), errBodyLimit))
	}
	var parsed bulkResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return fmt.Errorf("unmarshal bulk delete response of %s failed,err=%w", index, err)
	}
	if parsed.Errors {
		if !parsed.allNotFound() {
			return fmt.Errorf("bulk delete %d docs from %s partially failed,err=%s", len(ids), index, parsed.firstError())
		}
	}
	return nil
}

func (i *impl) Search(ctx context.Context, index string, query string, topK int, minScore float64) ([]es.Hit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, fmt.Errorf("search %s: empty query", index)
	}
	if topK <= 0 {
		topK = 10
	}
	request := map[string]any{
		"query":   map[string]any{"match": map[string]any{"text_content": query}},
		"size":    topK,
		"_source": false,
	}
	if minScore > 0 {
		request["min_score"] = minScore
	}
	body, err := json.Marshal(request)
	if err != nil {
		return nil, fmt.Errorf("marshal search body for %s failed,err=%w", index, err)
	}
	res, err := esapi.SearchRequest{
		Index: []string{index},
		Body:  bytes.NewReader(body),
	}.Do(ctx, i.cli)
	if err != nil {
		return nil, fmt.Errorf("search %s failed,err=%w", index, err)
	}
	defer closeBody(res)

	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, fmt.Errorf("read search response of %s failed,err=%w", index, err)
	}

	if res.StatusCode == 404 || isIndexNotFound(raw) {
		return nil, nil
	}
	if res.IsError() {
		return nil, fmt.Errorf("search %s failed,status=%d body=%s", index, res.StatusCode, truncate(string(raw), errBodyLimit))
	}
	var parsed searchResponse
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("unmarshal search response of %s failed,err=%w", index, err)
	}
	hits := make([]es.Hit, 0, len(parsed.Hits.Hits))
	for _, hit := range parsed.Hits.Hits {
		id, err := strconv.ParseInt(hit.ID, 10, 64)
		if err != nil {
			logs.CtxWarnf(ctx, "[es] unexpect _id %q in %s, skip", hit.ID, index)
			continue
		}
		hits = append(hits, es.Hit{ID: id, Score: hit.Score})
	}
	return hits, nil
}

func (i *impl) DropIndex(ctx context.Context, index string) error {
	res, err := esapi.IndicesDeleteRequest{Index: []string{index}}.Do(ctx, i.cli)
	if err != nil {
		return fmt.Errorf("drop index(%s) failed,err=%w", index, err)
	}
	defer closeBody(res)

	body, _ := io.ReadAll(res.Body)
	if res.StatusCode != 404 && res.IsError() {
		return fmt.Errorf("drop index(%s) failed,status=%d body=%s", index, res.StatusCode, truncate(string(body), errBodyLimit))
	}
	i.mu.Lock()
	delete(i.ensured, index)
	i.mu.Unlock()
	return nil
}

type bulkResponse struct {
	Errors bool `json:"errors"`
	Items  []struct {
		Index *struct {
			Status int             `json:"status"`
			Error  json.RawMessage `json:"error"`
		} `json:"index"`
		Delete *struct {
			Status int             `json:"status"`
			Error  json.RawMessage `json:"error"`
		} `json:"delete"`
	} `json:"items"`
}

func (r bulkResponse) firstError() string {
	for _, item := range r.Items {
		if item.Index != nil && item.Index.Status >= 300 {
			return fmt.Sprintf("status=%d error=%s", item.Index.Status, truncate(string(item.Index.Error), 256))
		}
		if item.Delete != nil && item.Delete.Status >= 300 {
			return fmt.Sprintf("status=%d error=%s", item.Delete.Status, truncate(string(item.Delete.Error), 256))
		}
	}
	return "unknown bulk error"
}

func (r bulkResponse) allNotFound() bool {
	if len(r.Items) == 0 {
		return false
	}
	for _, item := range r.Items {
		switch {
		case item.Delete != nil:
			if item.Delete.Status != 404 {
				return false
			}
		case item.Index != nil:
			if item.Index.Status != 404 {
				return false
			}
		default:
			return false
		}
	}
	return true
}

type searchResponse struct {
	Hits struct {
		Hits []struct {
			ID    string  `json:"_id"`
			Score float64 `json:"_score"`
		} `json:"hits"`
	} `json:"hits"`
}

func closeBody(res *esapi.Response) {
	if res != nil && res.Body != nil {
		_ = res.Body.Close()
	}
}

func readErrBody(res *esapi.Response) string {
	b, err := io.ReadAll(io.LimitReader(res.Body, errBodyLimit))
	if err != nil {
		return fmt.Sprintf("status=%d (read body failed: %v)", res.StatusCode, err)
	}
	return fmt.Sprintf("status=%d body=%s", res.StatusCode, truncate(string(b), errBodyLimit))
}

func isIndexNotFound(body []byte) bool {
	return bytes.Contains(body, []byte("index_not_found_exception")) || bytes.Contains(body, []byte("no such index"))
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}
