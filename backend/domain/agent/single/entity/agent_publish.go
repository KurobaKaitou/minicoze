package entity

type PublishStatus int16

const (
	OnlineStatus   PublishStatus = 0
	DeletedStatus  PublishStatus = 1
	DisabledStatus PublishStatus = 3
)

type PublishedConnector string

const (
	ConnectorAPI PublishedConnector = "api"
)

type AgentPublish struct {
	ID           int64
	AgentID      int64
	SpaceID      int64
	Version      string
	Connectors []string
	VersionDesc  string
	Status       PublishStatus
	CreatorID    int64
	PublishedAt  int64

	CreatedAt int64
	UpdatedAt int64
}

func (c PublishedConnector) Valid() bool {
	switch c {
	case ConnectorAPI:
		return true
	default:
		return false
	}
}
