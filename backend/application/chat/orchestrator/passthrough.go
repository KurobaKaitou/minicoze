package orchestrator

import "context"

type passthrough struct{}

func NewPassthrough() Orchestrator {
	return &passthrough{}
}

func (p *passthrough) Mode() Mode {
	return ModePassthrough
}

func (p *passthrough) Run(ctx context.Context, req *Request, sink Sink, tracer Tracer) (*Result, error) {
	acc := &accumulate{}
	if _, _, err := streamRound(ctx, req.Model, req.Messages, 0, acc, sink, tracer); err != nil {
		return nil, err
	}
	return acc.result(1, false), nil
}
