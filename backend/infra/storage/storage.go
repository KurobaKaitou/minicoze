package storage

import (
	"context"
	"io"
	"time"
)

type Storage interface {
	// PutObject 写入对象。size < 0 表示长度未知（走流式上传）
	PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) error

	// GetObject 读取对象；返回的 ReadCloser 由调用方负责关闭。
	GetObject(ctx context.Context, key string) (io.ReadCloser, error)

	// StatObject 探测对象是否存在及大小。对象不存在时返回 (0, false, nil)，
	// 而不是 error —— 调用方靠 exists 判断"要不要重新解析"。
	StatObject(ctx context.Context, key string) (size int64, exists bool, err error)

	// DeleteObject 删除单个对象；对象不存在视为成功（幂等）。
	DeleteObject(ctx context.Context, key string) error

	// DeletePrefix 删除某前缀下的全部对象（删文档 / 删知识库时清目录）。
	DeletePrefix(ctx context.Context, prefix string) error

	// PresignedGetURL 生成带签名的临时下载地址，供前端预览使用。
	PresignedGetURL(ctx context.Context, key string, expiration time.Duration) (string, error)
}
