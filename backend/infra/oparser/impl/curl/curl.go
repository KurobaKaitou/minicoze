package curl

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"sort"
	"strings"

	pluginEntity "github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
)

var curlMethods = map[string]bool{
	"GET": true, "POST": true, "PUT": true, "PATCH": true,
	"DELETE": true, "HEAD": true, "OPTIONS": true,
}

// takesValue：这些选项后面必跟一个值，解析时必须把下一个 token 一起吃掉。
// 漏了会把值当成 URL —— 例如 `curl -o out.txt https://api.x.com` 里的 out.txt。
var takesValue = map[string]bool{
	"-X": true, "--request": true,
	"-d": true, "--data": true, "--data-raw": true, "--data-binary": true,
	"--data-urlencode": true, "--json": true,
	"--url": true,
	"-H":    true, "--header": true,
	"-u": true, "--user": true,
	"-A": true, "--user-agent": true,
	"-e": true, "--referer": true,
	"-b": true, "--cookie": true,
	"-o": true, "--output": true,
	"-x": true, "--proxy": true,
	"-m": true, "--max-time": true, "--connect-timeout": true,
	"--retry": true, "--max-redirs": true, "--pagination-rate": true,
	"--cacert": true, "--cert": true, "--key": true,
	"--resolve": true, "--interface": true, "--oauth2-bearer": true,
}

// noValue：只影响 curl 自身行为的开关，跳过即可
var noValue = map[string]bool{
	"-s": true, "--silent": true,
	"-k": true, "--insecure": true,
	"-L": true, "--location": true,
	"-v": true, "--verbose": true,
	"-f": true, "--fail": true,
	"-g": true, "--globoff": true,
	"-N": true, "--no-buffer": true,
	"--compressed": true,
	"-i":           true, "--include": true,
	"-I": true, "--head": true,
	"--http1.1": true, "--http2": true,
	"-4": true, "-6": true,
}

// unsupported：会改变请求语义而我们没实现 —— 明确报错
var unsupported = map[string]bool{
	"-G": true, "--get": true,
	"-F": true, "--form": true, "--form-string": true,
	"-T": true, "--upload-file": true,
}

func New() oparser.CurlParser {
	return &parser{}
}

type parser struct{}

func (p *parser) Parse(ctx context.Context, cmd string) (*oparser.ParsedPlugin, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	tokens, err := tokenize(cmd)
	if err != nil {
		return nil, err
	}
	if len(tokens) == 0 {
		return nil, fmt.Errorf("empty curl command")
	}
	if !isCurlCommand(tokens[0]) {
		return nil, fmt.Errorf("not a curl command: %s", tokens[0])
	}
	args, err := parseArgs(tokens[1:])
	if err != nil {
		return nil, err
	}
	return build(args)
}

func build(args *curlArgs) (*oparser.ParsedPlugin, error) {
	if args.url == "" {
		return nil, fmt.Errorf("no url found in curl command")
	}
	parsedURL, err := url.Parse(strings.TrimSpace(args.url))
	if err != nil {
		return nil, fmt.Errorf("invalid url %s: %w", args.url, err)
	}
	if parsedURL.Scheme != "http" && parsedURL.Scheme != "https" {
		return nil, fmt.Errorf("only http/https url is supported, got %s", args.url)
	}
	if parsedURL.Host == "" {
		return nil, fmt.Errorf("url has no host: %s", args.url)
	}
	method, err := resolveMethod(args)
	if err != nil {
		return nil, err
	}

	// 只留 origin 当 base_url，路径进 sub_url：
	// 执行器是 baseURL + "/" + subURL 拼出来的（executor.go 的 BuildRequest）
	baseURL := parsedURL.Scheme + "://" + parsedURL.Host
	subURL := parsedURL.EscapedPath()
	if subURL == "" {
		subURL = "/"
	}

	parameters := queryParameters(parsedURL.RawQuery)
	bodyType := ""
	if args.data != nil {
		bodyParameters, bt, err := bodyParameters(*args.data)
		if err != nil {
			return nil, err
		}
		parameters = append(parameters, bodyParameters...)
		bodyType = bt
	}

	name := toolName(method, subURL)
	description := fmt.Sprintf("%s %s", method, subURL)
	return &oparser.ParsedPlugin{
		Title:       name,
		Description: description,
		BaseURL:     baseURL,
		Tools: []*pluginEntity.Tool{
			{
				Name:        name,
				Description: description,
				Method:      method,
				SubURL:      subURL,
				Schema: pluginEntity.ToolSchema{
					Parameters:      parameters,
					RequestBodyType: bodyType,
				},
			},
		},
	}, nil
}

func resolveMethod(args *curlArgs) (string, error) {
	if strings.TrimSpace(args.method) != "" {
		method := strings.ToUpper(strings.TrimSpace(args.method))
		if !curlMethods[method] {
			return "", fmt.Errorf("unsupported http method in curl command: %s", args.method)
		}
		return method, nil
	}
	if args.head {
		return "HEAD", nil
	}
	// curl 的默认：带 -d 就是 POST，否则 GET
	if args.data != nil {
		return "POST", nil
	}
	return "GET", nil
}
func queryParameters(rawQuery string) []pluginEntity.ToolParameter {
	if rawQuery == "" {
		return nil
	}
	seen := map[string]bool{}
	var parameters []pluginEntity.ToolParameter
	for _, pair := range strings.Split(rawQuery, "&") {
		if pair == "" {
			continue
		}
		key, _, _ := strings.Cut(pair, "=")
		if key == "" {
			continue
		}
		if decoded, err := url.QueryUnescape(key); err == nil {
			key = decoded
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		parameters = append(parameters, pluginEntity.ToolParameter{
			Name:     key,
			In:       "query",
			Type:     "string",
			Required: false,
		})
	}
	return parameters
}

// bodyParameters 解析 -d/--data*/--json 的 JSON 对象：顶层每个 key 变成一个 body 参数，
// 执行器会用这些参数组请求体（executor.go：bodyFields 非空就 marshal 它们）。
//
// 只支持 JSON 对象：-d 是 form（a=1&b=2）或裸文本时没法推出结构化参数，
// 与其造一个字段全错的工具，不如直接报错让用户改用 OpenAPI 文档导入。
func bodyParameters(data string) ([]pluginEntity.ToolParameter, string, error) {
	trimmed := strings.TrimSpace(data)
	if trimmed == "" {
		return nil, "", nil
	}
	object := map[string]any{}
	if err := json.Unmarshal([]byte(trimmed), &object); err != nil || object == nil {
		return nil, "", fmt.Errorf(
			"only a json object body is supported, got %s (form or raw body needs an openapi document)",
			truncateForMessage(trimmed, 60))
	}
	keys := make([]string, 0, len(object))
	for key := range object {
		keys = append(keys, key)
	}
	// 排序：同一条命令永远产出同样的参数顺序，方便对照与测试
	sort.Strings(keys)
	parameters := make([]pluginEntity.ToolParameter, 0, len(keys))
	for _, key := range keys {
		parameters = append(parameters, pluginEntity.ToolParameter{
			Name:     key,
			In:       "body",
			Type:     jsonTypeName(object[key]),
			Required: false,
		})
	}
	return parameters, "application/json", nil
}

// jsonTypeName 从示例值推类型。名字必须和 infra/toolcall 的 toDataType 对得上
// （integer / number / boolean / array / object，其余一律落到 string）。
func jsonTypeName(value any) string {
	switch typed := value.(type) {
	case bool:
		return "boolean"
	case float64:
		// json 的数字统一解成 float64：没有小数部分就当整数，
		// 免得模型以为该传小数
		if typed == math.Trunc(typed) {
			return "integer"
		}
		return "number"
	case []any:
		return "array"
	case map[string]any:
		return "object"
	default:
		return "string"
	}
}

// toolName 取路径最后一段当工具名（模型按名字调工具）。
// 路径里常有 - . { } 这些字符，必须净化成 [A-Za-z0-9_]。
func toolName(method, subURL string) string {
	trimmed := strings.Trim(subURL, "/")
	segment := trimmed
	if i := strings.LastIndex(trimmed, "/"); i >= 0 {
		segment = trimmed[i+1:]
	}
	segment = sanitizeIdent(segment)
	if segment == "" {
		segment = "request"
	}
	// 函数名不能以数字开头（模型侧的 tool name 约束）
	if segment[0] >= '0' && segment[0] <= '9' {
		segment = strings.ToLower(method) + "_" + segment
	}
	return segment
}

func sanitizeIdent(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '_':
			b.WriteRune(r)
		default:
			b.WriteRune('_')
		}
	}
	return strings.Trim(b.String(), "_")
}

func truncateForMessage(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return string(runes[:max]) + "..."
}

// isCurlCommand 容忍 curl.exe / 带目录的写法
func isCurlCommand(token string) bool {
	name := token
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.TrimSuffix(strings.ToLower(name), ".exe")
	return name == "curl"
}

type curlArgs struct {
	method string
	url    string
	data   *string
	head   bool
}

func (a *curlArgs) setURL(value string) error {
	if a.url != "" {
		return fmt.Errorf("multiple url found in curl command: %s", value)
	}
	a.url = value
	return nil
}

func (a *curlArgs) apply(name, value string) error {
	switch name {
	case "-X", "--request":
		a.method = value
	case "--url":
		return a.setURL(value)
	case "-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--json":
		if a.data != nil {
			return fmt.Errorf("multiple --data is not supported, pass a single json body")
		}
		data := value
		a.data = &data
	case "-H", "--header":
	default:
	}
	return nil
}

func parseArgs(tokens []string) (*curlArgs, error) {
	args := &curlArgs{}
	for i := 0; i < len(tokens); i++ {
		token := tokens[i]
		switch {
		case token == "--":
			for _, rest := range tokens[i+1:] {
				if err := args.setURL(rest); err != nil {
					return nil, err
				}
			}
			return args, nil
		case !strings.HasPrefix(token, "-") || token == "-":
			if err := args.setURL(token); err != nil {
				return nil, err
			}
		default:
			name, inline, hasInline := splitOption(token)
			if unsupported[name] {
				return nil, fmt.Errorf("curl option %s is not supported yet", name)
			}
			if takesValue[name] {
				value := inline
				if !hasInline {
					if i+1 >= len(tokens) {
						return nil, fmt.Errorf("curl option %s requires a value", name)
					}
					i++
					value = tokens[i]
				}
				if err := args.apply(name, value); err != nil {
					return nil, err
				}
				continue
			}
			if noValue[name] {
				if name == "-I" || name == "--head" {
					args.head = true
				}
				continue
			}
			if isCombineNoValueFlags(name) {
				continue
			}
			return nil, fmt.Errorf("unsupported curl option: %s (remove it or use the --option=value form)", name)
		}
	}
	return args, nil
}

func isCombineNoValueFlags(token string) bool {
	if strings.HasPrefix(token, "--") || len(token) < 3 {
		return false
	}
	for _, r := range token[1:] {
		if !noValue["-"+string(r)] {
			return false
		}
	}
	return true
}

func splitOption(token string) (name, inline string, hasInline bool) {
	if strings.HasPrefix(token, "--") {
		if i := strings.Index(token, "="); i > 0 {
			return token[:i], token[i+1:], true
		}
		return token, "", false
	}
	if len(token) >= 2 {
		return token[:2], token[2:], len(token) > 2
	}
	return token, "", false
}

func tokenize(cmd string) ([]string, error) {
	var (
		tokens  []string
		current strings.Builder
		started bool
	)
	flush := func() {
		if started {
			tokens = append(tokens, current.String())
			current.Reset()
			started = false
		}
	}

	runes := []rune(cmd)
	for i := 0; i < len(runes); i++ {
		c := runes[i]
		switch {
		case c == ' ' || c == '\t' || c == '\n' || c == '\r':
			flush()
		case c == '$' && i+1 < len(runes) && runes[i+1] == '\'':
			text, next, err := readQuoted(runes, i+1, '\'', true)
			if err != nil {
				return nil, err
			}
			current.WriteString(text)
			started = true
			i = next
		case c == '\'' || c == '"':
			text, next, err := readQuoted(runes, i, c, false)
			if err != nil {
				return nil, err
			}
			current.WriteString(text)
			started = true
			i = next
		case c == '^' && i+1 < len(runes) && (runes[i+1] == '\n' || runes[i+1] == '\r'):
			continue
		case c == '\\':
			if i+1 < len(runes) && (runes[i+1] == '\n' || (runes[i+1] == '\r' && i+2 < len(runes) && runes[i+2] == '\n')) {
				i++
				if runes[i] == '\r' {
					i++
				}
				continue
			}
			if i+1 < len(runes) {
				i++
				current.WriteRune(runes[i])
				started = true
				continue
			}
			current.WriteRune(c)
			started = true
		default:
			current.WriteRune(c)
			started = true
		}
	}
	flush()
	return tokens, nil
}

func readQuoted(runes []rune, start int, quote rune, ansiC bool) (string, int, error) {
	var b strings.Builder
	for i := start + 1; i < len(runes); i++ {
		c := runes[i]
		if c == '\\' && i+1 < len(runes) && (ansiC || quote == '"') {
			next := runes[i+1]
			if ansiC {
				switch next {
				case 'n':
					b.WriteRune('\n')
				case 't':
					b.WriteRune('\t')
				case 'r':
					b.WriteRune('\r')
				case '\\', '\'', '"':
					b.WriteRune(next)
				default:
					b.WriteRune('\\')
					b.WriteRune(next)
				}
			} else {
				b.WriteRune(next)
			}
			i++
			continue
		}
		if c == quote {
			return b.String(), i, nil
		}
		b.WriteRune(c)
	}
	return "", 0, fmt.Errorf("unterminated quote in curl command")
}
