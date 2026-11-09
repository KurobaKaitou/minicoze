package entity

type DatasetMode int16

const (
	DatasetModeChat      DatasetMode = 1
	DatasetModeRetrieval DatasetMode = 2
)

type Dataset struct {
	ID           int64
	SpaceID      int64
	AgentID      int64
	Name         string
	Description  string
	Mode         DatasetMode
	KnowledgeIDs []int64
	Retrieval    *RetrievalConfig
	CreatorID    int64
	CreatedAt    int64
	UpdatedAt    int64

	CaseCount int32
}
