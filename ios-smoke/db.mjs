// Lažni PostgREST za proveru: pamti redove u memoriji, zna osnovne filtere
import http from "node:http";
const now = Date.now();
const ago = (m) => new Date(now - m * 60000).toISOString();
const people = [["Milica","Jovanović","Telenor"],["Marko","Petrović","Delta d.o.o."],["Ana","Nikolić","NCR Atleos"],["Stefan","Ilić","Levi9"],["Jelena","Đorđević","Nordeus"],["Nikola","Pavlović","Endava"],["Ivana","Stanković","Infostud"],["Luka","Marić","HTEC"],["Sara","Kostić","Yettel"],["Petar","Lazić","Mikroelektronika"],["Teodora","Simić","Ubisoft"],["Vuk","Tomić","Schneider"]];
const T = {
  users: [{ id: 1, email: "test@example.com", full_name: "Test Korisnik", role: "admin", created_at: ago(99999), daily_digest: false }],
  projects: [{ id: 1, slug: "digihack", name: "DigiHack", archived: false, created_at: ago(9999) }, { id: 2, slug: "greentour", name: "GreenTour", archived: false, created_at: ago(999) }],
  contacts: people.map(([f, l, c], i) => ({ id: i + 1, first_name: f, last_name: l, company: c, email: `${i}@primer.rs`, phone: null, mobile_phone: "06012345" + i, position: "HR", category: null, categories: null, deleted_at: null, created_at: ago(i * 100), notes: null, assignments: [], contact_statuses: [], interactions: [] })),
  inbox_messages: people.map(([f, l, c], i) => ({ id: i + 1, project_id: i === 11 ? 2 : 1, from_email: `${i}@primer.rs`, from_name: `${f} ${l}`, to_email: "test@example.com", subject: "Re: Partnerstvo na DigiHack-u", snippet: "Hvala na pozivu, rado bismo čuli više detalja o saradnji.", body_text: "Poštovani,\n\nhvala na pozivu, rado bismo čuli više detalja o saradnji. Kada vam odgovara sastanak?\n\nSrdačan pozdrav,\n" + f, body_html: null, kind: "reply", label: null, is_read: i > 2 && i !== 11, received_at: ago(i * 47 + 3), campaign_id: null, campaign_lead_id: null, contact_id: i + 1, user_id: 1, account_id: null, email_id: null, message_id: `<m${i}@x>`, gmail_thread_id: "t" + i, campaigns: null, projects: { archived: false } })),
  notifications: people.slice(0, 5).map(([f, l], i) => ({ id: i + 1, user_id: 1, kind: i === 3 ? "bounce" : "reply", title: `Odgovor: ${f} ${l}`, body: "Hvala na pozivu, rado bismo čuli više detalja.", href: `/inbox?m=${i + 1}`, read_at: i > 1 ? ago(1) : null, created_at: ago(i * 47 + 3), dedupe_key: "inbox:" + (i + 1) })),
  apns_devices: [], push_subscriptions: [], emails: [], tasks: [], cron_heartbeats: [{ name: "emails", last_run_at: ago(0), last_error: null }, { name: "campaigns", last_run_at: ago(0), last_error: null }],
};
const get = (r, p) => p.split(".").reduce((o, k) => o?.[k], r);
const unq = (v) => v.replace(/^"|"$/g, "");
const like = (v, p) => new RegExp("^" + p.replace(/\\(.)/g, "$1").replace(/[.+?^${}()|[\]]/g, "\\$&").replace(/[%*]/g, ".*") + "$", "i").test(v ?? "");
const test = (v, op) => {
  if (op.startsWith("not.")) return !test(v, op.slice(4));
  const [, o, a] = op.match(/^(\w+)\.(.*)$/s);
  if (o === "eq") return String(v) === a; if (o === "neq") return String(v) !== a;
  if (o === "is") return a === "null" ? v == null : String(v) === a;
  if (o === "in") return a.slice(1, -1).split(",").map(unq).includes(String(v));
  if (o === "ilike" || o === "like") return like(String(v ?? ""), a);
  if (o === "gte") return v >= a; if (o === "lte") return v <= a; if (o === "gt") return v > a; if (o === "lt") return v < a;
  return true;
};
const SKIP = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
http.createServer((q, s) => {
  let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => {
    const u = new URL(q.url, "http://x"), t = u.pathname.split("/").pop();
    if (t === "_dump") return s.end(JSON.stringify(T));
    const tab = (T[t] ??= []);
    let rows = tab.filter((r) => [...u.searchParams].every(([k, v]) => SKIP.has(k) || k === "or" || k === "and" || k.endsWith(".or") || (r[k.split(".")[0]] === undefined && !k.includes(".")) || get(r, k) === undefined || test(get(r, k), v)));
    const prefer = q.headers.prefer ?? "";
    const join = (r) => t === "apns_devices" ? { ...r, users: { role: T.users[0].role } } : r;
    if (q.method === "POST") {
      const key = u.searchParams.get("on_conflict");
      rows = [].concat(JSON.parse(b)).map((n) => { const old = key && tab.find((r) => key.split(",").every((k) => r[k] === n[k]));
        if (old) return Object.assign(old, n); const r = { id: tab.length + 1, created_at: new Date().toISOString(), ...(t === "apns_devices" && { sandbox: false }), ...n }; tab.push(r); return r; });
    } else if (q.method === "PATCH") rows.forEach((r) => Object.assign(r, JSON.parse(b)));
    else if (q.method === "DELETE") T[t] = tab.filter((r) => !rows.includes(r));
    const ord = u.searchParams.get("order")?.split(",")[0].split(".");
    if (ord) rows = [...rows].sort((a, c) => (a[ord[0]] > c[ord[0]] ? 1 : -1) * (ord[1] === "desc" ? -1 : 1));
    const total = rows.length, off = +(u.searchParams.get("offset") ?? 0), lim = +(u.searchParams.get("limit") ?? 1000);
    rows = rows.slice(off, off + lim).map(join);
    const one = (q.headers.accept ?? "").includes("vnd.pgrst.object");
    s.setHeader("content-type", "application/json"); s.setHeader("content-range", `${rows.length ? `${off}-${off + rows.length - 1}` : "*"}/${total}`);
    if (one && rows.length !== 1) { s.statusCode = 406; return s.end(JSON.stringify({ code: "PGRST116", details: `The result contains ${rows.length} rows`, message: "x", hint: null })); }
    s.end(q.method === "HEAD" ? undefined : JSON.stringify(one ? rows[0] : rows));
  });
}).listen(54321, () => console.log("db 54321"));
