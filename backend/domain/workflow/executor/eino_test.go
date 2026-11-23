package executor

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// ---- 假 sink ----

type sinkEvent struct {
	nodeID string
	seq    int
	status NodeStatus
}

type recordSink struct {
	// events 只记 NodeEnd：现有断言（len/ find / count）依赖这个语义，别往这里塞 start/input
	events []sinkEvent
	// trace 记录 start / input / end 的调用顺序
	trace []string
	// inputs 按 seq 存 NodeInput 上报的内容（{config, resolved}）
	inputs map[int]map[string]any
}

func (s *recordSink) NodeStart(nodeID string, nodeType string, seq int, input map[string]any) {
	s.trace = append(s.trace, "start:"+nodeID)
}

func (s *recordSink) NodeInput(nodeID string, seq int, input map[string]any) {
	s.trace = append(s.trace, "input:"+nodeID)
	if s.inputs == nil {
		s.inputs = make(map[int]map[string]any)
	}
	s.inputs[seq] = input
}

func (s *recordSink) NodeSegment(nodeID string, seq int, segments []Segment) {
	s.trace = append(s.trace, "segment:"+nodeID)
}

func (s *recordSink) NodeEnd(nodeID string, nodeType string, seq int, status NodeStatus, output map[string]any, err error) {
	s.trace = append(s.trace, "end:"+nodeID)
	s.events = append(s.events, sinkEvent{nodeID: nodeID, seq: seq, status: status})
}

func (s *recordSink) find(nodeID string) (sinkEvent, bool) {
	for _, e := range s.events {
		if e.nodeID == nodeID {
			return e, true
		}
	}
	return sinkEvent{}, false
}

func (s *recordSink) count(status NodeStatus) int {
	n := 0
	for _, e := range s.events {
		if e.status == status {
			n++
		}
	}
	return n
}

// ---- 画布夹具（只用内置节点，不依赖 Deps）----

const (
	linearCanvas = `{"nodes":[
		{"id":"start","type":"start"},
		{"id":"e1","type":"echo","config":{"value":"hello"}},
		{"id":"end","type":"end"}],
	"edges":[{"source":"start","target":"e1"},{"source":"e1","target":"end"}]}`

	branchCanvas = `{"nodes":[
		{"id":"start","type":"start"},
		{"id":"check","type":"condition","config":{"branches":[
			{"conditions":[{"left":"input.use_kb","op":"eq","right":true}],"target":"kb"}]}},
		{"id":"kb","type":"echo","config":{"value":"from-kb"}},
		{"id":"end","type":"end"}],
	"edges":[
		{"source":"start","target":"check"},
		{"source":"check","target":"kb"},
		{"source":"kb","target":"end"},
		{"source":"check","target":"end"}]}`

	cycleCanvas = `{"nodes":[
		{"id":"start","type":"start"},{"id":"a","type":"echo"},{"id":"b","type":"echo"},{"id":"end","type":"end"}],
	"edges":[{"source":"start","target":"a"},{"source":"a","target":"b"},{"source":"b","target":"a"},{"source":"a","target":"end"}]}`

	unknownTypeCanvas = `{"nodes":[
		{"id":"start","type":"start"},{"id":"x","type":"nope"},{"id":"end","type":"end"}],
	"edges":[{"source":"start","target":"x"},{"source":"x","target":"end"}]}`

	danglingEdgeCanvas = `{"nodes":[{"id":"start","type":"start"},{"id":"end","type":"end"}],
	"edges":[{"source":"start","target":"ghost"}]}`
)

func mustCompile(t *testing.T, schemaJSON string) Runnable {
	t.Helper()
	graph, err := ParseCanvas(schemaJSON)
	if err != nil {
		t.Fatalf("parse canvas: %v", err)
	}
	runnable, err := NewEinoExecutor(Deps{}).Compile(context.Background(), graph)
	if err != nil {
		t.Fatalf("compile canvas: %v", err)
	}
	return runnable
}

func assertErrContains(t *testing.T, err error, want string) {
	t.Helper()
	if err == nil {
		t.Fatalf("expected error containing %q, got nil", want)
	}
	if !strings.Contains(err.Error(), want) {
		t.Fatalf("error %q does not contain %q", err.Error(), want)
	}
}

// ---- 用例 ----

func TestLinearFlow(t *testing.T) {
	sink := &recordSink{}
	state, err := mustCompile(t, linearCanvas).Run(context.Background(), map[string]any{"q": "hi"}, sink)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if len(sink.events) != 3 || sink.count(NodeStatusSuccess) != 3 {
		t.Fatalf("want 3 success events, got %+v", sink.events)
	}
	// seq = 拓扑序下标：start=0, e1=1, end=2
	if e, _ := sink.find("e1"); e.seq != 1 {
		t.Fatalf("e1 seq = %d, want 1", e.seq)
	}
	output := OutputOf(state)
	if len(output) == 0 {
		t.Fatal("output must not be empty")
	}
	if _, ok := output["e1"]; !ok {
		t.Fatalf("output missing node e1: %+v", output)
	}
}

func TestConditionTruePath(t *testing.T) {
	sink := &recordSink{}
	state, err := mustCompile(t, branchCanvas).Run(context.Background(), map[string]any{"use_kb": true}, sink)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if sink.count(NodeStatusSuccess) != 4 || sink.count(NodeStatusSkipped) != 0 {
		t.Fatalf("want 4 success / 0 skipped, got %+v", sink.events)
	}
	if check, _ := sink.find("check"); check.seq != 1 {
		t.Fatalf("check seq = %d, want 1", check.seq)
	}
	checkOut, _ := OutputOf(state)["check"].(map[string]any)
	if checkOut["branch"] != "kb" {
		t.Fatalf("check.branch = %v, want kb", checkOut["branch"])
	}
}

func TestConditionFalsePathMarksSkipped(t *testing.T) {
	sink := &recordSink{}
	state, err := mustCompile(t, branchCanvas).Run(context.Background(), map[string]any{"use_kb": false}, sink)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if sink.count(NodeStatusSkipped) != 1 {
		t.Fatalf("want 1 skipped, got %+v", sink.events)
	}
	kb, ok := sink.find("kb")
	if !ok || kb.status != NodeStatusSkipped {
		t.Fatalf("kb should be skipped, got %+v", kb)
	}
	// skipped 的 seq 仍是拓扑序下标（kb=2），DB 里按 seq 排序不会错位
	if kb.seq != 2 {
		t.Fatalf("kb seq = %d, want 2", kb.seq)
	}
	if endEvent, ok := sink.find("end"); !ok || endEvent.status != NodeStatusSuccess {
		t.Fatalf("end should still succeed, got %+v", endEvent)
	}
	checkOut, _ := OutputOf(state)["check"].(map[string]any)
	if checkOut["branch"] != "end" {
		t.Fatalf("check.branch = %v, want end", checkOut["branch"])
	}
	if _, exists := OutputOf(state)["kb"]; exists {
		t.Fatal("kb should not produce output on the else path")
	}
}

func TestCycleRejected(t *testing.T) {
	_, err := ParseCanvas(cycleCanvas)
	assertErrContains(t, err, "cycle")
}

func TestUnknownNodeTypeRejected(t *testing.T) {
	_, err := ParseCanvas(unknownTypeCanvas)
	assertErrContains(t, err, "nope")
}

func TestDanglingEdgeRejected(t *testing.T) {
	_, err := ParseCanvas(danglingEdgeCanvas)
	assertErrContains(t, err, "edge target not found: ghost")
}

func TestEmptyCanvasRejected(t *testing.T) {
	if _, err := ParseCanvas("   "); err == nil {
		t.Fatal("empty canvas should be rejected")
	}
}

func TestRunnableIsReusable(t *testing.T) {
	runnable := mustCompile(t, branchCanvas)

	first := &recordSink{}
	if _, err := runnable.Run(context.Background(), map[string]any{"use_kb": true}, first); err != nil {
		t.Fatalf("first run: %v", err)
	}
	second := &recordSink{}
	state, err := runnable.Run(context.Background(), map[string]any{"use_kb": false}, second)
	if err != nil {
		t.Fatalf("second run: %v", err)
	}
	// 第二次不能残留第一次的 executed / decisions
	if second.count(NodeStatusSkipped) != 1 {
		t.Fatalf("second run should skip kb, got %+v", second.events)
	}
	checkOut, _ := OutputOf(state)["check"].(map[string]any)
	if checkOut["branch"] != "end" {
		t.Fatalf("second run branch = %v, want end", checkOut["branch"])
	}
}

func TestNodeFailureReportedToSink(t *testing.T) {
	sink := &recordSink{}
	rs := &runState{sink: sink, executed: map[string]bool{}, decisions: map[string]string{}}
	ctx := withRunState(context.Background(), rs)

	failing := wrapNode(&Node{ID: "boom", Type: NodeTypeEcho}, 0, func(ctx context.Context, st map[string]any) (map[string]any, nodeMeta, error) {
		return nil, nodeMeta{Input: map[string]any{"prompt": "hi"}}, errors.New("llm timeout")
	})
	if _, err := failing(ctx, map[string]any{}); err == nil {
		t.Fatal("expected node error")
	}
	event, ok := sink.find("boom")
	if !ok || event.status != NodeStatusFailure {
		t.Fatalf("want failed event, got %+v", sink.events)
	}
}

// ---- M3 第二批：code / http 节点 ----

const codeCanvas = `{"nodes":[
	{"id":"start","type":"start","config":{"inputs":[{"name":"q"}]}},
	{"id":"c1","type":"code","config":{"language":"javascript","code":"function main(inputs){ return {up: String(inputs.input.q).toUpperCase(), keys: Object.keys(inputs).sort()}; }"}},
	{"id":"end","type":"end"}],
"edges":[{"source":"start","target":"c1"},{"source":"c1","target":"end"}]}`

func codeCanvasOf(config string) string {
	return `{"nodes":[{"id":"start","type":"start"},` +
		`{"id":"c1","type":"code","config":` + config + `},{"id":"end","type":"end"}],` +
		`"edges":[{"source":"start","target":"c1"},{"source":"c1","target":"end"}]}`
}

func TestCodeNodeTransformsInputs(t *testing.T) {
	sink := &recordSink{}
	state, err := mustCompile(t, codeCanvas).Run(context.Background(), map[string]any{"q": "go"}, sink)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if sink.count(NodeStatusSuccess) != 3 {
		t.Fatalf("want 3 success events, got %+v", sink.events)
	}
	out, _ := OutputOf(state)["c1"].(map[string]any)
	result, _ := out["result"].(map[string]any)
	if result["up"] != "GO" {
		t.Fatalf("result.up = %v, want GO", result["up"])
	}
	// inputs = {"input": 开始节点入参, "start": 开始节点输出}
	keys, _ := result["keys"].([]any)
	if len(keys) != 2 || keys[1] != "start" {
		t.Fatalf("inputs keys = %v, want [input start]", keys)
	}
}

func TestCodeNodeCompileTimeSyntaxError(t *testing.T) {
	_, err := ParseCanvas(codeCanvasOf(`{"code":"function main(inputs){ return 1"}`))
	assertErrContains(t, err, "syntax error")
}

func TestCodeNodeRejectsPython(t *testing.T) {
	_, err := ParseCanvas(codeCanvasOf(`{"language":"python","code":"def main(inputs):\n  return 1"}`))
	assertErrContains(t, err, "only supports javascript")
}

func TestCodeNodeRequiresMain(t *testing.T) {
	sink := &recordSink{}
	_, err := mustCompile(t, codeCanvasOf(`{"code":"const x = 1;"}`)).
		Run(context.Background(), map[string]any{}, sink)
	assertErrContains(t, err, "main(inputs) is not defined")
}

func TestCodeNodeTimeoutInterrupts(t *testing.T) {
	sink := &recordSink{}
	_, err := mustCompile(t, codeCanvasOf(`{"timeout_ms":200,"code":"function main(inputs){ while(true){} }"}`)).
		Run(context.Background(), map[string]any{}, sink)
	assertErrContains(t, err, "code timeout after 200ms")
	if event, ok := sink.find("c1"); !ok || event.status != NodeStatusFailure {
		t.Fatalf("code node should be reported failed, got %+v", sink.events)
	}
}

func httpCanvasOf(config string) string {
	return `{"nodes":[{"id":"start","type":"start","config":{"inputs":[{"name":"base"}]}},` +
		`{"id":"h1","type":"http","config":` + config + `},{"id":"end","type":"end"}],` +
		`"edges":[{"source":"start","target":"h1"},{"source":"h1","target":"end"}]}`
}

func TestHTTPNodeDecodesJSONBody(t *testing.T) {
	var gotQuery string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotQuery = r.URL.Query().Get("city")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write([]byte(`{"ok":true,"n":2}`))
	}))
	defer server.Close()

	sink := &recordSink{}
	canvas := httpCanvasOf(`{"method":"GET","url":"{{input.base}}/weather?city=shanghai"}`)
	state, err := mustCompile(t, canvas).Run(context.Background(), map[string]any{"base": server.URL}, sink)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if gotQuery != "shanghai" {
		t.Fatalf("server got city = %q, want shanghai", gotQuery)
	}
	out, _ := OutputOf(state)["h1"].(map[string]any)
	if status, ok := out["status"].(int); !ok || status != http.StatusOK {
		t.Fatalf("status = %v, want 200", out["status"])
	}
	body, _ := out["body"].(map[string]any)
	if body["ok"] != true {
		t.Fatalf("body = %v, want decoded json object", out["body"])
	}
}

func TestHTTPNodePostsResolvedBody(t *testing.T) {
	var (
		gotMethod      string
		gotContentType string
		gotBody        string
	)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		gotContentType = r.Header.Get("Content-Type")
		raw, _ := io.ReadAll(r.Body)
		gotBody = string(raw)
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte("done"))
	}))
	defer server.Close()

	canvas := httpCanvasOf(`{"method":"POST","url":"{{input.base}}/echo","body":"{\"q\": \"{{input.base}}\"}"}`)
	state, err := mustCompile(t, canvas).Run(context.Background(), map[string]any{"base": server.URL}, &recordSink{})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if gotMethod != http.MethodPost || gotContentType != "application/json" {
		t.Fatalf("server got %s / %q, want POST / application/json", gotMethod, gotContentType)
	}
	if want := `{"q": "` + server.URL + `"}`; gotBody != want {
		t.Fatalf("body = %s, want %s", gotBody, want)
	}
	out, _ := OutputOf(state)["h1"].(map[string]any)
	if out["body"] != "done" {
		t.Fatalf("body = %v, want plain text passthrough", out["body"])
	}
}

func TestHTTPNodeFailsOnErrorStatus(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "upstream is down", http.StatusInternalServerError)
	}))
	defer server.Close()

	canvas := httpCanvasOf(`{"method":"GET","url":"{{input.base}}"}`)
	_, err := mustCompile(t, canvas).Run(context.Background(), map[string]any{"base": server.URL}, &recordSink{})
	assertErrContains(t, err, "http 500: upstream is down")
}

func TestHTTPNodeConfigRejected(t *testing.T) {
	if _, err := ParseCanvas(httpCanvasOf(`{"method":"GET"}`)); err == nil {
		t.Fatal("http node without url should be rejected")
	} else {
		assertErrContains(t, err, "url is empty")
	}
	_, err := ParseCanvas(httpCanvasOf(`{"method":"TRACE","url":"http://example.com"}`))
	assertErrContains(t, err, "not supported")
	// url 里引用了不可达变量：编译期就报，而不是跑一半才炸
	_, err = ParseCanvas(httpCanvasOf(`{"method":"GET","url":"{{nope.x}}/y"}`))
	assertErrContains(t, err, "unknown variable")
}

// ---- start 节点入参：必填 / 缺省值 ----

const startInputCanvas = `{"nodes":[
		{"id":"start","type":"start","config":{"inputs":[{"name":"q","required":true},{"name":"city","default":"beijing"}]}},
		{"id":"e1","type":"echo","config":{"value":"ok"}},
		{"id":"end","type":"end"}],
	"edges":[{"source":"start","target":"e1"},{"source":"e1","target":"end"}]}`

func TestStartInputsRequiredAndDefault(t *testing.T) {
	runnable := mustCompile(t, startInputCanvas)

	state, err := runnable.Run(context.Background(), map[string]any{"q": "hi"}, &recordSink{})
	if err != nil {
		t.Fatalf("run with required input: %v", err)
	}
	startOut, _ := OutputOf(state)["start"].(map[string]any)
	inputs, _ := startOut[StateInputKey].(map[string]any)
	if inputs["q"] != "hi" {
		t.Fatalf("inputs.q = %v, want hi", inputs["q"])
	}
	if inputs["city"] != "beijing" {
		t.Fatalf("inputs.city = %v, want default beijing", inputs["city"])
	}

	// 缺必填入参：start 节点失败，后续节点跳过
	sink := &recordSink{}
	_, err = runnable.Run(context.Background(), map[string]any{}, sink)
	assertErrContains(t, err, "missing required input q")
}

// ---- M3 IO 分离：nodeMeta.Input → NodeSink.NodeInput ----

func nodeInputCtx(sink NodeSink) context.Context {
	return withRunState(context.Background(), &runState{
		sink:      sink,
		executed:  map[string]bool{},
		decisions: map[string]string{},
	})
}

func TestNodeInputReportedBeforeEnd(t *testing.T) {
	sink := &recordSink{}
	run := wrapNode(&Node{ID: "n1", Type: NodeTypeEcho}, 7, func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		return state, nodeMeta{Input: map[string]any{"prompt": "hi"}}, nil
	})
	if _, err := run(nodeInputCtx(sink), map[string]any{}); err != nil {
		t.Fatalf("run: %v", err)
	}
	if got := strings.Join(sink.trace, ","); got != "start:n1,input:n1,end:n1" {
		t.Fatalf("trace = %q, want start/input/end", got)
	}
	recorded, ok := sink.inputs[7]
	if !ok {
		t.Fatal("node input was not reported")
	}
	// wrapNode 负责把编辑态 config 与运行态 resolved 合并成一个 payload
	if _, ok := recorded["config"]; !ok {
		t.Fatalf("reported input must keep config: %v", recorded)
	}
	resolved, _ := recorded["resolved"].(map[string]any)
	if resolved["prompt"] != "hi" {
		t.Fatalf("resolved = %v, want prompt hi", recorded["resolved"])
	}
}

func TestNodeInputSkippedWhenMetaEmpty(t *testing.T) {
	sink := &recordSink{}
	run := wrapNode(&Node{ID: "n2", Type: NodeTypeEcho}, 8, func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		return state, nodeMeta{}, nil
	})
	if _, err := run(nodeInputCtx(sink), map[string]any{}); err != nil {
		t.Fatalf("run: %v", err)
	}
	// meta 为空就不发 NodeInput（省一次 UPDATE），但 start/end 照旧
	if got := strings.Join(sink.trace, ","); got != "start:n2,end:n2" {
		t.Fatalf("trace = %q, want no input event", got)
	}
	if len(sink.inputs) != 0 {
		t.Fatalf("inputs = %v, want empty", sink.inputs)
	}
}

func TestNodeInputReportedOnFailure(t *testing.T) {
	sink := &recordSink{}
	run := wrapNode(&Node{ID: "n3", Type: NodeTypeHTTP}, 9, func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		return state, nodeMeta{Input: map[string]any{"url": "http://127.0.0.1/fail"}}, errors.New("http 502")
	})
	if _, err := run(nodeInputCtx(sink), map[string]any{}); err == nil {
		t.Fatal("expected error")
	}
	// 失败路径也要能看到它本来要打哪儿 —— 这是 meta 用返回值而不是提前写库的价值
	if got := strings.Join(sink.trace, ","); got != "start:n3,input:n3,end:n3" {
		t.Fatalf("trace = %q, want input reported on failure too", got)
	}
	if event, ok := sink.find("n3"); !ok || event.status != NodeStatusFailure {
		t.Fatalf("want failed end event, got %+v", sink.events)
	}
	resolved, _ := sink.inputs[9]["resolved"].(map[string]any)
	if resolved["url"] != "http://127.0.0.1/fail" {
		t.Fatalf("resolved = %v, want url kept on failure", sink.inputs[9])
	}
}

// 真实 http 节点：input 里必须是「解析后的地址 + 脱敏 header」，不是模板原文
func TestHTTPNodeInputIsResolvedAndRedacted(t *testing.T) {
	var gotAuth, gotTrace string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotTrace = r.Header.Get("X-Trace")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer server.Close()

	sink := &recordSink{}
	canvas := httpCanvasOf(`{"method":"POST","url":"{{input.base}}/echo","body":"{\"q\":\"{{input.base}}\"}","headers":{"Authorization":"Bearer secret","X-Trace":"abc"}}`)
	if _, err := mustCompile(t, canvas).Run(context.Background(), map[string]any{"base": server.URL}, sink); err != nil {
		t.Fatalf("run: %v", err)
	}
	// 脱敏只作用于「上报/落库」，不影响真正发出的请求
	if gotAuth != "Bearer secret" || gotTrace != "abc" {
		t.Fatalf("server got auth=%q trace=%q, want original values", gotAuth, gotTrace)
	}

	recorded, ok := sink.inputs[1] // seq: start=0 → h1=1
	if !ok {
		t.Fatalf("http node did not report node input: %v", sink.trace)
	}
	resolved, _ := recorded["resolved"].(map[string]any)
	if want := server.URL + "/echo"; resolved["url"] != want {
		t.Fatalf("resolved.url = %v, want %s (must not be the raw template)", resolved["url"], want)
	}
	headers, _ := resolved["headers"].(map[string]any)
	if headers["Authorization"] != "***" {
		t.Fatalf("Authorization must be redacted, got %v", headers["Authorization"])
	}
	if headers["X-Trace"] != "abc" {
		t.Fatalf("X-Trace = %v, want abc", headers["X-Trace"])
	}
	if body, _ := resolved["body"].(string); body != `{"q":"`+server.URL+`"}` {
		t.Fatalf("resolved.body = %s", body)
	}
}
