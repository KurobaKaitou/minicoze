/**
 * 通用 SSE 客户端：POST + ReadableStream 解析（对话/试运行共用）。
 * 每收到一个事件回调 onEvent(event, data)；data 为 JSON（解析失败时是原始字符串）。
 * 传入 signal 可中途取消（组件卸载/切换目标时 abort，连接与解析随之终止）。
 */
export async function streamSSE(
  url: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`请求失败（HTTP ${res.status}）`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (raw: string) => {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    const dataStr = dataLines.join('\n');
    try {
      onEvent(event, JSON.parse(dataStr));
    } catch {
      onEvent(event, dataStr);
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // 行尾归一：SSE 规范允许服务端用 \r\n\r\n 分帧（Java/Node 实现常见），
    // 只认 \n\n 的话会一直攒不到完整帧，表现为「流一直不触发事件」。
    buffer = buffer.replace(/\r\n/g, '\n');
    let sep = buffer.indexOf('\n\n');
    while (sep >= 0) {
      dispatch(buffer.slice(0, sep));
      buffer = buffer.slice(sep + 2);
      sep = buffer.indexOf('\n\n');
    }
  }
  // flush：最后一个 chunk 可能把多字节字符截断，必须收尾解码
  buffer += decoder.decode();
  buffer = buffer.replace(/\r\n/g, '\n');
  if (buffer.trim()) dispatch(buffer);
}
