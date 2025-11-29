import { Buffer } from "buffer";
import process from "process";

type GlobalScope = typeof globalThis & {
  Buffer?: typeof Buffer;
  process?: typeof process;
  global?: typeof globalThis;
};

const globalScope = globalThis as GlobalScope;

if (!globalScope.Buffer) {
  globalScope.Buffer = Buffer;
}

if (!globalScope.process) {
  globalScope.process = process;
}

if (!globalScope.global) {
  globalScope.global = globalScope;
}
