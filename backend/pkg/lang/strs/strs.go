package strs

// Truncate 截断到 n 字节并加省略号；n<=0 或已足够短时原样返回。
// 语义与旧 chat.truncateForMeta 完全一致（span meta 用，宁短勿长）。
func Truncate(s string, n int) string {
	if n <= 0 || len(s) <= n {
		return s
	}
	return s[:n] + "..."
}