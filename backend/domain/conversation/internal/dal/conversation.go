package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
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

func (c *ConversationDAO) Create(ctx context.Context, conversationDO *entity.Conversation) error {
	conversationPO := conversationDo2Po(conversationDO)
	err := c.query.Conversation.WithContext(ctx).Create(conversationPO)
	if err != nil {
		return fmt.Errorf("create conversation: %w", err)
	}
	conversationDO.ID = conversationPO.ID
	return nil
}

func (c *ConversationDAO) GetByID(ctx context.Context, conversationID int64) (*entity.Conversation, error) {
	conversationPO, err := c.query.Conversation.WithContext(ctx).Where(c.query.Conversation.ID.Eq(conversationID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, fmt.Errorf("conversation not found: %w", err)
	}
	if err != nil {
		return nil, fmt.Errorf("get conversation: %w", err)
	}
	return conversationPo2Do(conversationPO), nil
}

func (c *ConversationDAO) ListByCreator(ctx context.Context, modelID, creatorID int64) ([]*entity.Conversation, error) {
	conversationPOs, err := c.query.Conversation.WithContext(ctx).Where(c.query.Conversation.CreatorID.Eq(creatorID), c.query.Conversation.ModelID.Eq(modelID)).Find()
	if err != nil {
		return nil, fmt.Errorf("get conversations: %w", err)
	}
	return slices.Transform(conversationPOs, conversationPo2Do), nil
}

func (c *ConversationDAO) Delete(ctx context.Context, conversationID int64) error {
	_, err := c.query.Conversation.WithContext(ctx).Where(c.query.Conversation.ID.Eq(conversationID)).
		Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		})
	if err != nil {
		return fmt.Errorf("delete conversation: %w", err)
	}
	return nil
}

func (c *ConversationDAO) UpdateSection(ctx context.Context, conversationID, newSectionID int64) error {
	_, err := c.query.Conversation.WithContext(ctx).Where(c.query.Conversation.ID.Eq(conversationID)).
		Updates(c.query.Conversation.SectionID.Value(newSectionID))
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
