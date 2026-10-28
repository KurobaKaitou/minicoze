package client

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"sync"

	"github.com/KurobaKaitou/minicoze/backend/infra/milvus"
	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/milvus-io/milvus/client/v2/column"
	"github.com/milvus-io/milvus/client/v2/entity"
	"github.com/milvus-io/milvus/client/v2/index"
	"github.com/milvus-io/milvus/client/v2/milvusclient"
)

const (
	fieldID         = "id"
	fieldDocumentID = "document_id"
	fieldDense      = "dense"
	fieldSparse     = "sparse"
	fieldContent    = "content"

	contentMaxLen = 2048

	hnswM              = 16
	hnswEfConstruction = 200

	sparseDropRatio = 0.2
)

func New(ctx context.Context) (milvus.VectorStore, error) {
	addr := strings.TrimSpace(envkey.GetString("MINICOZE_MILVUS_ADDR"))
	if addr == "" {
		return nil, fmt.Errorf("MINICOZE_MILVUS_ADDR environment variable not set")
	}
	cli, err := milvusclient.New(ctx, &milvusclient.ClientConfig{Address: addr})
	if err != nil {
		return nil, fmt.Errorf("connect milvus(%s) failed,err=%w", addr, err)
	}
	return &impl{cli: cli, ensured: make(map[string]bool)}, nil
}

type impl struct {
	cli *milvusclient.Client

	mu      sync.Mutex
	ensured map[string]bool
}

func (i *impl) EnsureCollection(ctx context.Context, collection string, dim int) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.ensured[collection] {
		return nil
	}
	has, err := i.cli.HasCollection(ctx, milvusclient.NewHasCollectionOption(collection))
	if err != nil {
		return fmt.Errorf("check collection(%s) failed,err=%w", collection, err)
	}
	if !has {
		schema := entity.NewSchema().WithName(collection).
			WithDescription("minicoze knowledge vectors").
			WithField(entity.NewField().WithName(fieldID).WithDataType(entity.FieldTypeInt64).WithIsPrimaryKey(true)).
			WithField(entity.NewField().WithName(fieldDocumentID).WithDataType(entity.FieldTypeInt64)).
			WithField(entity.NewField().WithName(fieldDense).WithDataType(entity.FieldTypeFloatVector).WithDim(int64(dim))).
			WithField(entity.NewField().WithName(fieldSparse).WithDataType(entity.FieldTypeSparseVector)).
			WithField(entity.NewField().WithName(fieldContent).WithDataType(entity.FieldTypeVarChar).WithMaxLength(contentMaxLen))

		if err := i.cli.CreateCollection(ctx, milvusclient.NewCreateCollectionOption(collection, schema)); err != nil {
			return fmt.Errorf("create collection(%s) failed,err=%w", collection, err)
		}
		if _, err := i.cli.CreateIndex(ctx, milvusclient.NewCreateIndexOption(collection, fieldDense, index.NewHNSWIndex(entity.COSINE, hnswM, hnswEfConstruction))); err != nil {
			return fmt.Errorf("create dense index(%s) failed,err=%w", collection, err)
		}
		if _, err := i.cli.CreateIndex(ctx, milvusclient.NewCreateIndexOption(collection, fieldSparse, index.NewSparseInvertedIndex(entity.IP, sparseDropRatio))); err != nil {
			return fmt.Errorf("create sparse index(%s) failed,err=%w", collection, err)
		}
		logs.CtxInfof(ctx, "[milvus] collection(%s) created (dim=%d)", collection, dim)
	} else if err := i.verifyCollection(ctx, collection, dim); err != nil {
		return err
	}
	task, err := i.cli.LoadCollection(ctx, milvusclient.NewLoadCollectionOption(collection))
	if err != nil {
		return fmt.Errorf("load collection(%s) failed,err=%w", collection, err)
	}
	if err := task.Await(ctx); err != nil {
		return fmt.Errorf("await load collection(%s) failed,err=%w", collection, err)
	}
	i.ensured[collection] = true
	return nil
}

func (i *impl) Upsert(ctx context.Context, collection string, rows []milvus.Row) error {
	if len(rows) == 0 {
		return nil
	}
	dim := len(rows[0].Dense)
	if dim == 0 {
		return fmt.Errorf("upsert into %s: empty dense vector", collection)
	}
	ids := make([]int64, 0, len(rows))
	docIDs := make([]int64, 0, len(rows))
	dense := make([][]float32, 0, len(rows))
	contents := make([]string, 0, len(rows))

	for _, r := range rows {
		if len(r.Dense) != dim {
			return fmt.Errorf("upsert into %s: inconsistent dense dim (%d vs %d)", collection, len(r.Dense), dim)
		}
		ids = append(ids, r.SliceID)
		docIDs = append(docIDs, r.DocumentID)
		dense = append(dense, r.Dense)
		contents = append(contents, truncateRunes(r.Content, contentMaxLen))
	}

	sparseCol := make([]entity.SparseEmbedding, 0, len(rows))
	for _, row := range rows {
		positions, values := []uint32{}, []float32{}
		if row.Sparse != nil {
			positions, values = row.Sparse.Positions, row.Sparse.Values
		}
		se, err := entity.NewSliceSparseEmbedding(positions, values)
		if err != nil {
			return fmt.Errorf("build sparse embedding for slice %d failed,err=%w", row.SliceID, err)
		}
		sparseCol = append(sparseCol, se)
	}

	opt := milvusclient.NewColumnBasedInsertOption(collection).
		WithInt64Column(fieldID, ids).
		WithInt64Column(fieldDocumentID, docIDs).
		WithFloatVectorColumn(fieldDense, dim, dense).
		WithVarcharColumn(fieldContent, contents).
		WithColumns(column.NewColumnSparseVectors(fieldSparse, sparseCol))

	if _, err := i.cli.Upsert(ctx, opt); err != nil {
		return fmt.Errorf("upsert %d rows into %s failed,err=%w", len(rows), collection, err)
	}
	return nil
}

func (i *impl) DeleteByIDs(ctx context.Context, collection string, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	if _, err := i.cli.Delete(ctx, milvusclient.NewDeleteOption(collection).WithInt64IDs(fieldID, ids)); err != nil {
		if isNotExist(err) {
			return nil
		}
		return fmt.Errorf("delete %d ids from %s failed,err=%w", len(ids), collection, err)
	}
	return nil
}

func (i *impl) Search(ctx context.Context, collection string, dense []float32, topK int) ([]milvus.Hit, error) {
	if len(dense) == 0 {
		return nil, fmt.Errorf("search %s: empty query vector", collection)
	}
	if topK <= 0 {
		topK = 10
	}
	rsList, err := i.cli.Search(ctx, milvusclient.
		NewSearchOption(collection, topK, []entity.Vector{entity.FloatVector(dense)}).
		WithANNSField(fieldDense).
		WithConsistencyLevel(entity.ClStrong).
		WithOutputFields(fieldDocumentID))
	if err != nil {
		if isNotExist(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("search %s failed,err=%w", collection, err)
	}
	return parseSearchResults(rsList, topK), nil
}

func (i *impl) SearchSparse(ctx context.Context, collection string, query milvus.SparseVector, topK int) ([]milvus.Hit, error) {
	if len(query.Positions) != len(query.Values) {
		return nil, fmt.Errorf("search sparse %s: length mismatch (%d vs %d)", collection, len(query.Positions), len(query.Values))
	}
	if len(query.Positions) == 0 {
		return nil, nil
	}
	if topK <= 0 {
		topK = 10
	}
	emb, err := entity.NewSliceSparseEmbedding(query.Positions, query.Values)
	if err != nil {
		return nil, fmt.Errorf("build sparse query for %s failed,err=%w", collection, err)
	}
	rsList, err := i.cli.Search(ctx,
		milvusclient.NewSearchOption(collection, topK, []entity.Vector{emb}).
			WithANNSField(fieldSparse).
			WithConsistencyLevel(entity.ClStrong).
			WithOutputFields(fieldDocumentID))
	if err != nil {
		if isNotExist(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("search sparse %s failed,err=%w", collection, err)
	}
	return parseSearchResults(rsList, topK), nil
}

func (i *impl) DropCollection(ctx context.Context, collection string) error {
	if err := i.cli.DropCollection(ctx, milvusclient.NewDropCollectionOption(collection)); err != nil {
		if isNotExist(err) {
			return nil
		}
		return fmt.Errorf("drop collection %s failed,err=%w", collection, err)
	}
	i.mu.Lock()
	delete(i.ensured, collection)
	i.mu.Unlock()
	return nil
}

func (i *impl) verifyCollection(ctx context.Context, collection string, dim int) error {
	desc, err := i.cli.DescribeCollection(ctx, milvusclient.NewDescribeCollectionOption(collection))
	if err != nil {
		return fmt.Errorf("describe collection %s failed,err=%w", collection, err)
	}
	if desc != nil && desc.Schema != nil {
		for _, f := range desc.Schema.Fields {
			if f.Name != fieldDense {
				continue
			}
			raw, ok := f.TypeParams[entity.TypeParamDim]
			if !ok {
				continue
			}
			found, convErr := strconv.Atoi(raw)
			if convErr != nil {
				return fmt.Errorf("collection(%s) dense dim parse(%q) unparseable,err=%w", collection, raw, convErr)
			}
			if found != dim {
				return fmt.Errorf("collection(%s) dense dim mismatch: existing=%d want=%d", collection, found, dim)
			}
		}
	}
	indexes, err := i.cli.ListIndexes(ctx, milvusclient.NewListIndexOption(collection))
	if err != nil {
		return fmt.Errorf("list indexes(%s) failed,err=%w", collection, err)
	}
	if len(indexes) == 0 {
		return fmt.Errorf("collection(%s) exists but has no index", collection)
	}
	return nil
}

func parseSearchResults(rsList []milvusclient.ResultSet, topK int) []milvus.Hit {
	hits := make([]milvus.Hit, 0, topK)
	for _, rs := range rsList {
		var docIDs []int64
		if col := rs.GetColumn(fieldDocumentID); col != nil {
			docIDs = col.FieldData().GetScalars().GetLongData().GetData()
		}
		for idx := 0; idx < rs.ResultCount; idx++ {
			id, _ := rs.IDs.GetAsInt64(idx)
			var docID int64
			if idx < len(docIDs) {
				docID = docIDs[idx]
			}
			hits = append(hits, milvus.Hit{SliceID: id, DocumentID: docID, Score: rs.Scores[idx]})
		}
	}
	return hits
}

func isNotExist(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "not found") || strings.Contains(msg, "notfound") ||
		strings.Contains(msg, "collection not exist") ||
		strings.Contains(msg, "can't find collection") || strings.Contains(msg, "cannot find collection")
}

// truncateRunes 按 rune 截断（varchar 超长会让整批写入失败）
func truncateRunes(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return string(runes[:max])
}
