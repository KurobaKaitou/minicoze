package knowledge

import (
	"context"
	"io"

	"github.com/KurobaKaitou/minicoze/backend/api/model/knowledge"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC knowledgeService.KnowledgeService
	UserSVC   userService.UserService
}

func (s *ApplicationService) CreateKnowledge(ctx context.Context, req *knowledge.CreateKnowledgeRequest) (resp *knowledge.CreateKnowledgeResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	params := knowledgeService.CreateKnowledgeParams{
		SpaceID:     req.GetSpaceID(),
		Name:        req.GetName(),
		Description: req.GetDescription(),
		IconURI:     req.GetIconURI(),
		FormatType:  req.GetFormatType(),
	}
	knowledgeDO, err := s.DomainSVC.CreateKnowledge(ctx, params, uid)
	if err != nil {
		return nil, err
	}
	return &knowledge.CreateKnowledgeResponse{
		Code: 0,
		Data: knowledgeDo2To(knowledgeDO),
	}, nil
}

func (s *ApplicationService) ListKnowledge(ctx context.Context, req *knowledge.ListKnowledgeRequest) (resp *knowledge.ListKnowledgeResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	knowledgeDOs, err := s.DomainSVC.ListKnowledge(ctx, req.GetSpaceID(), req.GetKeyword())
	if err != nil {
		return nil, err
	}
	return &knowledge.ListKnowledgeResponse{
		Code: 0,
		Data: slices.Transform(knowledgeDOs, knowledgeDo2To),
	}, nil
}

func (s *ApplicationService) GetKnowledge(ctx context.Context, req *knowledge.GetKnowledgeRequest) (resp *knowledge.GetKnowledgeResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, req.GetKnowledgeID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	return &knowledge.GetKnowledgeResponse{
		Code: 0,
		Data: knowledgeDo2To(knowledgeDO),
	}, nil
}

func (s *ApplicationService) UpdateKnowledge(ctx context.Context, req *knowledge.UpdateKnowledgeRequest) (resp *knowledge.UpdateKnowledgeResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	knowledgeDO, err := s.DomainSVC.UpdateKnowledge(ctx, knowledgeService.UpdateKnowledgeParams{
		KnowledgeID: req.GetKnowledgeID(),
		Name:        req.Name,
		Description: req.Description,
		IconURI:     req.IconURI,
		Status:      req.Status,
	}, uid)
	if err != nil {
		return nil, err
	}
	return &knowledge.UpdateKnowledgeResponse{
		Code: 0,
		Data: knowledgeDo2To(knowledgeDO),
	}, nil
}

func (s *ApplicationService) DeleteKnowledge(ctx context.Context, req *knowledge.DeleteKnowledgeRequest) (resp *knowledge.DeleteDocumentResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.DomainSVC.DeleteKnowledge(ctx, req.GetKnowledgeID(), uid); err != nil {
		return nil, err
	}
	return &knowledge.DeleteDocumentResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) CreateDocument(ctx context.Context, req *knowledge.CreateDocumentRequest) (resp *knowledge.CreateDocumentResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	params := knowledgeService.CreateDocumentParams{
		KnowledgeID:   req.GetKnowledgeID(),
		Name:          req.GetName(),
		FileExtension: req.GetFileExtension(),
		SourceType:    req.GetSourceType(),
	}
	if req.Source != nil {
		params.URI = req.GetSource().GetURI()
		params.CustomContent = req.GetSource().GetCustomContent()
	}
	if req.ParsingStrategy != nil {
		params.ParsingStrategy = &entity.ParsingStrategy{
			ParsingType:     req.ParsingStrategy.GetParsingType(),
			ImageExtraction: req.ParsingStrategy.GetImageExtraction(),
			TableExtraction: req.ParsingStrategy.GetTableExtraction(),
			ImageOCR:        req.ParsingStrategy.GetImageOcr(),
		}
	}
	if req.ChunkStrategy != nil {
		params.ChunkStrategy = &entity.ChunkStrategy{
			Separator:         req.ChunkStrategy.GetSeparator(),
			MaxTokens:         req.ChunkStrategy.GetMaxTokens(),
			RemoveExtraSpaces: req.ChunkStrategy.GetRemoveExtraSpaces(),
			RemoveUrlsEmails:  req.ChunkStrategy.GetRemoveUrlsEmails(),
			ChunkType:         req.ChunkStrategy.GetChunkType(),
			CaptionType:       req.ChunkStrategy.GetCaptionType(),
			Overlap:           req.ChunkStrategy.GetOverlap(),
			MaxLevel:          req.ChunkStrategy.GetMaxLevel(),
			SaveTitle:         req.ChunkStrategy.GetSaveTitle(),
		}
	}
	documentDO, err := s.DomainSVC.CreateDocument(ctx, params, uid)
	if err != nil {
		return nil, err
	}
	return &knowledge.CreateDocumentResponse{
		Code: 0,
		Data: documentDo2To(documentDO),
	}, nil
}

func (s *ApplicationService) ListDocument(ctx context.Context, req *knowledge.ListDocumentRequest) (resp *knowledge.ListDocumentResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, req.GetKnowledgeID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	documentDOs, total, err := s.DomainSVC.ListDocument(ctx, req.GetKnowledgeID(), req.GetKeyword(), int(req.GetPage()), int(req.GetSize()))
	if err != nil {
		return nil, err
	}
	return &knowledge.ListDocumentResponse{
		Code: 0,
		Data: &knowledge.DocumentListData{
			Total: total,
			Items: slices.Transform(documentDOs, documentDo2To),
		},
	}, nil
}

func (s *ApplicationService) UpdateDocument(ctx context.Context, req *knowledge.UpdateDocumentRequest) (resp *knowledge.UpdateDocumentResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	documentDO, err := s.DomainSVC.UpdateDocument(ctx, knowledgeService.UpdateDocumentParams{
		DocumentID: req.GetDocumentID(),
		Name:       req.Name,
	}, uid)
	if err != nil {
		return nil, err
	}
	return &knowledge.UpdateDocumentResponse{
		Code: 0,
		Data: documentDo2To(documentDO),
	}, nil
}

func (s *ApplicationService) DeleteDocument(ctx context.Context, req *knowledge.DeleteDocumentRequest) (resp *knowledge.DeleteDocumentResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.DomainSVC.DeleteDocument(ctx, req.GetDocumentID(), uid); err != nil {
		return nil, err
	}
	return &knowledge.DeleteDocumentResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) UploadDocumentFile(ctx context.Context, knowledgeID int64,
	fileName string, r io.Reader, size int64) (resp *knowledge.UploadDocumentFileResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	res, err := s.DomainSVC.UploadDocumentFile(ctx, knowledgeID, uid, fileName, r, size)
	if err != nil {
		return nil, err
	}
	return &knowledge.UploadDocumentFileResponse{
		Code: 0,
		Data: &knowledge.UploadDocumentFileData{
			URI:           res.URI,
			Size:          res.Size,
			FileExtension: res.FileExtension,
		},
	}, nil
}

func (s *ApplicationService) ListSlice(ctx context.Context, req *knowledge.ListSliceRequest) (resp *knowledge.ListSliceResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	documentDO, err := s.DomainSVC.GetDocument(ctx, req.GetDocumentID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, documentDO.SpaceID, uid); err != nil {
		return nil, err
	}
	sliceDOs, total, err := s.DomainSVC.ListSlice(ctx, req.GetDocumentID(), int(req.GetPage()), int(req.GetSize()))
	if err != nil {
		return nil, err
	}
	return &knowledge.ListSliceResponse{
		Code: 0,
		Data: &knowledge.SliceListData{
			Items: slices.Transform(sliceDOs, sliceDo2To),
			Total: total,
		},
	}, nil
}

func (s *ApplicationService) DebugRetrieve(ctx context.Context, req *knowledge.DebugRetrieveRequest) (resp *knowledge.DebugRetrieveResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)

	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, req.GetKnowledgeID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	result, err := s.DomainSVC.DebugRetrieve(ctx, knowledgeService.DebugRetrieveParams{
		KnowledgeID: req.GetKnowledgeID(),
		Query:       req.GetQuery(),
		TopK:        req.GetTopK(),
		Routes:      req.GetRoutes(),
	})
	if err != nil {
		return nil, err
	}

	routes := make(map[string][]*knowledge.DebugRetrieveHit, len(result.Routes))
	for name, hits := range result.Routes {
		routes[name] = slices.Transform(hits, retrieveHitDo2To)
	}
	return &knowledge.DebugRetrieveResponse{
		Code: 0,
		Data: &knowledge.DebugRetrieveData{
			Query:     result.Query,
			TopK:      result.TopK,
			Routes:    routes,
			Fused:     slices.Transform(result.Fused, retrieveHitDo2To),
			TimingsMs: result.TimingsMs,
			Overlap:   result.Overlap,
		},
	}, nil
}

func (s *ApplicationService) Resegment(ctx context.Context, req *knowledge.ResegmentRequest) (resp *knowledge.ResegmentResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)

	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, req.GetKnowledgeID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	params := knowledgeService.ResegmentParams{
		KnowledgeID: req.GetKnowledgeID(),
		DocumentIDs: req.GetDocumentIds(),
	}
	if ps := req.GetParsingStrategy(); ps != nil {
		params.ParsingStrategy = &entity.ParsingStrategy{
			ParsingType:     ps.GetParsingType(),
			ImageExtraction: ps.GetImageExtraction(),
			TableExtraction: ps.GetTableExtraction(),
			ImageOCR:        ps.GetImageOcr(),
		}
	}
	if cs := req.GetChunkStrategy(); cs != nil {
		params.ChunkStrategy = &entity.ChunkStrategy{
			Separator:         cs.GetSeparator(),
			MaxTokens:         cs.GetMaxTokens(),
			RemoveExtraSpaces: cs.GetRemoveExtraSpaces(),
			RemoveUrlsEmails:  cs.GetRemoveUrlsEmails(),
			ChunkType:         cs.GetChunkType(),
			CaptionType:       cs.GetCaptionType(),
			Overlap:           cs.GetOverlap(),
			MaxLevel:          cs.GetMaxLevel(),
			SaveTitle:         cs.GetSaveTitle(),
		}
	}
	ids, err := s.DomainSVC.ResegmentDocuments(ctx, params, uid)
	if err != nil {
		return nil, err
	}
	return &knowledge.ResegmentResponse{
		Code: 0,
		Data: &knowledge.ResegmentData{
			DocumentIds: ids,
		},
	}, nil
}

func (s *ApplicationService) CreateSlice(ctx context.Context, req *knowledge.CreateSliceRequest) (resp *knowledge.CreateSliceResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)

	docDO, err := s.DomainSVC.GetDocument(ctx, req.GetDocumentID())
	if err != nil {
		return nil, err
	}
	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, docDO.KnowledgeID)
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	sliceDO, err := s.DomainSVC.CreateSlice(ctx, knowledgeService.CreateSliceParams{
		DocumentID:  req.GetDocumentID(),
		Content:     req.GetContent(),
		HeadingPath: req.GetHeadingPath(),
		UserID:      uid,
	})
	if err != nil {
		return nil, err
	}
	return &knowledge.CreateSliceResponse{
		Code: 0,
		Data: &knowledge.CreateSliceData{
			Slice: sliceDo2To(sliceDO),
		},
	}, nil
}

func (s *ApplicationService) UpdateSlice(ctx context.Context, req *knowledge.UpdateSliceRequest) (resp *knowledge.UpdateSliceResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	sliceDO, err := s.DomainSVC.GetSlice(ctx, req.GetSliceID())
	if err != nil {
		return nil, err
	}
	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, sliceDO.KnowledgeID)
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	sliceDO, err = s.DomainSVC.UpdateSlice(ctx, knowledgeService.UpdateSliceParams{
		SliceID:     req.GetSliceID(),
		Content:     req.GetContent(),
		HeadingPath: req.GetHeadingPath(),
		UserID:      uid,
	})
	if err != nil {
		return nil, err
	}
	return &knowledge.UpdateSliceResponse{
		Code: 0,
		Data: &knowledge.UpdateSliceData{
			Slice: sliceDo2To(sliceDO),
		},
	}, nil
}

func (s *ApplicationService) DeleteSlice(ctx context.Context, req *knowledge.DeleteSliceRequest) (resp *knowledge.DeleteSliceResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	sliceDO, err := s.DomainSVC.GetSlice(ctx, req.GetSliceID())
	if err != nil {
		return nil, err
	}
	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, sliceDO.KnowledgeID)
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	if err := s.DomainSVC.DeleteSlice(ctx, req.GetSliceID(), uid); err != nil {
		return nil, err
	}
	return &knowledge.DeleteSliceResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) GetDocumentReview(ctx context.Context, req *knowledge.GetDocumentReviewRequest) (resp *knowledge.GetDocumentReviewResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	documentDO, err := s.DomainSVC.GetDocument(ctx, req.GetDocumentID())
	if err != nil {
		return nil, err
	}
	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, documentDO.KnowledgeID)
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	review, err := s.DomainSVC.GetDocumentReview(ctx, req.GetDocumentID())
	if err != nil {
		return nil, err
	}
	items := make([]*knowledge.PreSliceInfo, 0, len(review.Slices))
	for _, e := range review.Slices {
		items = append(items, &knowledge.PreSliceInfo{
			Seq:            e.Seq,
			HeadingPath:    ptr.Of(e.HeadingPath),
			ContextSummary: ptr.Of(e.ContextSummary),
			Content:        e.Content,
		})
	}
	return &knowledge.GetDocumentReviewResponse{
		Code: 0,
		Data: &knowledge.DocumentReviewData{
			DocumentID:    review.DocumentID,
			Status:        int32(review.Status),
			Engine:        ptr.Of(review.Engine),
			MarkdownChars: ptr.Of(int32(review.MarkdownChars)),
			Slices:        items,
		},
	}, nil
}

func (s *ApplicationService) ConfirmDocumentReview(ctx context.Context, req *knowledge.ConfirmDocumentReviewRequest) (resp *knowledge.ConfirmDocumentReviewResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	docDO, err := s.DomainSVC.GetDocument(ctx, req.GetDocumentID())
	if err != nil {
		return nil, err
	}
	knowledgeDO, err := s.DomainSVC.GetKnowledge(ctx, docDO.KnowledgeID)
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, knowledgeDO.SpaceID, uid); err != nil {
		return nil, err
	}
	entries := make([]knowledgeService.PreSliceEntry, 0, len(req.GetSlices()))
	for _, it := range req.GetSlices() {
		if it == nil {
			continue
		}
		entries = append(entries, knowledgeService.PreSliceEntry{
			Seq:            it.GetSeq(),
			HeadingPath:    it.GetHeadingPath(),
			ContextSummary: it.GetContextSummary(),
			Content:        it.GetContent(),
		})
	}
	count, err := s.DomainSVC.ConfirmDocumentReview(ctx, knowledgeService.ConfirmReviewParams{
		DocumentID: req.GetDocumentID(),
		Slices:     entries,
		UserID:     uid,
	})
	if err != nil {
		return nil, err
	}
	return &knowledge.ConfirmDocumentReviewResponse{
		Code: 0,
		Data: &knowledge.ConfirmDocumentReviewData{
			SliceCount: int32(count),
		},
	}, nil
}

func knowledgeDo2To(knowledgeDO *entity.Knowledge) *knowledge.KnowledgeInfo {
	return &knowledge.KnowledgeInfo{
		KnowledgeID: knowledgeDO.ID,
		SpaceID:     knowledgeDO.SpaceID,
		Name:        knowledgeDO.Name,
		Description: knowledgeDO.Description,
		IconURI:     knowledgeDO.IconURI,
		FormatType:  int32(knowledgeDO.FormatType),
		Status:      int32(knowledgeDO.Status),
		CreatedAt:   knowledgeDO.CreatedAt,
		UpdatedAt:   knowledgeDO.UpdatedAt,
	}
}

func documentDo2To(documentDO *entity.Document) *knowledge.DocumentInfo {
	status := documentDO.Status
	if status == entity.DocumentStatusInit || status == entity.DocumentStatusChunking {
		status = entity.DocumentStatusUploading
	}
	return &knowledge.DocumentInfo{
		DocumentID:    documentDO.ID,
		KnowledgeID:   documentDO.KnowledgeID,
		Name:          documentDO.Name,
		FileExtension: documentDO.FileExtension,
		DocumentType:  int32(documentDO.DocumentType),
		URI:           documentDO.URI,
		Size:          documentDO.Size,
		SliceCount:    documentDO.SliceCount,
		CharCount:     documentDO.CharCount,
		SourceType:    int32(documentDO.SourceType),
		Status:        int32(status),
		FailReason:    documentDO.FailReason,
		ParseEngine:   documentDO.ParseEngine,
		CreatedAt:     documentDO.CreatedAt,
		UpdatedAt:     documentDO.UpdatedAt,
	}
}

func sliceDo2To(sliceDO *entity.Slice) *knowledge.SliceInfo {
	return &knowledge.SliceInfo{
		SliceID:     sliceDO.ID,
		DocumentID:  sliceDO.DocumentID,
		KnowledgeID: sliceDO.KnowledgeID,
		Content:     sliceDO.Content,
		HeadingPath: sliceDO.HeadingPath,
		Sequence:    sliceDO.Sequence,
		Status:      int32(sliceDO.Status),
		Hit:         sliceDO.Hit,
		CreatedAt:   sliceDO.CreatedAt,
		UpdatedAt:   sliceDO.UpdatedAt,
	}
}

func retrieveHitDo2To(retrieveHitDO *knowledgeService.RetrieveHit) *knowledge.DebugRetrieveHit {
	preview := retrieveHitDO.ContentPreview
	return &knowledge.DebugRetrieveHit{
		SliceID:        retrieveHitDO.SliceID,
		DocumentID:     retrieveHitDO.DocumentID,
		Score:          float64(retrieveHitDO.Score),
		ContentPreview: &preview,
		Content:        ptr.Of(retrieveHitDO.Content),
	}
}
