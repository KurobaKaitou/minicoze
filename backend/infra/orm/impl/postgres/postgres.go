package postgres

import (
	"fmt"
	"os"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func New() (*gorm.DB, error) {
	dsn := os.Getenv("POSTGRES_DSN")
	db, err := gorm.Open(postgres.Open(dsn))
	if err != nil {
		return nil, fmt.Errorf("postgres open, err: %w", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		logs.Errorf("InitDB.db.DB() fail, err:%v", err)
		return nil, err
	}
	// 连接池配置
	sqlDB.SetMaxIdleConns(envkey.GetIntD("POSTGRES_MAX_IDLE_CONNS", 0))
	sqlDB.SetMaxOpenConns(envkey.GetIntD("POSTGRES_MAX_OPEN_CONNS", 0))
	sqlDB.SetConnMaxLifetime(time.Duration(envkey.GetIntD("POSTGRES_CONN_MAX_LIFETIME", 3600)) * time.Second)
	sqlDB.SetConnMaxIdleTime(time.Duration(envkey.GetIntD("POSTGRES_CONN_MAX_IDLE_TIME", 600)) * time.Second)
	return db, nil
}
