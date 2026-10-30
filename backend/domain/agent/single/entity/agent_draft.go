package entity

type BotMode int16

const (
	BotModeSingleAgent BotMode = 0
	BotModeMultiAgent  BotMode = 1
	BotModeChatFlow    BotMode = 2
)

type AgentDraft struct {
	ID              int64
	AgentID         int64
	SpaceID         int64
	CreatorID       int64
	Name            string
	Description     string
	IconURI         string
	ModelInfo       ModelInfo
	Prompt          string
	OnboardingInfo  OnboardingInfo
	Plugin          string
	Knowledge       string
	Workflow        string
	DatabaseConfig  string
	ShortcutCommand string
	BotMode         BotMode

	CreatedAt int64
	UpdatedAt int64
}
