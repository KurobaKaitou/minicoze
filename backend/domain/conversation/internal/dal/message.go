package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

func NewMessageDAO(db *gorm.DB) *MessageDAO {
	return &MessageDAO{
		query: query.Use(db),
	}
}

type MessageDAO struct {
	query *query.Query
}

func (m *MessageDAO) GetByID(ctx context.Context, messageID int64) (*entity.Message, error) {
	messagePO, err := m.query.Message.WithContext(ctx).Where(m.query.Message.ID.Eq(messageID)).First()
	if err != nil {
		return nil, err
	}
	return messagePo2Do(messagePO), nil
}
func (m *MessageDAO) Create(ctx context.Context, messageDO *entity.Message) error {
	messagePO := messageDo2Po(messageDO)
	err := m.query.Message.WithContext(ctx).Create(messagePO)
	if err != nil {
		return fmt.Errorf("create message: %w", err)
	}
	messageDO.ID = messagePO.ID
	return nil
}

func (m *MessageDAO) BatchCreate(ctx context.Context, messageDOList []*entity.Message) error {
	messagePOList := slices.Transform(messageDOList, messageDo2Po)
	err := m.query.Message.WithContext(ctx).Create(messagePOList...)
	if err != nil {
		return fmt.Errorf("create message: %w", err)
	}
	return nil
}

func (m *MessageDAO) ListByRunIDs(ctx context.Context, conversationID int64, runIDs []int64) ([]*entity.Message, error) {
	messagePOs, err := m.query.Message.WithContext(ctx).
		Where(m.query.Message.ConversationID.Eq(conversationID), m.query.Message.RunID.In(runIDs...)).
		Order(m.query.Message.CreatedAt.Asc(), m.query.Message.ID.Asc()).
		Find()
	if err != nil {
		return nil, fmt.Errorf("find message: %w", err)
	}
	return slices.Transform(messagePOs, messagePo2Do), nil
}

func (m *MessageDAO) ListByConversation(ctx context.Context, conversationID, sectionID int64, limit int) ([]*entity.Message, error) {
	if limit <= 0 {
		limit = 100
	}
	messagePOs, err := m.query.Message.WithContext(ctx).
		Where(
			m.query.Message.ConversationID.Eq(conversationID),
			m.query.Message.SectionID.Eq(sectionID),
		).Order(m.query.Message.CreatedAt.Desc(), m.query.Message.ID.Desc()).Limit(limit).
		Find()
	if err != nil {
		return nil, fmt.Errorf("find message: %w", err)
	}
	slices.Reverse(messagePOs)
	return slices.Transform(messagePOs, messagePo2Do), nil
}

func messageDo2Po(messageDO *entity.Message) *model.Message {
	return &model.Message{
		ID:               messageDO.ID,
		RunID:            messageDO.RunID,
		ConversationID:   messageDO.ConversationID,
		UserID:           messageDO.UserID,
		AgentID:          messageDO.AgentID,
		Role:             string(messageDO.Role),
		ContentType:      messageDO.ContentType,
		Content:          messageDO.Content,
		MessageType:      string(messageDO.MessageType),
		DisplayContent:   messageDO.DisplayContent,
		Ext:              messageDO.Ext,
		SectionID:        messageDO.SectionID,
		BrokenPosition:   messageDO.BrokenPosition,
		Status:           int16(messageDO.Status),
		ModelContent:     messageDO.ModelContent,
		MetaInfo:         messageDO.MetaInfo,
		ReasoningContent: messageDO.ReasoningContent,
	}
}

func messagePo2Do(messagePO *model.Message) *entity.Message {
	return &entity.Message{
		ID:               messagePO.ID,
		RunID:            messagePO.RunID,
		ConversationID:   messagePO.ConversationID,
		UserID:           messagePO.UserID,
		AgentID:          messagePO.AgentID,
		Role:             entity.MessageRole(messagePO.Role),
		ContentType:      messagePO.ContentType,
		Content:          messagePO.Content,
		MessageType:      entity.MessageType(messagePO.MessageType),
		DisplayContent:   messagePO.DisplayContent,
		Ext:              messagePO.Ext,
		SectionID:        messagePO.SectionID,
		BrokenPosition:   messagePO.BrokenPosition,
		Status:           entity.MessageStatus(messagePO.Status),
		ModelContent:     messagePO.ModelContent,
		MetaInfo:         messagePO.MetaInfo,
		ReasoningContent: messagePO.ReasoningContent,
		CreatedAt:        messagePO.CreatedAt,
		UpdatedAt:        messagePO.UpdatedAt,
	}
}
