// Test collector. Every package runs it from its own directory:
//   node --import tsx --test ../../scripts/run-tests.ts
// It imports every `*.test.ts` file under `./src` of the current package, so
// the `node:test` cases of the whole package run in one test process.
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

async function collectTestFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTestFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      files.push(fullPath);
    }
  }

  return files.sort();
}

const root = resolve("src");
const testFiles = await collectTestFiles(root);

for (const file of testFiles) {
  await import(pathToFileURL(file).href);
}
