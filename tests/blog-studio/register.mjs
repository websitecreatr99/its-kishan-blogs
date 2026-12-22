// Lets plain Node resolve the extensionless relative imports that Next.js allows
// (e.g. `import { x } from "./config"`) so the studio modules can be unit-tested
// with the built-in `node --test` runner, without adding a test framework.
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (err) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?js$/.test(specifier)) {
      return next(specifier + ".js", context);
    }
    if (err?.code === "ERR_UNSUPPORTED_DIR_IMPORT" || err?.code === "ERR_MODULE_NOT_FOUND") {
      try { return await next(specifier + "/index.js", context); } catch {}
    }
    throw err;
  }
}`)
);
