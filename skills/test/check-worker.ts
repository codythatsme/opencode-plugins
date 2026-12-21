// Desktop can only send the worker to Node as source. Check the exact program
// passed to node -e, including imports of the shared request and reply types.
import path from "node:path"
import ts from "typescript"
import { program } from "../gui/bridge.ts"

const file = path.resolve(import.meta.dirname, "../gui/worker.ts")
const options: ts.CompilerOptions = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  erasableSyntaxOnly: true,
  allowImportingTsExtensions: true,
  module: ts.ModuleKind.Preserve,
  target: ts.ScriptTarget.ES2023,
  lib: ["lib.es2023.d.ts"],
  types: ["node"],
}
const host = ts.createCompilerHost(options)
const read = host.readFile
host.readFile = name => name === file ? program : read(name)
const worker = ts.createProgram([file], options, host)
const diagnostics = ts.getPreEmitDiagnostics(worker)
if (diagnostics.length) {
  console.error(ts.formatDiagnostics(diagnostics, host))
  process.exitCode = 1
}
