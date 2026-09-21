package dal

import (
	"context"
	"errors"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/query"
	"gorm.io/gorm"
)

func NewConversationDAO(db *gorm.DB) *ConversationDAO {
	return &ConversationDAO{
		query: query.Use(db),
	}
}

type ConversationDAO struct {
	query *query.Query
}

func (dao *ConversationDAO) GetByAgentAndCreator(ctx context.Context, agentID, creatorID int64) (*entity.Conversation, bool, error) {
	conversationPO, err := dao.query.Conversation.WithContext(ctx).Where(dao.query.Conversation.AgentID.Eq(agentID), dao.query.Conversation.CreatorID.Eq(creatorID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	return conversationPo2Do(conversationPO), true, nil
}

func (dao *ConversationDAO) Create(ctx context.Context, conversationDO *entity.Conversation) error {
	conversationPO := conversationDo2Po(conversationDO)
	err := dao.query.Conversation.WithContext(ctx).Create(conversationPO)
	if err != nil {
		return fmt.Errorf("create conversation: %w", err)
	}
	conversationDO.ID = conversationPO.ID
	return nil
}

func (dao *ConversationDAO) GetByID(ctx context.Context, conversationID int64) (*entity.Conversation, error) {
	conversationPO, err := dao.query.Conversation.WithContext(ctx).Where(dao.query.Conversation.ID.Eq(conversationID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, fmt.Errorf("conversation not found: %w", err)
	}
	if err != nil {
		return nil, fmt.Errorf("get conversation: %w", err)
	}
	return conversationPo2Do(conversationPO), nil
}

func (dao *ConversationDAO) UpdateSection(ctx context.Context, conversationID, newSectionID int64) error {
	_, err := dao.query.Conversation.WithContext(ctx).Where(dao.query.Conversation.ID.Eq(conversationID)).
		UpdateSimple(dao.query.Conversation.SectionID.Value(newSectionID))
	if err != nil {
		return fmt.Errorf("update conversation: %w", err)
	}
	return nil
}

func conversationDo2Po(conversationDO *entity.Conversation) *model.Conversation {
	return &model.Conversation{
		ID:          conversationDO.ID,
		Name:        conversationDO.Name,
		ConnectorID: conversationDO.ConnectorID,
		AgentID:     conversationDO.AgentID,
		ModelID:     conversationDO.ModelID,
		SectionID:   conversationDO.SectionID,
		CreatorID:   conversationDO.CreatorID,
		Ext:         conversationDO.Ext,
	}
}

func conversationPo2Do(conversation *model.Conversation) *entity.Conversation {
	return &entity.Conversation{
		ID:          conversation.ID,
		Name:        conversation.Name,
		ConnectorID: conversation.ConnectorID,
		AgentID:     conversation.AgentID,
		ModelID:     conversation.ModelID,
		SectionID:   conversation.SectionID,
		CreatorID:   conversation.CreatorID,
		Ext:         conversation.Ext,
		CreatedAt:   conversation.CreatedAt,
		UpdatedAt:   conversation.UpdatedAt,
	}
}
