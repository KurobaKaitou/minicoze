package parser

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

type Options struct {
	ParsingType     int32
	ImageExtraction bool
	TableExtraction bool
	ImageOCR        bool
}

type Request struct {
	FileName      string
	FileExtension string
	Content       []byte
	Options       Options
}

type Result struct {
	Markdown string
}

type Parser interface {
	Name() string

	CanParse(ext string) bool

	Parse(ctx context.Context, req *Request) (*Result, error)
}

type Manager interface {
	ParserFor(ext string) (Parser, error)
}

type ErrUnsupported struct {
	Ext string
}

func (e ErrUnsupported) Error() string {
	return fmt.Sprintf("no parser supports .%s yet (builtin covers txt/md/csv/json; pdf/docx/xlsx/image come with MinerU in M6)", e.Ext)
}

type ContentError struct {
	Err error
}

func (e *ContentError) Error() string {
	return e.Err.Error()
}

func (e *ContentError) Unwrap() error {
	return e.Err
}

func ContentErr(err error) error {
	if err == nil {
		return nil
	}
	return &ContentError{Err: err}
}

func IsContentError(err error) bool {
	var target *ContentError
	return errors.As(err, &target)
}

func NewManager(parsers ...Parser) Manager {
	return &manager{parsers: parsers}
}

type manager struct {
	parsers []Parser
}

func (m *manager) ParserFor(ext string) (Parser, error) {
	ext = strings.ToLower(strings.TrimPrefix(ext, "."))
	for _, parser := range m.parsers {
		if parser.CanParse(ext) {
			return parser, nil
		}
	}
	return nil, ErrUnsupported{Ext: ext}
}
