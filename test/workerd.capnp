using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [(name = "jrev", worker = (
    compatibilityDate = "2025-01-01",
    modules = [
      (name = "main.js", esModule = embed "workerd-smoke.js"),
      (name = "jrev.bin", data = embed "../data/phase-c/jrev.bin"),
      (name = "src/index.js", esModule = embed "../dist/index.js"),
      (name = "src/core/chome-parser.js", esModule = embed "../dist/core/chome-parser.js"),
      (name = "src/core/crc32.js", esModule = embed "../dist/core/crc32.js"),
      (name = "src/core/distance-lut.js", esModule = embed "../dist/core/distance-lut.js"),
      (name = "src/core/distance.js", esModule = embed "../dist/core/distance.js"),
      (name = "src/core/loader.js", esModule = embed "../dist/core/loader.js"),
      (name = "src/core/pref.js", esModule = embed "../dist/core/pref.js"),
      (name = "src/core/search.js", esModule = embed "../dist/core/search.js"),
      (name = "src/core/semantics.js", esModule = embed "../dist/core/semantics.js"),
    ]
  ))]
);
