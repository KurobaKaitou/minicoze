package mineru

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser"
	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/cloudwego/hertz/pkg/common/json"
)

const (
	EngineMineru = "mineru"

	defaultAddr = "http://127.0.0.1:8080"

	parseTimeout = 30 * time.Minute

	maxErrorBody = 300
)

func New(addr string) parser.Parser {
	if strings.TrimSpace(addr) == "" {
		addr = envkey.GetStringD("MINICOZE_MINERU_ADDR", defaultAddr)
	}
	return &impl{
		addr:   strings.TrimRight(strings.TrimSpace(addr), "/"),
		client: &http.Client{Timeout: parseTimeout},
	}

}

type impl struct {
	addr string

	client *http.Client
}

var parseSem = make(chan struct{}, 1)

func (i *impl) Name() string {
	return EngineMineru
}

func (i *impl) CanParse(ext string) bool {
	switch ext {
	case "pdf", "docs", "png", "jpg", "jpeg", "bmp", "webp", "tif", "tiff":
		return true
	default:
		return false
	}
}

func (i *impl) Parse(ctx context.Context, req *parser.Request) (*parser.Result, error) {
	// 排队
	select {
	case parseSem <- struct{}{}:
		defer func() { <-parseSem }()
	case <-ctx.Done():
		return nil, fmt.Errorf("wait for mineru slot failed, err=%w", ctx.Err())
	}
	body, contentType, err := buildForm(req)
	if err != nil {
		return nil, parser.ContentErr(err)
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, i.addr+"/file_parse", body)
	if err != nil {
		return nil, fmt.Errorf("build mineru request with failed,err=%w", err)
	}
	httpReq.Header.Set("Content-Type", contentType)

	resp, err := i.client.Do(httpReq)

	if err != nil {
		return nil, fmt.Errorf("call mineru(%s) failed,err=%w", i.addr, err)
	}
	defer func() { _ = resp.Body.Close() }()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("read mineru response failed,err=%w", err)
	}
	if resp.StatusCode != http.StatusOK {
		msg := strings.TrimSpace(string(raw))
		if len(msg) > maxErrorBody {
			msg = msg[:maxErrorBody]
		}
		switch resp.StatusCode {
		case http.StatusConflict, http.StatusTooManyRequests, http.StatusUnprocessableEntity:
			return nil, fmt.Errorf("mineru busy (%d): %s", resp.StatusCode, msg)
		}
		if resp.StatusCode >= http.StatusInternalServerError {
			return nil, fmt.Errorf("mineru returned %d: %s", resp.StatusCode, msg)
		}
		return nil, parser.ContentErr(fmt.Errorf("mineru rejected the file (%d): %s", resp.StatusCode, msg))
	}

	markdown, err := pickMarkdown(req.FileName, raw)

	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(markdown) == "" {
		return nil, parser.ContentErr(fmt.Errorf("mineru returned empty markdown for %q", req.FileName))
	}
	return &parser.Result{Markdown: markdown}, nil
}

func buildForm(req *parser.Request) (io.Reader, string, error) {
	buf := &bytes.Buffer{}
	w := multipart.NewWriter(buf)

	fields := map[string]string{
		"backend":             "pipeline",
		"parse_method":        "auto",
		"lang_list":           "ch",
		"return_md":           "true",
		"return_images":       "false",
		"response_format_zip": "false",
		"table_enable":        strconv.FormatBool(req.Options.TableExtraction),
	}
	for k, v := range fields {
		if err := w.WriteField(k, v); err != nil {
			return nil, "", fmt.Errorf("write form field %s failed,%w", k, err)
		}
	}
	part, err := w.CreateFormFile("files", req.FileName)
	if err != nil {
		return nil, "", fmt.Errorf("create form file failed,err=%w", err)
	}
	if _, err := part.Write(req.Content); err != nil {
		return nil, "", fmt.Errorf("write file content failed,err=%w", err)
	}
	if err := w.Close(); err != nil {
		return nil, "", fmt.Errorf("close multipart writer failed,err=%w", err)
	}
	return buf, w.FormDataContentType(), nil
}

type parseResponse struct {
	Results map[string]*parseResult `json:"results"`
	Error   string                  `json:"error"`
}

type parseResult struct {
	MDContent string `json:"md_content"`
}

func pickMarkdown(fileName string, raw []byte) (string, error) {
	var resp parseResponse
	if err := json.Unmarshal(raw, &resp); err != nil {
		return "", fmt.Errorf("decode mineru response failed,err=%w", err)
	}
	if len(resp.Results) == 0 {
		if resp.Error != "" {
			return "", parser.ContentErr(fmt.Errorf("mineru error: %s", resp.Error))
		}
		return "", parser.ContentErr(fmt.Errorf("mineru returned no results"))
	}
	stem := fileName
	if i := strings.LastIndex(stem, "."); i > 0 {
		stem = fileName[:i]
	}
	if item, ok := resp.Results[fileName]; ok && item != nil {
		return item.MDContent, nil
	}
	if item, ok := resp.Results[stem]; ok && item != nil {
		return item.MDContent, nil
	}
	for _, item := range resp.Results {
		if item != nil {
			return item.MDContent, nil
		}
	}
	return "", parser.ContentErr(fmt.Errorf("mineru returned no markdown for %q", fileName))
}
