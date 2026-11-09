package entity

type RunConfig struct {
	Repeat        int32            `json:"repeat,omitempty"`
	PassThreshold int32            `json:"pass_threshold,omitempty"`
	Retrieval     *RetrievalConfig `json:"retrieval,omitempty"`
	Cases         []*CaseConfig    `json:"cases,omitempty"`
}

type CaseConfig struct {
	CaseID   int64         `json:"case_id"`
	Weight   int16         `json:"weight,omitempty"`
	Expected *Expectation  `json:"expected,omitempty"`
	Labels   []*ChunkLabel `json:"labels,omitempty"`
	Scorers  []*Scorer     `json:"scorers,omitempty"`
}
