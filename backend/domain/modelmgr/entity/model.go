package entity

type ModelType int16

const (
	ModelTypeLLM       ModelType = 0
	ModelTypeEmbedding ModelType = 1
	ModelTypeRerank    ModelType = 2
)

type ModelSource int16

const (
	ModelSourceSynced ModelSource = 1 // sync fetch
	ModelSourceManual ModelSource = 2 // manual add
)

type ModelStatus int32

const (
	ModelStatusEnabled  ModelStatus = 1
	ModelStatusDisabled ModelStatus = 2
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
	Pricing         Pricing
	Source          ModelSource
	Status          ModelStatus

	CreatedAt int64 // creation time
	UpdatedAt int64 // update time
}

type Capability struct {
	FunctionCall       bool `json:"function_call,omitempty"`
	JSONOutput         bool `json:"json_output,omitempty"`
	MultiModal         bool `json:"multi_modal,omitempty"`
	ImageUnderstanding bool `json:"image_understanding,omitempty"`
}

type Parameter struct {
	Name    string   `json:"name"`
	Label   string   `json:"label,omitempty"`
	Type    string   `json:"type"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Default *float64 `json:"default,omitempty"`
}

type ModelWithProvider struct {
	Model        Model
	ProviderName string
}

func ModelStatusFromEnabled(enabled bool) ModelStatus {
	if enabled {
		return ModelStatusEnabled
	}
	return ModelStatusDisabled
}
