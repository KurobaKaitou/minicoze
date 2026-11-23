package executor

import "context"

type DeltaEmitter func(delta string)

type deltaEmitterKey struct {
}

func WithDeltaEmitter(ctx context.Context, emit DeltaEmitter) context.Context {
	if emit == nil {
		return ctx
	}
	return context.WithValue(ctx, deltaEmitterKey{}, emit)
}

func DeltaEmitterFrom(ctx context.Context) DeltaEmitter {
	if ctx == nil {
		return nil
	}
	emitter, _ := ctx.Value(deltaEmitterKey{}).(DeltaEmitter)
	return emitter
}
