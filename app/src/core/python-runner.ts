import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const projectRoot = path.resolve(process.cwd(), "..");
const venvPython = path.join(projectRoot, ".venv", "bin", "python");
export const pythonBin = process.env.PYTHON_BIN ?? (fs.existsSync(venvPython) ? venvPython : "python3");

export async function runPythonScript(scriptRelPath: string, args: string[]): Promise<string> {
  const scriptPath = path.join(projectRoot, scriptRelPath);
  const { stdout } = await execFileAsync(pythonBin, [scriptPath, ...args], {
    cwd: projectRoot,
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

export function formatToolError(prefix: string, error: unknown): string {
  const err = error as { stderr?: string; message?: string };
  return `${prefix}: ${err.stderr?.trim() || err.message || String(error)}`;
}
