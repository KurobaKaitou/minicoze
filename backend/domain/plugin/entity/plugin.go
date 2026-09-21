package entity

const (
	AuthTypeNone   = "none"
	AuthTypeAPIKey = "api_key"
)

type Plugin struct {
	ID          int64
	SpaceID     int64
	CreatorID   int64
	Name        string
	Description string
	IconURI     string
	Source      string
	BaseURL     string
	Spec        string
	Auth        PluginAuth
	CreatedAt   int64
	UpdatedAt   int64

	Tool []*Tool
}

type Tool struct {
	ID          int64
	PluginID    int64
	Name        string
	Description string
	Method      string
	SubURL      string
	Schema      ToolSchema
	CreatedAt   int64
	UpdatedAt   int64

	Params string
}
type PluginAuth struct {
	Type      string `json:"type"`
	APIKey    string `json:"api_key,omitempty"`
	KeyMasked string `json:"key_masked,omitempty"`
}

type ToolParameter struct {
	Name        string `json:"name"`
	In          string `json:"in"`
	Type        string `json:"type"`
	Description string `json:"description,omitempty"`
	Required    bool   `json:"required"`
}

type ToolSchema struct {
	Parameters      []ToolParameter `json:"parameters,omitempty"`
	RequestBodyType string          `json:"request_body_type,omitempty" `
}
