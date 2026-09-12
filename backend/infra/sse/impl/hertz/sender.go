package hertz

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/infra/sse"
	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/common/json"
	hertzsse "github.com/hertz-contrib/sse"
)

type sender struct {
	stream *hertzsse.Stream
}

func NewSender(ctx context.Context, c *app.RequestContext) sse.Sender {
	return &sender{
		stream: hertzsse.NewStream(c),
	}
}

func (s sender) Send(ctx context.Context, event string, data any) error {
	eventData, err := json.Marshal(data)
	if err != nil {
		return fmt.Errorf("sse: marshal event %q: %w", event, err)
	}
	return s.stream.Publish(&hertzsse.Event{
		Event: event,
		Data:  eventData,
	})
}
