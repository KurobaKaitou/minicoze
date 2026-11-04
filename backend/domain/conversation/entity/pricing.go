package entity

import (
	"math"
)

type ModelPricing struct {
	Input     float64 `json:"input"`
	Output    float64 `json:"output"`
	CacheRead float64 `json:"cache_read"`
}

func (p ModelPricing) Priced() bool {
	return p.Input > 0 || p.Output > 0 || p.CacheRead > 0
}

func CostMicroUSD(u *Usage, p ModelPricing) int64 {
	if u == nil || !p.Priced() {
		return 0
	}
	cached := u.CacheReadTokens
	if cached < 0 {
		cached = 0
	}
	if cached > u.InputTokens {
		cached = u.InputTokens
	}
	total := float64(u.InputTokens-cached)*p.Input + float64(cached)*p.CacheRead + float64(u.OutputTokens)*p.Output
	if total <= 0 {
		return 0
	}
	return int64(math.Round(total))
}
