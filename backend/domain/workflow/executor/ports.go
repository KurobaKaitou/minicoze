package executor

import (
	"context"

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
	Model model.ToolCallingChatModel
	Name  string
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
