package executor

import (
	"context"
	"math"

	"github.com/cloudwego/eino/components/model"
)

type Deps struct {
	ChatModel ChatModelFactory
	Retriever Retriever
	Tools     ToolInvoker
}

type ChatModelFactory interface {
	Build(ctx context.Context, modelID int64, options ModelOptions) (*ChatModel, error)
}

type ChatModel struct {
	Model   model.ToolCallingChatModel
	Name    string
	Pricing Pricing
}

// Pricing 每 token 单价（与 modelmgr/entity.Pricing 同构），
// 成本算式与 domain/conversation/entity.CostMicroUSD 保持一致。
type Pricing struct {
	Input     float64
	Output    float64
	CacheRead float64
}

func (p Pricing) Priced() bool {
	return p.Input > 0 || p.Output > 0 || p.CacheRead > 0
}

// CostMicroUSD 缓存命中的那部分按 CacheRead 计价，其余 input 按 Input 计价。
func (p Pricing) CostMicroUSD(promptTokens, completionTokens, cachedTokens int64) int64 {
	if !p.Priced() {
		return 0
	}
	cached := cachedTokens
	if cached < 0 {
		cached = 0
	}
	if cached > promptTokens {
		cached = promptTokens
	}
	total := float64(promptTokens-cached)*p.Input + float64(cached)*p.CacheRead + float64(completionTokens)*p.Output
	if total <= 0 {
		return 0
	}
	return int64(math.Round(total))
}

type ModelOptions struct {
	Temperature *float64
	TopP        *float64
	MaxTokens   *int64
}

type Retriever interface {
	Retrieve(ctx context.Context, params RetrieveParams) (*RetrieveResult, error)
}

type RetrieveParams struct {
	KnowledgeIDs []int64
	Query        string
	TopK         int32
	MinRerank    *float32
}

type RetrieveResult struct {
	Chunks []RetrievedChunk
}

type RetrievedChunk struct {
	Index        int32
	SliceID      int64
	DocumentID   int64
	KnowledgeID  int64
	DocumentName string
	Score        float32
	Content      string
}

type ToolInvoker interface {
	Invoke(ctx context.Context, pluginID, toolID int64, toolName, argsJSON string) (*ToolResult, error)
}

type ToolResult struct {
	Text   string
	Status int
	CostMS int64
}
