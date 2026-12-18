import { execFile, execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

export type PythonCommand =
  | 'reconcile'
  | 'validate_doc'
  | 'validate_extraction'
  | 'prescreen_email'
  | 'correlate_email';

export interface TelemetryCounters {
  pythonInvocations: number;
  pythonTotalMs: number;
  ocrDocumentsProcessed: number;
  ocrTotalMs: number;
  llmTotalMs: number;
  reconciliationRuns: number;
  reconciliationExceptions: number;
  validationRejections: number;
}

export const metricsStore: TelemetryCounters = {
  pythonInvocations: 0,
  pythonTotalMs: 0,
  ocrDocumentsProcessed: 0,
  ocrTotalMs: 0,
  llmTotalMs: 0,
  reconciliationRuns: 0,
  reconciliationExceptions: 0,
  validationRejections: 0,
};

export function runPythonTaskSync<T = unknown>(command: PythonCommand, payload: unknown): T {
  const started = Date.now();
  const stdout = execFileSync('python3', ['-m', 'python_engine.cli', command], {
    cwd: WORKSPACE_ROOT,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    maxBuffer: 40 * 1024 * 1024,
    timeout: 15000,
  });
  metricsStore.pythonInvocations += 1;
  metricsStore.pythonTotalMs += Date.now() - started;
  return JSON.parse(stdout) as T;
}

export function runPythonTaskAsync<T = unknown>(command: PythonCommand, payload: unknown): Promise<T> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = execFile(
      'python3',
      ['-m', 'python_engine.cli', command],
      {
        cwd: WORKSPACE_ROOT,
        maxBuffer: 40 * 1024 * 1024,
        timeout: 20000,
      },
      (err, stdout, stderr) => {
        metricsStore.pythonInvocations += 1;
        metricsStore.pythonTotalMs += Date.now() - started;
        if (err) {
          reject(new Error(`Python [${command}] error: ${stderr || err.message}`));
          return;
        }
        try {
          resolve(JSON.parse(stdout) as T);
        } catch (parseErr) {
          reject(
            new Error(
              `Invalid JSON from Python [${command}]: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
            ),
          );
        }
      },
    );
    if (child.stdin) {
      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
    }
  });
}
