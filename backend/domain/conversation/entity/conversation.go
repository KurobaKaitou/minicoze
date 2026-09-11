package entity

const ConnectorWeb = 1

type Conversation struct {
	ID          int64
	Name        string
	ConnectorID int64
	AgentID     int64
	ModelID     int64
	SectionID   int64
	CreatorID   int64
	Ext         string
	CreatedAt   int64
	UpdatedAt   int64
}
