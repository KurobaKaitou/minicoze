package builtin

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser"
	"github.com/cloudwego/hertz/pkg/common/json"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
)

const EngineBuiltin = "builtin"

const csvRowPerTable = 50

func New() parser.Parser {
	return &impl{}
}

type impl struct {
}

func (p *impl) Name() string {
	return EngineBuiltin
}

func (p *impl) CanParse(ext string) bool {
	switch ext {
	case "txt", "text", "md", "markdown", "csv", "json":
		return true
	default:
		return false
	}
}

func (p *impl) Parse(ctx context.Context, req *parser.Request) (*parser.Result, error) {
	text, err := decode(req.Content)
	if err != nil {
		return nil, err
	}
	var markdown string
	switch req.FileExtension {
	case "txt", "text", "md", "markdown":
		markdown = text
	case "csv":
		markdown = csvToMarkdown(text)
	case "json":
		markdown = jsonToMarkdown(text)
	default:
		return nil, parser.ContentErr(fmt.Errorf("builtin parser cannot handle .%s", req.FileExtension))
	}
	if strings.TrimSpace(markdown) == "" {
		return nil, parser.ContentErr(fmt.Errorf("file %q is empty after decoding", req.FileName))
	}
	return &parser.Result{Markdown: markdown}, nil
}

func decode(b []byte) (string, error) {
	b = bytes.TrimPrefix(b, []byte{0xEF, 0xBB, 0xBF})
	if utf8.Valid(b) {
		return string(b), nil
	}
	out, _, err := transform.Bytes(simplifiedchinese.GB18030.NewDecoder(), b)
	if err != nil {
		return "", parser.ContentErr(fmt.Errorf("decode failed: neither valid UTF-8 nor GB18030: %w", err))
	}
	return string(out), nil
}

func csvToMarkdown(text string) string {
	r := csv.NewReader(strings.NewReader(text))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true

	records, err := r.ReadAll()
	if err != nil || len(records) == 0 {
		return text
	}
	header := records[0]
	body := records[1:]
	if len(body) == 0 {
		var sb strings.Builder
		writeTable(&sb, header, nil)
		return sb.String()
	}
	var sb strings.Builder
	for start := 0; start < len(body); start += csvRowPerTable {
		end := min(start+csvRowPerTable, len(body))
		if sb.Len() > 0 {
			sb.WriteString("\n\n")
		}
		writeTable(&sb, header, body[start:end])
	}
	return sb.String()
}

func jsonToMarkdown(text string) string {
	var v any
	if err := json.Unmarshal([]byte(text), &v); err != nil {
		return text
	}
	b, err := json.MarshalIndent(v, "", " ")
	if err != nil {
		return text
	}
	return string(b)
}

func writeTable(sb *strings.Builder, header []string, rows [][]string) {
	cols := len(header)
	sb.WriteString("| " + strings.Join(escapeCells(header), " | ") + " |\n")
	sb.WriteString("| " + strings.Repeat(" --- |", cols) + "\n")
	for _, row := range rows {
		cells := make([]string, cols)
		for i := range cells {
			if i < len(row) {
				cells[i] = row[i]
			}
		}
		sb.WriteString("| " + strings.Join(escapeCells(cells), " | ") + " |\n")
	}
}

func escapeCells(cells []string) []string {
	out := make([]string, len(cells))
	for i, c := range cells {
		c = strings.ReplaceAll(c, "|", `\|`)
		c = strings.ReplaceAll(c, "\n", " ")
		out[i] = strings.TrimSpace(c)
	}
	return out
}
