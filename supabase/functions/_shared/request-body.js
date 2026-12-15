/** Bound actual UTF-8 bytes before parsing, including chunked request bodies. */
export class RequestBodyError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
export async function readBoundedBody(request, maxBytes = 8192) {
  if (!request.body) return '';
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, text = '', complete = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) { complete = true; return text + decoder.decode(); }
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new RequestBodyError('payload_too_large', 413);
      text += decoder.decode(value, { stream: true });
    }
  } catch (cause) {
    if (cause instanceof RequestBodyError) throw cause;
    throw new RequestBodyError('invalid_json');
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
