package nsq

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/infra/eventbus"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/nsqio/go-nsq"
)

const (
	defaultMaxInFlight = 4

	defaultRequeueDelay = 30 * time.Second
	defaultMaxRequeue   = 5 * time.Minute
	defaultMaxAttempts  = 5

	handleTimeout = 10 * time.Minute
)

func mqAddr() (string, error) {
	addr := os.Getenv("MINICOZE_MQ_SERVER")
	if addr == "" {
		return "", fmt.Errorf("MINICOZE_MQ_SERVER environment variable not set")
	}
	return addr, nil
}

func NewProducer() (eventbus.Producer, error) {
	addr, err := mqAddr()
	if err != nil {
		return nil, err
	}
	producer, err := nsq.NewProducer(addr, nsq.NewConfig())
	if err != nil {
		return nil, fmt.Errorf("create nsq producer failed,err=%w", err)
	}
	if err := producer.Ping(); err != nil {
		return nil, fmt.Errorf("ping nsqd(%s) failed,err=%w", addr, err)
	}
	return &producerImpl{producer: producer}, nil
}

type producerImpl struct {
	producer *nsq.Producer
}

func (p *producerImpl) Send(ctx context.Context, topic string, body []byte) error {
	if err := p.producer.Publish(topic, body); err != nil {
		return fmt.Errorf("publish to %s failed,err=%w", topic, err)
	}
	return nil
}

func NewConsumer() eventbus.Consumer {
	return &consumerImpl{}
}

type consumerImpl struct{}

func (c consumerImpl) Consume(ctx context.Context, topic, channel string, handler eventbus.Handler, opts ...eventbus.ConsumeOpt) error {
	addr, err := mqAddr()
	if err != nil {
		return err
	}
	options := eventbus.ConsumeOptions{MaxInFlight: defaultMaxInFlight}
	for _, opt := range opts {
		opt(&options)
	}
	config := nsq.NewConfig()
	config.MaxInFlight = options.MaxInFlight
	config.DefaultRequeueDelay = defaultRequeueDelay
	config.MaxRequeueDelay = defaultMaxRequeue
	config.MaxAttempts = defaultMaxAttempts

	consumer, err := nsq.NewConsumer(topic, channel, config)
	if err != nil {
		return fmt.Errorf("create nsq consumer failed,err=%w", err)
	}

	consumer.AddHandler(nsq.HandlerFunc(func(message *nsq.Message) error {
		msgCtx, cancel := context.WithTimeout(ctx, handleTimeout)
		defer cancel()
		if err := handler(msgCtx, message.Body); err != nil {
			logs.CtxWarnf(msgCtx, "[eventbus] handle %s failed (attempt %d): %v", topic, message.Attempts, err)
			return err
		}
		return nil
	}))

	if err := consumer.ConnectToNSQD(addr); err != nil {
		return fmt.Errorf("connect to nsqd(%s) failed,err=%w", addr, err)
	}
	logs.CtxInfof(ctx, "[eventbus] consuming topic=%s channel=%s nsqd=%s", topic, channel, addr)
	select {
	case <-ctx.Done():
		consumer.Stop()
		return nil
	case <-consumer.StopChan:
		return nil
	}
}
