package minio

import (
	"context"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/infra/storage"
	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

const defaultBucket = "minicoze"

func New() (storage.Storage, error) {
	endpoint := os.Getenv("MINIO_ENDPOINT")
	if endpoint == "" {
		return nil, fmt.Errorf("env variable MINIO_ENDPOINT is not set")
	}
	accessKey := os.Getenv("MINIO_ROOT_USER")
	secretKey := os.Getenv("MINIO_ROOT_PASSWORD")
	if accessKey == "" || secretKey == "" {
		return nil, fmt.Errorf("env variable MINIO_ROOT_USER / MINIO_ROOT_PASSWORD is not set")
	}
	client, err := minio.New(endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(accessKey, secretKey, ""),
		Secure: envkey.GetBoolD("MINIO_USE_SSL", false),
	})
	if err != nil {
		return nil, fmt.Errorf("create minio client failed, err=%w", err)
	}
	impl := &storageImpl{
		client: client,
		bucket: envkey.GetStringD("MINIO_BUCKET", defaultBucket),
	}
	// 启动时确保 bucket 存在（fail fast：连不上直接让后端起不来，而不是等第一次上传才发现）
	if err = impl.ensureBucket(context.Background()); err != nil {
		return nil, err
	}
	return impl, nil
}

type storageImpl struct {
	client *minio.Client
	bucket string
}

func (s *storageImpl) ensureBucket(ctx context.Context) error {
	exists, err := s.client.BucketExists(ctx, s.bucket)
	if err != nil {
		return fmt.Errorf("check bucket %q failed, err=%w", s.bucket, err)
	}
	if !exists {
		if err := s.client.MakeBucket(ctx, s.bucket, minio.MakeBucketOptions{}); err != nil {
			return fmt.Errorf("create bucket %q failed, err=%w", s.bucket, err)
		}
	}
	return nil
}

func (s *storageImpl) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) error {
	if _, err := s.client.PutObject(ctx, s.bucket, key, r, size, minio.PutObjectOptions{ContentType: contentType}); err != nil {
		return fmt.Errorf("put object %q failed, err=%w", s.bucket, err)
	}
	return nil
}

func (s *storageImpl) GetObject(ctx context.Context, key string) (io.ReadCloser, error) {
	object, err := s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, fmt.Errorf("get object [%q][%q] failed, err=%w", s.bucket, key, err)
	}
	return object, nil
}

func (s *storageImpl) StatObject(ctx context.Context, key string) (size int64, exists bool, err error) {
	info, err := s.client.StatObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		resp := minio.ToErrorResponse(err)
		if resp.Code == "NoSuchBucket" {
			return 0, false, fmt.Errorf("bucket [%q] does not exist", s.bucket)
		}
		if resp.StatusCode == 404 || resp.Code == "NoSuchKey" {
			return 0, false, nil
		}
		return 0, false, fmt.Errorf("stat object [%q][%q] failed, err=%w", s.bucket, key, err)
	}
	return info.Size, true, nil
}

func (s *storageImpl) DeleteObject(ctx context.Context, key string) error {
	if err := s.client.RemoveObject(ctx, s.bucket, key, minio.RemoveObjectOptions{}); err != nil {
		return fmt.Errorf("delete object [%q][%q] failed, err=%w", s.bucket, key, err)
	}
	return nil
}

func (s *storageImpl) DeletePrefix(ctx context.Context, prefix string) error {
	objectCh := s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{
		Prefix:    prefix,
		Recursive: true,
	})
	var firstErr error
	for e := range s.client.RemoveObjects(ctx, s.bucket, objectCh, minio.RemoveObjectsOptions{}) {
		if e.Err != nil {
			firstErr = e.Err
		}
	}
	if firstErr != nil {
		return fmt.Errorf("delete prefix [%q][%q] failed,err=%w", s.bucket, prefix, firstErr)
	}
	return nil
}

func (s *storageImpl) PresignedGetURL(ctx context.Context, key string, expiration time.Duration) (string, error) {
	u, err := s.client.PresignedGetObject(ctx, s.bucket, key, expiration, nil)
	if err != nil {
		return "", fmt.Errorf("presign object [%q][%q] failed, err=%w", s.bucket, key, err)
	}
	return u.String(), nil
}
