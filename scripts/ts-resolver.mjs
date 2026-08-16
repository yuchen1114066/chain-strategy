// Node ESM 解析 hook — 讓 node 直接跑專案裡的 .ts
//
// 為什麼需要？
//   專案原始碼用的是 bundler 風格的無副檔名 import（"./sheet-grid"），
//   Next.js / TypeScript 認得，但 Node 原生 ESM 規定要寫完整檔名。
//   為了「跑測試」而去改一整個模組的 import 寫法並不合理，
//   所以補一支解析 hook：相對路徑找不到時，依序試 .ts / .tsx / /index.ts。
//
// Node 22 內建 TypeScript 型別剝離，因此不需要 ts-node / tsx / vitest —— 零額外依賴。

import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const CANDIDATE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

export async function resolve(specifier, context, nextResolve) {
  const isRelative = specifier.startsWith("./") || specifier.startsWith("../");
  const hasExtension = /\.[cm]?[jt]sx?$/.test(specifier);

  if (isRelative && !hasExtension && context.parentURL) {
    const base = new URL(specifier, context.parentURL);
    for (const suffix of CANDIDATE_SUFFIXES) {
      const candidate = new URL(base.href + suffix);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
  }

  // 支援 tsconfig 的 "@/*" -> "src/*" 別名
  if (specifier.startsWith("@/")) {
    const projectRoot = new URL("../", import.meta.url);
    const base = new URL(`src/${specifier.slice(2)}`, projectRoot);
    for (const suffix of ["", ...CANDIDATE_SUFFIXES]) {
      const candidate = new URL(base.href + suffix);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
  }

  return nextResolve(specifier, context);
}

export { pathToFileURL };
