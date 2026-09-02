package query

import (
	"gorm.io/gen"
	"gorm.io/gorm"
)

type Query struct {
	db *gorm.DB

	User user
}

func Use(db *gorm.DB, opts ...gen.DOOption) *Query {
	return &Query{
		db:   db,
		User: newUser(db, opts...),
	}
}
