package entity

type PromptStatus int16

const (
	PromptStatusEnabled  PromptStatus = 1 // 有效
	PromptStatusDisabled PromptStatus = 2 // 停用
)

type Prompt struct {
	ID          int64
	SpaceID     int64
	Name        string
	Description string
	PromptText  string
	Status      PromptStatus
	CreatorID   int64
	CreatedAt   int64
	UpdatedAt   int64
}
