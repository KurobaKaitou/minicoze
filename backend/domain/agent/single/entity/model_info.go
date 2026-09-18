package entity

type ModelInfo struct {
	ModelID       string  `json:"model_id"`
	Temperature   float64 `json:"temperature,omitempty"`
	TopP          float64 `json:"top_p,omitempty"`
	MaxTokens     int64   `json:"max_tokens,omitempty"`
	ContextRounds int64   `json:"context_rounds,omitempty"`
}

type OnboardingInfo struct {
	OpeningStatement   string   `json:"opening_statement,omitempty"`
	SuggestedQuestions []string `json:"suggested_questions,omitempty"`
}
