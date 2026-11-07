package entity

type AgentVersionInfo struct {
	VersionID   int64
	AgentID     int64
	Version     string
	Name        string
	VersionDesc string
	Online      bool
	CreatedAt   int64
}
