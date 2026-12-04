package orchestrator

import "context"

type reAct struct {
}

func NewReAct() Orchestrator {
	return &reAct{}
}

func (r *reAct) Mode() Mode {
	return ModeReAct
}

func (r *reAct) Run(ctx context.Context, req *Request, sink Sink, tracer Tracer) (*Result, error) {
	acc := &accumulate{}
	rounds := req.MaxRounds
	if rounds <= 0 {
		rounds = DefaultMaxRounds
	}
	messages := req.Messages
	runner := newToolRunner(req.Bindings, req.RunID, sink, tracer)

	for round := 0; round < rounds; round++ {
		full, _, err := streamRound(ctx, req.Model, messages, round, acc, sink, tracer)
		if err != nil {
			return nil, err
		}

		if len(full.ToolCalls) == 0 || len(req.Bindings) == 0 {
			return acc.result(round+1, false), nil
		}

		messages = append(messages, full)

		nextMessages, toolMessages, runErr := runner.run(ctx, full, round)
		if runErr != nil {
			return nil, runErr
		}
		messages = append(messages, nextMessages...)
		acc.toolMessages = append(acc.toolMessages, toolMessages...)
	}

	tip := req.LimitTip
	if tip == "" {
		tip = DefaultLimitTip
	}
	acc.content.WriteString(tip)
	_ = sink.ContentDelta(tip)

	return acc.result(rounds, true), nil
}
