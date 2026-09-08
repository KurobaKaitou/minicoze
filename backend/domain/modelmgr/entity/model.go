package entity

type ModelType int16

const (
	ModelTypeLLM       ModelType = 0
	ModelTypeEmbedding ModelType = 1
	ModelTypeRerank    ModelType = 2
)

type ModelSource int16

const (
	SourceSynced ModelSource = 1 // sync fetch
	SourceManual ModelSource = 2 // manual add
)

type ModelStatus int32

const (
	ModelStatusDisabled ModelStatus = 0
	ModelStatusEnabled  ModelStatus = 1
)

type Model struct {
	ID              int64
	ProviderID      int64
	Name            string
	DisplayName     string
	Type            ModelType
	ContextWindow   int64
	MaxOutputTokens int64
	Capability      Capability
	Parameters      []Parameter
	Source          ModelSource
	Status          ModelStatus

	CreatedAt int64 // creation time
	UpdatedAt int64 // update time
}

type Capability struct {
	FunctionCall       bool `json:"function_call,omitempty"`
	JSONOutput         bool `json:"json_output,omitempty"`
	MultiModel         bool `json:"multi_model,omitempty"`
	ImageUnderstanding bool `json:"image_understanding,omitempty"`
}

type Parameter struct {
	Name    string   `json:"name"`
	Label   string   `json:"label,omitempty"`
	Type    string   `json:"type"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Default string   `json:"default,omitempty"`
}
