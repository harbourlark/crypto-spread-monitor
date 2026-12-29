import { closeSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { SPREADS_CSV_HEADER, formatSpreadsCsv } from './csv.js';
import type { CrossExchangeSummary } from './types.js';

export function recordingFormat(path: string): 'csv' | 'jsonl' | undefined {
  const ext = extname(path).toLowerCase();
  if (ext === '.csv') return 'csv';
  if (ext === '.jsonl') return 'jsonl';
  return undefined;
}

export interface SpreadRecorder {
  write(summaries: readonly CrossExchangeSummary[]): void;
  close(): void;
}

/** Opens a recording for appending without truncating existing data. JSONL stores one pair per line. */
export function openRecording(path: string): SpreadRecorder {
  const format = recordingFormat(path);
  if (!format) throw new Error('Recording file must end in .csv or .jsonl.');
  const fd = openSync(path, 'a+');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error('Cannot record to ' + path + ': not a regular file.');
    let empty = stat.size === 0;
    if (!empty) {
      const last = Buffer.alloc(1);
      readSync(fd, last, 0, 1, stat.size - 1);
      if (last.toString() !== '\n') {
        throw new Error('Cannot append to ' + path + ': existing file does not end with a newline.');
      }
      if (format === 'csv') {
        const header = Buffer.alloc(Buffer.byteLength(SPREADS_CSV_HEADER) + 2);
        const count = readSync(fd, header, 0, header.length, 0);
        const start = header.subarray(0, count).toString();
        if (!start.startsWith(SPREADS_CSV_HEADER + '\n') && !start.startsWith(SPREADS_CSV_HEADER + '\r\n')) {
          throw new Error('Cannot append to ' + path + ': existing CSV header does not match.');
        }
      }
    }
    let closed = false;
    return {
      write(summaries) {
        const data = format === 'csv'
          ? formatSpreadsCsv(summaries, { header: empty })
          : summaries.map((summary) => JSON.stringify(summary)).join('\n');
        if (data.length > 0) {
          writeFileSync(fd, data + '\n');
          empty = false;
        }
      },
      close() {
        if (!closed) {
          closed = true;
          closeSync(fd);
        }
      },
    };
  } catch (err) {
    closeSync(fd);
    throw err;
  }
}
