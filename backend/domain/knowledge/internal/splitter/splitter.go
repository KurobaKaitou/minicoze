package splitter

import (
	"regexp"
	"strings"
	"unicode"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
)

const (
	defaultMaxTokens = 400
	defaultMaxLevel  = 3
	maxOverlapRatio  = 90 // 与 coze 前端一致：OVERLAP_MAX = 90

	headingPathMaxRunes = 500 // 列是 varchar(512)，留点余量
)

// Options 切片参数（Overlap 是**比例**，不是 token 数）
type Options struct {
	ChunkType       int32  // 0 Default / 1 Custom / 2 Level
	MaxTokens       int32  // 单块 token 上限
	Separator       string // ChunkType=Custom 时的切分标识
	Overlap         int32  // 重叠比例 0~90（对齐 IDL：coze 前端 OVERLAP_MAX=90）
	MaxLevel        int32  // 按标题切的最大层级 1~6
	SaveTitle       bool   // 标题链是否写进切片内容
	TrimSpace       bool   // 对应 remove_extra_spaces
	TrimURLAndEmail bool   // 对应 remove_urls_emails
}

// Chunk 一个切片（ID 由落库时回填，这里只管内容）
type Chunk struct {
	Content       string  // 落 slice.content
	HeadingPath   string  // "产品手册 > 安装 > Windows"
	ParentContent string  // 父块全文；**空表示就是自己**
	Sequence      float64 // 从 1 开始连续编号
}

// OptionsFrom 把 entity.ChunkStrategy 归一成切片参数。
//
// ⚠️ Overlap 是**比例**：换算成 token = MaxTokens × Overlap / 100
// （默认档 400 token / 15% → 实际重叠 60 token）。这是 coze 的语义，别当成 token 数用。
func OptionsFrom(cs *entity.ChunkStrategy) Options {
	if cs == nil {
		cs = entity.DefaultChunkStrategy()
	}
	return normalize(Options{
		ChunkType:       cs.ChunkType,
		MaxTokens:       cs.MaxTokens,
		Separator:       cs.Separator,
		Overlap:         cs.Overlap,
		MaxLevel:        cs.MaxLevel,
		SaveTitle:       cs.SaveTitle,
		TrimSpace:       cs.RemoveExtraSpaces,
		TrimURLAndEmail: cs.RemoveUrlsEmails,
	})
}

func normalize(opt Options) Options {
	if opt.MaxTokens <= 0 {
		opt.MaxTokens = defaultMaxTokens
	}
	if opt.MaxLevel <= 0 || opt.MaxLevel > 6 {
		opt.MaxLevel = defaultMaxLevel
	}
	if opt.Overlap < 0 {
		opt.Overlap = 0
	}
	if opt.Overlap > maxOverlapRatio {
		opt.Overlap = maxOverlapRatio
	}
	if opt.ChunkType != entity.ChunkTypeCustom {
		// ChunkType=Default(0) 与 Level(2) 走同一套：都是"按标题层级切"（我们的默认档就是这个）
		opt.ChunkType = entity.ChunkTypeLevel
	}
	return opt
}

// Split 切分入口。返回空切片表示"没有可索引的文本"，由调用方判死（status=9）。
func Split(markdown string, opt Options) []*Chunk {
	opt = normalize(opt)

	text := strings.ReplaceAll(markdown, "\r\n", "\n")
	if opt.TrimSpace {
		text = trimExtraSpaces(text)
	}
	if opt.TrimURLAndEmail {
		text = trimURLsAndEmails(text)
	}

	var sections []section
	if opt.ChunkType == entity.ChunkTypeCustom && strings.TrimSpace(opt.Separator) != "" {
		sections = splitBySeparator(text, opt.Separator)
	} else {
		sections = splitByHeading(text, int(opt.MaxLevel))
	}

	overlapTokens := int(opt.MaxTokens) * int(opt.Overlap) / 100

	chunks := make([]*Chunk, 0, len(sections))
	for i := range sections {
		chunks = append(chunks, sections[i].toChunks(opt, overlapTokens)...)
	}
	for i, c := range chunks {
		c.Sequence = float64(i + 1)
	}
	return chunks
}

// ---------------------------------------------------------------- Section

// section 一个「标题小节」= 切片的一级单元
type section struct {
	titles []string // 标题链（原始行，如 "## 安装"），由外到内；空串是跳级占位
	body   string
}

func (s *section) headingPath() string {
	parts := make([]string, 0, len(s.titles))
	for _, t := range s.titles {
		if strings.TrimSpace(t) == "" {
			continue
		}
		parts = append(parts, strings.TrimSpace(strings.TrimLeft(t, "#")))
	}
	path := strings.Join(parts, " > ")
	if runes := []rune(path); len(runes) > headingPathMaxRunes {
		path = string(runes[:headingPathMaxRunes])
	}
	return path
}

func (s *section) titleText() string {
	kept := make([]string, 0, len(s.titles))
	for _, t := range s.titles {
		if strings.TrimSpace(t) != "" {
			kept = append(kept, t)
		}
	}
	return strings.Join(kept, "\n\n")
}

func (s *section) toChunks(opt Options, overlapTokens int) []*Chunk {
	titleText := s.titleText()
	headingPath := s.headingPath()
	body := strings.TrimSpace(s.body)

	prefix := ""
	if opt.SaveTitle && titleText != "" {
		prefix = titleText + "\n\n"
	}
	full := strings.TrimSpace(prefix + body)
	if full == "" {
		return nil
	}

	if estimateTokens(full) <= int(opt.MaxTokens) {
		// 单块：parent_content 空 → 表示"父块就是自己"（DDL 注释：NULL Means Self）
		return []*Chunk{{Content: full, HeadingPath: headingPath}}
	}

	budget := int(opt.MaxTokens) - estimateTokens(prefix) // 标题链占掉的预算要扣
	if budget < 1 {
		budget = 1
	}
	atoms := collectAtoms(body, budget, separatorLadder)
	pieces := mergeAtoms(atoms, budget, overlapTokens)

	out := make([]*Chunk, 0, len(pieces))
	for _, p := range pieces {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		out = append(out, &Chunk{
			Content:       strings.TrimSpace(prefix + p),
			HeadingPath:   headingPath,
			ParentContent: full, // 小块召回、父块喂 LLM（D11 ③）
		})
	}
	return out
}

// ---------------------------------------------------------------- 分小节

var headingRE = regexp.MustCompile(`^(#{1,6})[ \t]+(.+?)\s*$`)

// splitByHeading 按 Markdown 标题切成小节。
// 层级比 maxLevel 更深的标题（比如 maxLevel=3 时的 ####）**不当作边界**，留作正文。
func splitByHeading(text string, maxLevel int) []section {
	if maxLevel < 1 {
		maxLevel = 6
	}
	if maxLevel > 6 {
		maxLevel = 6
	}

	lines := strings.Split(text, "\n")
	sections := make([]section, 0, 16)
	titles := make([]string, 0, 6) // index = level-1
	cur := section{titles: cloneTitles(titles)}
	started := false

	flush := func() {
		body := strings.TrimSpace(cur.body)
		if started || body != "" {
			cur.body = body
			sections = append(sections, cur)
		}
	}

	for _, line := range lines {
		m := headingRE.FindStringSubmatch(line)
		if m == nil || len(m[1]) > maxLevel {
			cur.body += line + "\n"
			continue
		}
		level := len(m[1])
		flush()

		// 维护标题栈：先砍掉同级及更深的，再补跳级留下的空位（## 之后直接 ####）
		if len(titles) > level-1 {
			titles = titles[:level-1]
		}
		for len(titles) < level-1 {
			titles = append(titles, "")
		}
		titles = append(titles, line)

		cur = section{titles: cloneTitles(titles)}
		started = true
	}
	flush()
	return sections
}

func splitBySeparator(text, sep string) []section {
	parts := strings.Split(text, sep)
	out := make([]section, 0, len(parts))
	for _, p := range parts {
		if strings.TrimSpace(p) == "" {
			continue
		}
		out = append(out, section{body: p})
	}
	return out
}

func cloneTitles(in []string) []string {
	out := make([]string, len(in))
	copy(out, in)
	return out
}

// ---------------------------------------------------------------- 预算内切分

// separatorLadder 分隔符阶梯：从粗到细。最后一项 "" = 按字硬切。
var separatorLadder = []string{"\n\n", "\n", "。", "！", "？", "；", "，", " ", ""}

// collectAtoms 先用最粗的分隔符拆；单段仍超预算就用更细的分隔符递归拆，
// 直到每个原子片段都 ≤ 预算（最后手段 = 按字硬切）。
func collectAtoms(text string, budget int, seps []string) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if estimateTokens(text) <= budget || len(seps) == 0 {
		return []string{text}
	}

	sep := seps[0]
	if sep == "" {
		return hardCutAtoms(text, budget)
	}

	parts := splitKeepSep(text, sep)
	if len(parts) <= 1 {
		return collectAtoms(text, budget, seps[1:]) // 这个分隔符切不开 → 换细的
	}

	atoms := make([]string, 0, len(parts))
	for _, p := range parts {
		if strings.TrimSpace(p) == "" {
			continue
		}
		if estimateTokens(p) <= budget {
			atoms = append(atoms, p)
			continue
		}
		atoms = append(atoms, collectAtoms(p, budget, seps[1:])...)
	}
	return atoms
}

// mergeAtoms 把原子片段贪心合并成不超过预算的块，块之间按 overlapTokens 做重叠。
//
// 重叠的实现：新块的开头带上「上一块的尾部 N token」——
// 所以一个块的实际大小最多是 budget + overlapTokens（这是重叠的语义，不是 bug）。
func mergeAtoms(atoms []string, budget, overlapTokens int) []string {
	out := make([]string, 0, 4)
	var cur strings.Builder
	curTokens := 0

	flush := func() {
		if curTokens > 0 {
			if s := strings.TrimSpace(cur.String()); s != "" {
				out = append(out, s)
			}
		}
		cur.Reset()
		curTokens = 0
	}

	for _, a := range atoms {
		at := estimateTokens(a)
		if curTokens > 0 && curTokens+at > budget {
			prev := cur.String()
			flush()
			if overlapTokens > 0 {
				if tail := tailTokens(prev, overlapTokens); tail != "" {
					cur.WriteString(tail)
					curTokens = estimateTokens(tail)
				}
			}
		}
		cur.WriteString(a)
		curTokens += at
	}
	flush()
	return out
}

// splitKeepSep 按 sep 切分并把分隔符留在前一段尾巴上（这样拼回来还是原文）。
func splitKeepSep(s, sep string) []string {
	parts := strings.SplitAfter(s, sep)
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// hardCutAtoms 没有分隔符可用时的最后手段：按字硬切。
func hardCutAtoms(text string, budget int) []string {
	runes := []rune(text)
	out := make([]string, 0, len(runes)/4+1)
	start, units := 0, 0
	for i, r := range runes {
		units += tokenUnit(r)
		if units >= budget*4 && i > start {
			out = append(out, string(runes[start:i+1]))
			start = i + 1
			units = 0
		}
	}
	if start < len(runes) {
		out = append(out, string(runes[start:]))
	}
	return out
}

// tailTokens 取字符串尾部的约 n 个 token（用于块间重叠）。
func tailTokens(s string, n int) string {
	if n <= 0 || s == "" {
		return ""
	}
	runes := []rune(s)
	units := 0
	for i := len(runes) - 1; i >= 0; i-- {
		units += tokenUnit(runes[i])
		if units > n*4 {
			return string(runes[i+1:])
		}
	}
	return s
}

// ---------------------------------------------------------------- token 估算

// estimateTokens 估算 token 数（中日韩 1 字 ≈ 1 token，其他字符 4 个 ≈ 1 token）。
func estimateTokens(s string) int {
	sum := 0
	for _, r := range s {
		sum += tokenUnit(r)
	}
	return (sum + 3) / 4
}

// tokenUnit 单字符的估算代价，单位是 1/4 token
func tokenUnit(r rune) int {
	switch {
	case unicode.IsSpace(r):
		return 0
	case isCJK(r):
		return 4
	default:
		return 1
	}
}

func isCJK(r rune) bool {
	return unicode.Is(unicode.Han, r) ||
		unicode.Is(unicode.Hiragana, r) ||
		unicode.Is(unicode.Katakana, r) ||
		unicode.Is(unicode.Hangul, r)
}

// ---------------------------------------------------------------- 预处理

var (
	multiBlankRE = regexp.MustCompile(`\n{3,}`)
	multiSpaceRE = regexp.MustCompile(`[ \t]{2,}`)
	urlRE        = regexp.MustCompile(`https?://\S+`)
	emailRE      = regexp.MustCompile(`[\w.+-]+@[\w-]+\.[\w.-]+`)
)

func trimExtraSpaces(s string) string {
	s = multiBlankRE.ReplaceAllString(s, "\n\n")
	return multiSpaceRE.ReplaceAllString(s, " ")
}

func trimURLsAndEmails(s string) string {
	s = urlRE.ReplaceAllString(s, "")
	return emailRE.ReplaceAllString(s, "")
}
