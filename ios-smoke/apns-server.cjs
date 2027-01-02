const h2 = require("node:http2"), crypto = require("node:crypto"), fs = require("node:fs");
const pub = crypto.createPublicKey(fs.readFileSync(__dirname + "/key.p8"));
const serve = (port, name) => h2.createServer().on("stream", (st, h) => { let b = ""; st.on("data", (c) => (b += c)); st.on("end", () => {
  const [x, y, z] = h.authorization.replace("bearer ", "").split(".");
  const valid = crypto.verify("sha256", Buffer.from(x + "." + y), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(z, "base64url"));
  const tok = h[":path"].split("/").pop();
  let status = 200, reason;
  if (!valid) [status, reason] = [403, "InvalidProviderToken"];
  else if (tok.startsWith("dead")) [status, reason] = [400, "BadDeviceToken"];
  else if (name === "prod") [status, reason] = [400, "BadDeviceToken"];
  console.log(name, status, h["apns-topic"], h["apns-collapse-id"], h["apns-push-type"], b);
  st.respond({ ":status": status }); st.end(reason ? JSON.stringify({ reason }) : undefined); }); }).listen(port);
serve(7001, "prod"); serve(7002, "sandbox");
