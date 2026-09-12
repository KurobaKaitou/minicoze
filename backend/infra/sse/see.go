package sse

import "context"

type Sender interface {
	Send(ctx context.Context, event string, data any) error
}
