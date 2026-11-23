package executor

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/dop251/goja"
)

const (
	defaultCodeTimeoutMS = 5000
	maxCodeTimeoutMS     = 30000
)

type codeConfig struct {
	Language  string
	TimeoutMS int
	Program   *goja.Program
}

// parseCodeConfig 编译期就把语法错误挡掉（与 llm 的模板校验同一位置）。
// 语言只有 javascript：纯 Go 解释器（goja）默认不暴露 require / fetch / process，
// 节点只能做纯计算，这是它比"起个沙箱进程"更小的攻击面；python 需要外部 code runner，未做。
func parseCodeConfig(node *Node) (*codeConfig, error) {
	config := configMap(node.Config)
	language := strings.ToLower(configString(config, "language"))
	if language == "" {
		language = "javascript"
	}
	if language != "javascript" && language != "js" {
		return nil, configError(node.ID, "code node only supports javascript, got %s", language)
	}
	source := configString(config, "code")
	if source == "" {
		return nil, configError(node.ID, "code node code is empty")
	}
	program, err := goja.Compile(node.ID+".js", source, false)
	if err != nil {
		return nil, configError(node.ID, "code node syntax error: %v", err)
	}
	out := &codeConfig{Language: "javascript", TimeoutMS: defaultCodeTimeoutMS, Program: program}
	if value, ok := conv.ToInt64(config["timeout_ms"]); ok {
		if value <= 0 || value > maxCodeTimeoutMS {
			return nil, configError(node.ID, "code node timeout_ms must be between 1 and %d", maxCodeTimeoutMS)
		}
		out.TimeoutMS = int(value)
	}
	return out, nil
}

// codeNodeExecute 代码节点：入口 main(inputs)，返回任意可 JSON 化值，包成 {result: ...}。
// inputs = {"input": 开始节点入参, "<上游节点 id>": 该节点输出}，与 {{nodeId.field}} 的寻址方式一致。
func codeNodeExecute(node *Node, graph *Graph) (nodeExecute, error) {
	config, err := parseCodeConfig(node)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		inputs := codeInputs(graph, node.ID, state)
		meta := nodeMeta{
			Input: map[string]any{
				"input_keys": sortedKeys(inputs),
			},
		}

		vm := goja.New()

		timer := time.AfterFunc(time.Duration(config.TimeoutMS)*time.Millisecond, func() {
			vm.Interrupt("timeout")
		})
		defer timer.Stop()

		stopWatch := context.AfterFunc(ctx, func() {
			vm.Interrupt("cancelled")
		})
		defer stopWatch()

		if _, runErr := vm.RunProgram(config.Program); runErr != nil {
			return state, meta, runtimeError(node.ID, "load code", runErr)
		}
		entry, ok := goja.AssertFunction(vm.Get("main"))
		if !ok {
			return state, meta, runtimeError(node.ID, "run code", errors.New("function main(inputs) is not defined"))
		}

		result, callErr := callCode(entry, vm, codeInputs(graph, node.ID, state))
		if callErr != nil {
			if _, ok := errors.AsType[*goja.InterruptedError](callErr); ok {
				return state, meta, runtimeError(node.ID, fmt.Sprintf("code timeout after %dms", config.TimeoutMS), callErr)
			}
			return state, meta, runtimeError(node.ID, "run code", callErr)
		}

		out := map[string]any{"result": exportCode(result)}
		setNodeOutput(state, node.ID, out)
		return state, meta, nil
	}, nil
}

// callCode 把 goja 的 panic（栈溢出等）转成错误，避免打断整个执行 goroutine。
func callCode(entry goja.Callable, vm *goja.Runtime, inputs map[string]any) (result goja.Value, err error) {
	defer func() {
		if recovered := recover(); recovered != nil {
			result, err = nil, fmt.Errorf("code panicked: %v", recovered)
		}
	}()
	return entry(goja.Undefined(), vm.ToValue(inputs))
}

func exportCode(value goja.Value) any {
	if value == nil {
		return nil
	}
	exported := value.Export()
	if exported == nil {
		return nil
	}
	return exported
}

func codeInputs(graph *Graph, nodeID string, state map[string]any) map[string]any {
	inputs := make(map[string]any, 2)
	if raw, ok := state[StateInputKey].(map[string]any); ok {
		inputs[StateInputKey] = raw
	}
	for _, id := range upstreamOrder(graph, nodeID) {
		out := nodeOutputOf(state, id)
		if len(out) == 0 {
			continue
		}
		inputs[id] = out
	}
	return inputs
}
