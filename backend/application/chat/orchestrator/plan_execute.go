package orchestrator

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

type planExecute struct{}

func NewPlanExecute() Orchestrator {
	return &planExecute{}
}

func (p *planExecute) Mode() Mode {
	return ModePlanExecute
}

func (p *planExecute) Run(ctx context.Context, req *Request, sink Sink, tracer Tracer) (*Result, error) {
	return nil, errorx.New(errno.ErrOrchestratorModeNotImplemented, errorx.KV("mode", string(ModePlanExecute)))
}
