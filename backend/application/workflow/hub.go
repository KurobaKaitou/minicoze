package workflow

import (
	"sync"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
)

type executionHub struct {
	mu     sync.Mutex
	nextID int
	subs   map[int64]map[int]chan executor.ExecutionEvent
}

const eventBuffer = 256

var (
	_ executor.EventSink   = (*executionHub)(nil)
	_ executor.EventSource = (*executionHub)(nil)
)

func newExecutionHub() *executionHub {
	return &executionHub{subs: make(map[int64]map[int]chan executor.ExecutionEvent)}
}

func (e *executionHub) Publish(event executor.ExecutionEvent) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, ch := range e.subs[event.ExecutionID] {
		select {
		case ch <- event:
		default:
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- event:
			default:
			}
		}
	}
}

func (e *executionHub) Subscribe(executionID int64) (<-chan executor.ExecutionEvent, func()) {
	ch := make(chan executor.ExecutionEvent, eventBuffer)

	e.mu.Lock()
	if e.subs[executionID] == nil {
		e.subs[executionID] = make(map[int]chan executor.ExecutionEvent)
	}
	id := e.nextID
	e.nextID++
	e.subs[executionID][id] = ch
	e.mu.Unlock()

	var once sync.Once
	unsubscribe := func() {
		once.Do(func() {
			e.mu.Lock()
			if list, ok := e.subs[executionID]; ok {
				delete(list, id)
				if len(list) == 0 {
					delete(e.subs, executionID)
				}
			}
			e.mu.Unlock()
			close(ch)
		})
	}
	return ch, unsubscribe
}
