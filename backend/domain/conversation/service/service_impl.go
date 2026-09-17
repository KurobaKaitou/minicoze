package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

type Components struct {
	ConversationRepo repository.ConversationRepository
	MessageRepo      repository.MessageRepository
	RunRepo          repository.RunRepository
	IDGen            idgen.IDGenerator
}

const (
	defaultTrajectoryRunLimit = 50
)

func NewConversationDomain(ctx context.Context, c *Components) ConversationService {
	return &serviceImpl{
		Components: c,
	}
}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) GetConversationByAgent(ctx context.Context, agentID int64, userID int64) (*entity.Conversation, bool, error) {
	if agentID <= 0 || userID <= 0 {
		return nil, false, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "invalid agent or user id"))
	}
	return s.ConversationRepo.GetByAgentAndCreator(ctx, agentID, userID)
}

func (s *serviceImpl) ListMessagesByRunIDs(ctx context.Context, conversationID int64, userID int64, runIDs []int64) ([]*entity.Message, error) {
	if conversationID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversation id is required"))
	}
	if len(runIDs) == 0 {
		return nil, nil
	}
	conversationDO, err := s.getOwnedConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	return s.MessageRepo.ListByRunIDs(ctx, conversationDO.ID, runIDs)
}

func (s *serviceImpl) ListRuns(ctx context.Context, conversationID int64, userID int64, sectionOnly bool, limit int) ([]*entity.Run, error) {
	if conversationID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversation id is required"))
	}
	conversationDO, err := s.getOwnedConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	if limit <= 0 {
		limit = defaultTrajectoryRunLimit
	}
	var sectionID int64
	if sectionOnly {
		sectionID = conversationDO.SectionID
	}
	return s.RunRepo.ListByConversation(ctx, conversationDO.ID, sectionID, limit)
}

func (s *serviceImpl) UpdateConversationModel(ctx context.Context, conversationID int64, newModelID int64, userID int64) (*entity.Conversation, error) {
	if conversationID <= 0 || newModelID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "either conversation id or new model id is required"))
	}
	conversationDO, err := s.getOwnedConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	conversationDO, err = s.ConversationRepo.UpdateModel(ctx, conversationDO.ID, newModelID)
	if err != nil {
		return nil, err
	}
	return conversationDO, nil
}

func (s *serviceImpl) getOwnedConversation(ctx context.Context, conversationID, userID int64) (*entity.Conversation, error) {
	conversationDO, err := s.ConversationRepo.GetByID(ctx, conversationID)
	if err != nil {
		return nil, err
	}
	if conversationDO.CreatorID != userID {
		return nil, errorx.New(errno.ErrConversationNotFoundCode)
	}
	return conversationDO, nil
}

func (s *serviceImpl) ListConversations(ctx context.Context, modelID, creatorID int64) ([]*entity.Conversation, error) {
	if creatorID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "creator id is required"))
	}
	// modelID <= 0 表示不过滤:会话列表需要跨模型展示全部会话
	conversations, err := s.ConversationRepo.ListByCreator(ctx, modelID, creatorID)
	if err != nil {
		return nil, err
	}
	return conversations, nil
}

func (s *serviceImpl) CreateConversation(ctx context.Context, p CreateConversationParams) (*entity.Conversation, error) {
	if p.ModelID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "model id is required"))
	}
	sectionID, err := s.IDGen.GenID(ctx)
	if err != nil {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "generate id failed"))
	}
	name := p.Name
	if p.Name == "" {
		name = "新对话"
	}
	conversationDO := &entity.Conversation{
		Name:        name,
		ConnectorID: entity.ConnectorWeb,
		ModelID:     p.ModelID,
		AgentID:     p.AgentID,
		SectionID:   sectionID,
		CreatorID:   p.CreatorID,
	}
	err = s.ConversationRepo.Create(ctx, conversationDO)
	if err != nil {
		return nil, err
	}
	conversationDO, err = s.ConversationRepo.GetByID(ctx, conversationDO.ID)
	if err != nil {
		return nil, err
	}
	return conversationDO, nil
}

func (s *serviceImpl) GetConversation(ctx context.Context, conversationID, userID int64) (*entity.Conversation, error) {
	if conversationID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversationID id is required"))
	}
	return s.getOwnedConversation(ctx, conversationID, userID)
}

func (s *serviceImpl) DeleteConversation(ctx context.Context, conversationID, userID int64) error {
	if conversationID <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversationID id is required"))
	}
	_, err := s.getOwnedConversation(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	return s.ConversationRepo.Delete(ctx, conversationID)
}

func (s *serviceImpl) ClearHistory(ctx context.Context, conversationID, userID int64) error {
	if conversationID <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversationID id is required"))
	}
	_, err := s.getOwnedConversation(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	sectionID, err := s.IDGen.GenID(ctx)
	if err != nil {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "generate id failed"))
	}
	return s.ConversationRepo.UpdateSection(ctx, conversationID, sectionID)
}

func (s *serviceImpl) CreateMessage(ctx context.Context, params CreateMessageParams) (*entity.Message, error) {
	if params.Content == "" {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "content is required"))
	}
	switch params.Role {
	case entity.MessageRoleUser, entity.MessageRoleAssistant:
	default:
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "message role is incorrect"))
	}
	conversation, err := s.getOwnedConversation(ctx, params.ConversationID, params.UserID)
	if err != nil {
		return nil, err
	}
	messageDO := &entity.Message{
		ConversationID:   conversation.ID,
		AgentID:          params.AgentID,
		Content:          params.Content,
		Role:             params.Role,
		UserID:           params.UserID,
		RunID:            params.RunID,
		ReasoningContent: params.Reasoning,
	}
	messageDO.SectionID = conversation.SectionID
	if messageDO.Status == 0 {
		messageDO.Status = entity.MessageStatusAvailable
	}
	if messageDO.ContentType == "" {
		messageDO.ContentType = "text"
	}
	if messageDO.MessageType == "" {
		messageDO.MessageType = "answer"
	}
	err = s.MessageRepo.Create(ctx, messageDO)
	if err != nil {
		return nil, err
	}
	messageDO, err = s.MessageRepo.GetByID(ctx, messageDO.ID)
	if err != nil {
		return nil, err
	}
	return messageDO, nil
}

func (s *serviceImpl) ListMessages(ctx context.Context, conversationID, userID int64, limit int) ([]*entity.Message, error) {
	if conversationID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversationID id is required"))
	}
	conversationDO, err := s.getOwnedConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	return s.MessageRepo.ListByConversation(ctx, conversationDO.ID, conversationDO.SectionID, limit)
}

func (s *serviceImpl) CreateRunRecord(ctx context.Context, runDO *entity.Run) (*entity.Run, error) {
	conversationDO, err := s.getOwnedConversation(ctx, runDO.ConversationID, runDO.UserID)
	if err != nil {
		return nil, err
	}
	runDO.SectionID = conversationDO.SectionID
	if runDO.Source == 0 {
		runDO.Source = entity.RunSourceWeb
	}
	runDO.Status = entity.RunStatusCreated
	err = s.RunRepo.Create(ctx, runDO)
	if err != nil {
		return nil, err
	}
	runDO, err = s.RunRepo.GetByID(ctx, runDO.ID)
	if err != nil {
		return nil, err
	}
	return runDO, nil
}

func (s *serviceImpl) StepRunRecordInProgress(ctx context.Context, runID int64) error {
	if runID <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "runID id is required"))
	}
	return s.RunRepo.StepToInProgress(ctx, runID)
}

func (s *serviceImpl) StepRunRecordCompleted(ctx context.Context, runID, firstTokenAt int64, usage *entity.Usage) error {
	if runID <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "runID id is required"))
	}
	return s.RunRepo.StepToCompleted(ctx, runID, firstTokenAt, usage)
}

func (s *serviceImpl) StepRunRecordFailed(ctx context.Context, runID int64, lastErr string) error {
	if runID <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "runID id is required"))
	}
	return s.RunRepo.StepToFailed(ctx, runID, lastErr)
}

// AssembleHistory 当前 section 的最近 rounds 个 run → run_ids → 消息 → 时间正序
func (s *serviceImpl) AssembleHistory(ctx context.Context, conversationDO *entity.Conversation, rounds int) ([]*entity.Message, error) {
	runs, err := s.RunRepo.ListBySection(ctx, conversationDO.ID, conversationDO.SectionID, rounds)
	if err != nil {
		return nil, err
	}
	if len(runs) == 0 {
		return nil, nil
	}
	runIDs := slices.Transform(runs, func(runDO *entity.Run) int64 {
		return runDO.ID
	})
	messageDOs, err := s.MessageRepo.ListByRunIDs(ctx, conversationDO.ID, runIDs)
	if err != nil {
		return nil, err
	}
	return messageDOs, nil
}
