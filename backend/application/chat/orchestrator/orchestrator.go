package orchestrator

import (
	"context"
	"fmt"

	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/infra/toolcall"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
)

const (
	DefaultMaxRounds = 6
	DefaultLimitTip  = "\n\n(已达到工具调用轮次上限,先给你目前结果)"
)

type Mode string

const (
	ModeReAct       Mode = "react"        // LLM ↔ 工具循环（默认）
	ModePassthrough Mode = "passthrough"  // 无工具快路径：单轮流式
	ModePlanExecute Mode = "plan_execute" // 先规划后执行（M0 只有骨架）
)

type Request struct {
	RunID    int64
	Model    model.ToolCallingChatModel
	Messages []*schema.Message
	Bindings []*toolcall.Binding

	MaxRounds int
	LimitTip  string
}

type Result struct {
	Content      string
	Reasoning    string
	Usage        *conversationEntity.Usage
	FirstTokenAt int64

	ToolMessages []*conversationEntity.Message // function_call / tool_response，按时间顺序

	Rounds        int
	HitRoundLimit bool
}

type ToolCallEvent struct {
	CallID     string
	CallName   string
	Arguments  string
	ToolName   string
	PluginName string
	Known      bool
}

type ToolResultEvent struct {
	CallID     string
	CallName   string
	Result     string
	ErrMsg     string
	ToolName   string
	PluginName string
	Status     int
	CostMS     int64
	Known      bool
	RefID      string
}

type Sink interface {
	ReasoningDelta(delta string) error
	ContentDelta(content string) error
	ToolCall(event ToolCallEvent) error
	ToolResult(event ToolResultEvent) error
}

type Tracer interface {
	AddLLMSpan(start, end int64, usage *conversationEntity.Usage, status conversationEntity.SpanStatus, meta map[string]any)
	AddToolSpan(start, end int64, name string, status conversationEntity.SpanStatus, meta map[string]any)
}

type Orchestrator interface {
	Mode() Mode
	Run(ctx context.Context, req *Request, sink Sink, tracer Tracer) (*Result, error)
}

type Registry struct {
	impls map[Mode]Orchestrator
}

func NewRegistry(impls ...Orchestrator) *Registry {
	r := &Registry{impls: make(map[Mode]Orchestrator, len(impls))}
	for _, impl := range impls {
		if impl == nil {
			continue
		}
		if _, dup := r.impls[impl.Mode()]; dup {
			panic(fmt.Sprintf("orchestrator: duplicate mode %q", impl.Mode()))
		}
		r.impls[impl.Mode()] = impl
	}
	return r
}

func NewDefaultRegistry() *Registry {
	return NewRegistry(NewReAct(), NewPassthrough(), NewPlanExecute())
}

func (r *Registry) Get(mode Mode) (Orchestrator, error) {
	if r == nil || len(r.impls) == 0 {
		return nil, errorx.New(errno.ErrOrchestratorRegistryEmpty)
	}
	if mode == "" {
		mode = ModeReAct
	}
	if impl, ok := r.impls[mode]; ok {
		return impl, nil
	}
	return nil, errorx.New(errno.ErrOrchestratorModeNotImplemented, errorx.KV("mode", string(mode)))
}
