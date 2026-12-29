function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** Extract a readable SDK error without including request options or response headers. */
export function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null) {
    const body: unknown = Reflect.get(error, 'body');
    if (typeof body === 'object' && body !== null) {
      for (const key of ['msg', 'message', 'err_msg', 'err-msg', 'error_details', 'error']) {
        const value: unknown = Reflect.get(body, key);
        const text = nonEmpty(value);
        if (text) return text;
        if (Array.isArray(value)) {
          const messages = value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
          if (messages.length > 0) return messages.join('; ');
        }
      }
    }
    for (const key of ['message', 'msg', 'retMsg', 'err_msg', 'err-msg', 'error']) {
      const text = nonEmpty(Reflect.get(error, key));
      if (text) return text;
    }
    const code: unknown = Reflect.get(error, 'code');
    if (typeof code === 'string' || typeof code === 'number') {
      return 'Exchange request failed with code ' + String(code);
    }
    return 'Unknown exchange error';
  }
  return String(error);
}
