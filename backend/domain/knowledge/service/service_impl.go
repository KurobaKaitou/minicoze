package service

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser"
	"github.com/KurobaKaitou/minicoze/backend/infra/embedding"
	"github.com/KurobaKaitou/minicoze/backend/infra/es"
	"github.com/KurobaKaitou/minicoze/backend/infra/eventbus"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/milvus"
	"github.com/KurobaKaitou/minicoze/backend/infra/storage"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/consts"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/hertz/pkg/common/json"
)

func NewKnowledgeDomain(ctx context.Context, c *Components) KnowledgeService {
	return &serviceImpl{
		Components: c,
	}
}

type Components struct {
	KnowledgeRepo repository.KnowledgeRepository
	DocumentRepo  repository.DocumentRepository
	SliceRepo     repository.SliceRepository
	Storage       storage.Storage
	IDGen         idgen.IDGenerator
	Producer      eventbus.Producer
	DocParser     parser.Manager
	Embedder      embedding.Embedder
	VectorStore   milvus.VectorStore
	TextStore     es.Client
}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) ResegmentDocuments(ctx context.Context, params ResegmentParams, userID int64) ([]int64, error) {
	if params.KnowledgeID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge id is required"))
	}
	if len(params.DocumentIDs) == 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document ids is required"))
	}
	if _, err := s.KnowledgeRepo.GetByID(ctx, params.KnowledgeID); err != nil {
		return nil, err
	}

	accepted := make([]int64, 0, len(params.DocumentIDs))
	docs := make([]*entity.Document, 0, len(params.DocumentIDs))
	for _, docID := range params.DocumentIDs {
		if docID <= 0 {
			continue
		}
		docDO, err := s.DocumentRepo.GetByID(ctx, docID)
		if err != nil {
			if codeOf(err) == errno.ErrKnowledgeDocumentNotFoundCode {
				continue // 已删或不存在：跳过，不拖累同批其它文档
			}
			return nil, err
		}
		if docDO.KnowledgeID != params.KnowledgeID {
			continue // 不属于这个知识库
		}
		if docDO.URI == "" {
			continue // 没有原件，重新解析无从下手
		}

		// 策略覆盖：只改传了的那个，另一个沿用文档原有快照
		var ruleToWrite *entity.DocumentParseRule
		if params.ChunkStrategy != nil || params.ParsingStrategy != nil {
			rule := &entity.DocumentParseRule{}
			if docDO.ParseRule != nil {
				cp := *docDO.ParseRule
				rule = &cp
			}
			if params.ParsingStrategy != nil {
				rule.ParsingStrategy = params.ParsingStrategy
			}
			if params.ChunkStrategy != nil {
				rule.ChunkStrategy = params.ChunkStrategy
			}
			ruleToWrite = rule
		}

		if err := s.DocumentRepo.ResetForReindex(ctx, docID, ruleToWrite); err != nil {
			return nil, err
		}
		accepted = append(accepted, docID)
		docs = append(docs, &entity.Document{ID: docID, KnowledgeID: params.KnowledgeID})
	}
	if len(accepted) == 0 {
		return nil, nil
	}
	// 投批量事件（投递失败就 return err，让 HTTP 500 暴露出来 —— 与 CreateDocument 同口径）
	if err := s.emit(ctx, entity.NewIndexDocumentsEvent(params.KnowledgeID, docs...)); err != nil {
		return nil, err
	}
	return accepted, nil
}

func (s *serviceImpl) CreateKnowledge(ctx context.Context, params CreateKnowledgeParams, userID int64) (*entity.Knowledge, error) {
	name := strings.TrimSpace(params.Name)
	if name == "" {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge name is required"))
	}
	if params.SpaceID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "space id is required"))
	}
	knowledgeDO := &entity.Knowledge{
		Name:        name,
		SpaceID:     params.SpaceID,
		Description: params.Description,
		IconURI:     params.IconURI,
		FormatType:  entity.FormatType(params.FormatType),
		CreatorID:   userID,
		Status:      entity.KnowledgeStatusEffective,
	}
	if err := s.KnowledgeRepo.Create(ctx, knowledgeDO); err != nil {
		return nil, err
	}
	return s.KnowledgeRepo.GetByID(ctx, knowledgeDO.ID)
}

func (s *serviceImpl) GetKnowledge(ctx context.Context, knowledgeID int64) (*entity.Knowledge, error) {
	if knowledgeID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge id is required"))
	}
	return s.KnowledgeRepo.GetByID(ctx, knowledgeID)
}

func (s *serviceImpl) ListKnowledge(ctx context.Context, spaceID int64, keyword string) ([]*entity.Knowledge, error) {
	if spaceID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "space id is required"))
	}
	return s.KnowledgeRepo.ListBySpace(ctx, spaceID, keyword)
}

func (s *serviceImpl) UpdateKnowledge(ctx context.Context, params UpdateKnowledgeParams, userID int64) (*entity.Knowledge, error) {
	if params.KnowledgeID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge id is required"))
	}
	knowledgeDO, err := s.getOwnedKnowledge(ctx, params.KnowledgeID, userID)
	if err != nil {
		return nil, err
	}
	name, description, iconURI := knowledgeDO.Name, knowledgeDO.Description, knowledgeDO.IconURI
	status := int16(knowledgeDO.Status)
	if params.Name != nil {
		if strings.TrimSpace(*params.Name) == "" {
			return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge name is required"))
		}
		name = *params.Name
	}
	if params.Description != nil {
		description = *params.Description
	}
	if params.IconURI != nil {
		iconURI = *params.IconURI
	}
	if params.Status != nil {
		status = int16(*params.Status)
	}
	if err := s.KnowledgeRepo.Update(ctx, params.KnowledgeID, name, description, iconURI, status); err != nil {
		return nil, err
	}
	return s.KnowledgeRepo.GetByID(ctx, params.KnowledgeID)
}

func (s *serviceImpl) DeleteKnowledge(ctx context.Context, knowledgeID int64, userID int64) error {
	if knowledgeID <= 0 {
		return errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge id is required"))
	}
	if _, err := s.getOwnedKnowledge(ctx, knowledgeID, userID); err != nil {
		return err
	}
	if err := s.KnowledgeRepo.Delete(ctx, knowledgeID); err != nil {
		return err
	}
	if err := s.emit(ctx, entity.NewDropKnowledgeEvent(knowledgeID)); err != nil {
		return err
	}
	return nil
}

func (s *serviceImpl) CreateDocument(ctx context.Context, params CreateDocumentParams, userID int64) (*entity.Document, error) {
	knowledgeDO, err := s.getOwnedKnowledge(ctx, params.KnowledgeID, userID)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(params.Name)
	if name == "" {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document name is required"))
	}
	if params.URI == "" && strings.TrimSpace(params.CustomContent) == "" {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "either uri or custom_content is required"))
	}
	// source_type 显式传了就用,否则按来源推断
	sourceType := params.SourceType
	if sourceType == 0 && params.URI == "" {
		sourceType = int32(entity.SourceTypeCustomText)
	}
	ext := params.FileExtension
	if ext == "" {
		if params.URI != "" {
			ext = strings.ToLower(strings.TrimPrefix(filepath.Ext(params.URI), "."))
		} else {
			ext = "txt"
		}
	}
	documentDO := &entity.Document{
		KnowledgeID:   knowledgeDO.ID,
		Name:          name,
		FileExtension: ext,
		DocumentType:  entity.DocumentType(knowledgeDO.FormatType),
		URI:           params.URI,
		CreatorID:     userID,
		SpaceID:       knowledgeDO.SpaceID,
		SourceType:    entity.SourceType(sourceType),
		Status:        entity.DocumentStatusUploading,
		ParseRule: &entity.DocumentParseRule{
			ParsingStrategy: orDefaultParsing(params.ParsingStrategy),
			ChunkStrategy:   orDefaultChunk(params.ChunkStrategy),
		},
	}
	if err := s.DocumentRepo.Create(ctx, documentDO); err != nil {
		return nil, err
	}
	switch {
	case params.CustomContent != "":
		objectID, idErr := s.IDGen.GenID(ctx)
		if idErr != nil {
			_ = s.DocumentRepo.Delete(ctx, documentDO.ID)
			return nil, idErr
		}
		key := objectKey(knowledgeDO.ID, objectID, ext)
		if putErr := s.Storage.PutObject(ctx, key, strings.NewReader(params.CustomContent), int64(len(params.CustomContent)), contentTypeOf(ext)); putErr != nil {
			_ = s.DocumentRepo.Delete(ctx, documentDO.ID)
			return nil, putErr
		}
		if err := s.DocumentRepo.UpdateURI(ctx, documentDO.ID, key, int64(len(params.CustomContent)), int64(len([]rune(params.CustomContent)))); err != nil {
			return nil, err
		}
	case params.URI != "":
		size, exists, statErr := s.Storage.StatObject(ctx, params.URI)
		if statErr != nil {
			return nil, statErr
		}
		if !exists {
			return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "uploaded file not found:"+params.URI))
		}
		if err := s.DocumentRepo.UpdateURI(ctx, documentDO.ID, params.URI, size, 0); err != nil {
			return nil, err
		}
	}
	if err := s.emit(ctx, entity.NewIndexDocumentsEvent(knowledgeDO.ID, documentDO)); err != nil {
		return nil, err
	}
	return s.DocumentRepo.GetByID(ctx, documentDO.ID)
}

func (s *serviceImpl) GetDocument(ctx context.Context, documentID int64) (*entity.Document, error) {
	if documentID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document id is required"))
	}
	return s.DocumentRepo.GetByID(ctx, documentID)
}

func (s *serviceImpl) ListDocument(ctx context.Context, knowledgeID int64, keyword string, page, size int) ([]*entity.Document, int64, error) {
	if knowledgeID <= 0 {
		return nil, 0, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge id is required"))
	}
	offset, limit := pageToOffsetLimit(page, size)
	return s.DocumentRepo.ListByKnowledge(ctx, knowledgeID, keyword, offset, limit)
}

func (s *serviceImpl) UpdateDocument(ctx context.Context, params UpdateDocumentParams, userID int64) (*entity.Document, error) {
	if params.DocumentID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document id is required"))
	}
	documentDO, err := s.getOwnedDocument(ctx, params.DocumentID, userID)
	if err != nil {
		return nil, err
	}
	name := documentDO.Name
	if params.Name != nil {
		if strings.TrimSpace(*params.Name) == "" {
			return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "name is required"))
		}
		name = *params.Name
	}
	if err := s.DocumentRepo.UpdateName(ctx, params.DocumentID, name); err != nil {
		return nil, err
	}
	return s.DocumentRepo.GetByID(ctx, params.DocumentID)
}

func (s *serviceImpl) DeleteDocument(ctx context.Context, documentID, userID int64) error {
	if documentID <= 0 {
		return errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document id is required"))
	}
	documentDO, err := s.getOwnedDocument(ctx, documentID, userID)
	if err != nil {
		return err
	}
	sliceIDs, err := s.SliceRepo.ListIDsByDocument(ctx, documentID)
	if err != nil {
		return err
	}
	if err := s.DocumentRepo.Delete(ctx, documentID); err != nil {
		return err
	}
	if err := s.emit(ctx, entity.NewDeleteKnowledgeDataEvent(documentDO.KnowledgeID, sliceIDs)); err != nil {
		return err
	}
	return nil
}

func (s *serviceImpl) UploadDocumentFile(ctx context.Context, knowledgeID, userID int64, fileName string, r io.Reader, size int64) (*UploadResult, error) {
	if _, err := s.getOwnedKnowledge(ctx, knowledgeID, userID); err != nil {
		return nil, err
	}
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(fileName), "."))
	if ext == "" {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "cannot determine file extension from name: "+fileName))
	}
	objectID, err := s.IDGen.GenID(ctx)
	if err != nil {
		return nil, err
	}
	key := objectKey(knowledgeID, objectID, ext)
	if err := s.Storage.PutObject(ctx, key, r, size, contentTypeOf(ext)); err != nil {
		return nil, err
	}
	return &UploadResult{
		URI:           key,
		Size:          size,
		FileExtension: ext,
	}, nil
}

func (s *serviceImpl) ListSlice(ctx context.Context, documentID int64, page, size int) ([]*entity.Slice, int64, error) {
	if documentID <= 0 {
		return nil, 0, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document id is required"))
	}
	offset, limit := pageToOffsetLimit(page, size)
	return s.SliceRepo.ListByDocument(ctx, documentID, offset, limit)
}

func (s *serviceImpl) getOwnedKnowledge(ctx context.Context, knowledgeID, userID int64) (*entity.Knowledge, error) {
	knowledgeDO, err := s.KnowledgeRepo.GetByID(ctx, knowledgeID)
	if err != nil {
		return nil, err
	}
	if knowledgeDO.CreatorID != userID {
		return nil, errorx.New(errno.ErrKnowledgeNotFoundCode)
	}
	return knowledgeDO, nil
}

func (s *serviceImpl) getOwnedDocument(ctx context.Context, documentID, userID int64) (*entity.Document, error) {
	documentDO, err := s.DocumentRepo.GetByID(ctx, documentID)
	if err != nil {
		return nil, err
	}
	if documentDO.CreatorID != userID {
		return nil, errorx.New(errno.ErrKnowledgeDocumentNotFoundCode)
	}
	return documentDO, nil
}

func (s *serviceImpl) emit(ctx context.Context, event *entity.Event) error {
	if s.Producer == nil {
		return nil
	}
	body, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("marshal event failed,err=%w", err)
	}
	if err := s.Producer.Send(ctx, consts.MQTopicKnowledge, body); err != nil {
		return errorx.WrapByCode(err, errno.ErrKnowledgeMQSendFailCode, errorx.KV("msg", "send index event failed"))
	}
	return nil
}

func pageToOffsetLimit(page, size int) (int, int) {
	if page <= 0 {
		page = 1
	}
	if size <= 0 {
		size = 20
	}
	return (page - 1) * size, size
}

func contentTypeOf(ext string) string {
	switch ext {
	case "md":
		return "text/markdown; charset=utf-8"
	case "txt", "csv", "json":
		return "text/plain; charset=utf-8"
	case "pdf":
		return "application/pdf"
	default:
		return "application/octet-stream"
	}
}

func objectKey(knowledgeID, objectID int64, ext string) string {
	return fmt.Sprintf("knowledge/%d/document/%d/original.%s", knowledgeID, objectID, ext)

}

func orDefaultParsing(in *entity.ParsingStrategy) *entity.ParsingStrategy {
	if in != nil {
		return in
	}
	return &entity.ParsingStrategy{ParsingType: entity.ParsingTypeFast}
}

func orDefaultChunk(in *entity.ChunkStrategy) *entity.ChunkStrategy {
	if in != nil {
		return in
	}
	return entity.DefaultChunkStrategy()
}
