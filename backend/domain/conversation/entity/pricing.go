package entity

import (
	"encoding/json"
	"math"
	"strings"
)

type ModelPricing struct {
	Currency    string  `json:"currency"`
	InputPer1M  float64 `json:"input_per_1m"`
	OutputPer1M float64 `json:"output_per_1m"`
}

func ParsePricing(raw string) ModelPricing {
	if strings.TrimSpace(raw) == "" {
		return ModelPricing{}
	}
	var p ModelPricing
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		return ModelPricing{}
	}
	return p
}

func (p ModelPricing) Priced() bool {
	return p.InputPer1M > 0 || p.OutputPer1M > 0
}

func CostMicroUSD(u *Usage, p ModelPricing) int64 {
	if u == nil || !p.Priced() {
		return 0
	}
	totalPrice := float64(u.InputTokens)*p.InputPer1M + float64(u.OutputTokens)*p.OutputPer1M
	if totalPrice <= 0 {
		return 0
	}
	return int64(math.Round(totalPrice))
}
