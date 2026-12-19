import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const esmDir = path.join(distDir, "esm");
const cjsDir = path.join(distDir, "cjs");

fs.writeFileSync(path.join(esmDir, "package.json"), '{"type":"module"}\n');
fs.writeFileSync(path.join(cjsDir, "package.json"), '{"type":"commonjs"}\n');

const modules = [
  "FastSpeedError.js",
  "FastSpeedResult.js",
  "transport.js",
  "FastSpeedClient.js",
  "FastSpeedMonitor.js",
  "index.js"
];

const entries = modules
  .map((name) => {
    const id = "./" + name;
    const source = fs.readFileSync(path.join(cjsDir, name), "utf8");
    return (
      JSON.stringify(id) +
      ": function(require, module, exports) {\n" +
      source +
      "\n}"
    );
  })
  .join(",\n");

const bundle = `(function(root, factory) {
  if (typeof define === "function" && define.amd) {
    define([], factory);
  } else if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.FastSpeedKit = factory();
  }
})(typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : this, function() {
  var modules = {
${entries}
  };
  var cache = {};
  function requireModule(id) {
    if (Object.prototype.hasOwnProperty.call(cache, id)) {
      return cache[id].exports;
    }
    var fn = modules[id];
    if (!fn) {
      throw new Error("Module not found: " + id);
    }
    var mod = { exports: {} };
    cache[id] = mod;
    fn(requireModule, mod, mod.exports);
    return mod.exports;
  }
  return requireModule("./index.js");
});
`;

fs.writeFileSync(path.join(distDir, "fastspeedkit.umd.js"), bundle, "utf8");
