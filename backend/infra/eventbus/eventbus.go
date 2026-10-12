package eventbus

import "context"

// Producer 事件生产者。Send 是同步的：投递失败返回 error。
type Producer interface {
	Send(ctx context.Context, topic string, body []byte) error
}

// Handler 单条消息的处理函数。
//
// 返回 nil  → ACK（消息完成，从队列移除）
// 返回 err  → REQueue（go-nsq 按退避策略重投；超过 MaxAttempts 后**静默丢弃**，由补偿扫描兜底）
type Handler func(ctx context.Context, body []byte) error

// Consumer 事件消费者
type Consumer interface {
	// Consume 订阅 topic 的 channel 并阻塞消费，直到 ctx 取消。
	//
	// NSQ 语义：一个 topic 下每个 channel 拿到全量消息副本；
	// 同一 channel 内的消息由多个消费者实例**竞争**消费（我们的单实例就是并发消费）。
	Consume(ctx context.Context, topic, channel string, handler Handler, opts ...ConsumeOpt) error
}

type ConsumeOpt func(*ConsumeOptions)

type ConsumeOptions struct {
	// MaxInFlight 并发处理上限，默认 4。
	// 调大它意味着同一文档的多条事件可能并发处理 —— 并发安全由 PG 状态机 CAS 保证（PLAN.md 不变量 I1）。
	MaxInFlight int
}

func WithMaxInFlight(n int) ConsumeOpt {
	return func(o *ConsumeOptions) { o.MaxInFlight = n }
}
