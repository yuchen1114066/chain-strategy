// 註冊 TypeScript 解析 hook。
// 用法：node --import ./scripts/register-ts.mjs <entry.ts>
import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("./ts-resolver.mjs", pathToFileURL(import.meta.filename));
