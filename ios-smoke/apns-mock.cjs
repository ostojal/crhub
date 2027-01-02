// Preusmerava Apple-ove adrese na lokalni HTTP/2 server i proverava potpis
const h2 = require("node:http2"), fs = require("node:fs"), crypto = require("node:crypto");
const real = h2.connect;
h2.connect = (url, ...a) => String(url).includes("push.apple.com") ? real(String(url).includes("sandbox") ? "http://localhost:7002" : "http://localhost:7001", ...a) : real(url, ...a);
require("node:module").syncBuiltinESMExports();
