package entity

type Dataset struct {
	ID          int64
	SpaceID     int64
	AgentID     int64
	Name        string
	Description string
	CreatorID   int64
	CreatedAt   int64
	UpdatedAt   int64

	CaseCount int32
}
