// A Node.js server for the rich text editor, with no dependencies (Node 20 or newer). It shows what a backend does for the editor:
//   POST /editor-files?scope=article   the picture upload (the contract in docs/upload-contract.md)
//   GET  /files/preview?token=...      a private file, by a link that expires
//   POST /api/articles                 saves an article: cleans the HTML, turns token links into stored links
//   GET  /api/articles, /api/articles/:id   reads articles: stored links become fresh token links
// and serves the examples from the repository, so the three-language page works with a real upload and save.
//
//   cd nodejs && node server.js        then open http://localhost:3000
import { createServer } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pictureType, imageTypes, maxBytes } from "./lib/signature.js";
import { createSigner } from "./lib/signer.js";
import { toStored, expand } from "./lib/storedHtml.js";
import { clean } from "./lib/sanitize.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const uploads = path.join(here, "uploads");
const dataFile = path.join(here, "data", "articles.json");
const port = Number(process.env.PORT || 3000);

// The secret of the file links. Set FILE_SECRET to keep links valid after a restart (a token is never stored, so a restart only makes old links expire).
const signer = createSigner(process.env.FILE_SECRET || randomBytes(32).toString("hex"));

// The places that use the editor: the name given in ?scope= and the folder of its files. Add one line for each place.
const SCOPES = { article: "articles" };

// Who may upload and save. This example lets everyone in. Put your sign-in check here (a session, a bearer token) and answer false to refuse.
function authorize(_request) { return true; }

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml" };

const json = (response, status, body) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(body)); };
const readBody = async (request) => { const parts = []; for await (const part of request) parts.push(part); return Buffer.concat(parts).toString("utf8"); };

// The multipart form of an upload, read with the Request of Node (no library).
async function readForm(request) {
  const web = new Request(`http://localhost${request.url}`, { method: "POST", headers: request.headers, body: Readable.toWeb(request), duplex: "half" });
  return web.formData();
}

// ---------- the upload ----------
async function upload(request, response, url) {
  if (!authorize(request)) return json(response, 401, { code: 401, state: "Sign in first." });
  const scope = url.searchParams.get("scope") || "";
  if (!(scope in SCOPES)) return json(response, 400, { code: 400, state: `Use one of: ${Object.keys(SCOPES).join(", ")}.` });
  if (Number(request.headers["content-length"] || 0) > maxBytes + 4096) return json(response, 413, { code: 413, state: "The file is larger than 20 MB." });

  let form;
  try { form = await readForm(request); } catch { return json(response, 400, { code: 400, state: "Choose a file." }); }
  const file = [...form.values()].find((value) => typeof value !== "string");
  if (!file || file.size === 0 || file.size > maxBytes) return json(response, 400, { code: 400, state: "The file is empty or larger than 20 MB." });

  // Pictures only: the declared type must be one of four, and the first bytes must be that same picture type.
  const type = String(file.type || "").toLowerCase();
  if (!imageTypes.includes(type)) return json(response, 400, { code: 400, state: "Only jpg, png, webp or gif pictures are allowed." });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const real = pictureType(bytes);
  if (real !== type) return json(response, 400, { code: 400, state: `This is not a real ${type.slice(6).toUpperCase()} picture. Its content does not match its type.` });

  // A private file: outside any public folder, found only by its id, shown only through a link that expires.
  const id = randomUUID();
  const folder = path.join(uploads, SCOPES[scope]);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, id), bytes);
  await writeFile(path.join(folder, `${id}.json`), JSON.stringify({ name: file.name, type, scope, size: bytes.length }));
  json(response, 200, { code: 200, state: "SUCCESS", url: signer.link(id), title: file.name, original: file.name, type: path.extname(file.name), size: bytes.length });
}

// ---------- a private file ----------
async function preview(response, url) {
  const id = signer.verify(url.searchParams.get("token"));
  if (!id || !/^[\w-]+$/.test(id)) { response.writeHead(403); return response.end("The link is not valid or it has expired."); }
  for (const folder of Object.values(SCOPES)) {
    const file = path.join(uploads, folder, id);
    try {
      const meta = JSON.parse(await readFile(`${file}.json`, "utf8"));
      response.writeHead(200, { "Content-Type": meta.type, "Content-Length": meta.size, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300" });
      return createReadStream(file).pipe(response);
    } catch { /* not in this folder */ }
  }
  response.writeHead(404); response.end("Not found.");
}

// ---------- the articles ----------
async function readArticles() { try { return JSON.parse(await readFile(dataFile, "utf8")); } catch { return []; } }
const show = (article) => ({ ...article, body: Object.fromEntries(Object.entries(article.body).map(([lang, html]) => [lang, expand(html, signer)])) });

async function articles(request, response, url) {
  const parts = url.pathname.split("/").filter(Boolean); // ["api", "articles", id?]
  if (request.method === "GET" && parts.length === 2) return json(response, 200, (await readArticles()).map(({ id, title }) => ({ id, title })));
  if (request.method === "GET" && parts.length === 3) {
    const found = (await readArticles()).find((article) => article.id === parts[2]);
    return found ? json(response, 200, show(found)) : json(response, 404, { error: "Not found." });
  }
  if (request.method === "POST" && parts.length === 2) {
    if (!authorize(request)) return json(response, 401, { error: "Sign in first." });
    let input;
    try { input = JSON.parse(await readBody(request)); } catch { return json(response, 400, { error: "Send JSON." }); }
    const body = {};
    for (const [lang, html] of Object.entries(input.body || {})) if (["en", "km", "zh"].includes(lang) && typeof html === "string" && html.trim()) body[lang] = toStored(clean(html), signer);
    if (!body.en) return json(response, 400, { error: "The English text is required." });
    const all = await readArticles();
    const article = { id: randomUUID(), title: input.title || null, body };
    all.push(article);
    await mkdir(path.dirname(dataFile), { recursive: true });
    await writeFile(dataFile, JSON.stringify(all, null, 2));
    return json(response, 200, { saved: true, stored: article, shown: show(article) });
  }
  json(response, 405, { error: "Not allowed." });
}

// ---------- the examples and the editor files ----------
async function serve(response, pathname) {
  if (pathname === "/") { response.writeHead(302, { Location: "/examples/i18n-tabs/" }); return response.end(); }
  // The page asks its server addresses from config.js: here they are real.
  if (pathname === "/examples/i18n-tabs/config.js") {
    response.writeHead(200, { "Content-Type": types[".js"] });
    return response.end(`window.RTE_CONFIG = { uploadUrl: "/editor-files?scope=article", saveUrl: "/api/articles" };`);
  }
  if (!/^\/(src|examples)\//.test(pathname)) { response.writeHead(404); return response.end("Not found."); }
  let file = path.join(root, decodeURIComponent(pathname));
  if (!file.startsWith(root + path.sep)) { response.writeHead(403); return response.end(); }
  try { if ((await stat(file)).isDirectory()) file = path.join(file, "index.html"); await stat(file); }
  catch { response.writeHead(404); return response.end("Not found."); }
  response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
  createReadStream(file).pipe(response);
}

createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  try {
    if (url.pathname === "/editor-files" && request.method === "POST") return await upload(request, response, url);
    if (url.pathname === "/editor-files" && request.method === "GET") return json(response, 200, { code: 200, state: "SUCCESS" });
    if (url.pathname === "/files/preview" && request.method === "GET") return await preview(response, url);
    if (url.pathname.startsWith("/api/articles")) return await articles(request, response, url);
    if (request.method === "GET") return await serve(response, url.pathname);
    response.writeHead(405); response.end();
  } catch (error) {
    console.error(error);
    if (!response.headersSent) json(response, 500, { code: 500, state: "The server failed." });
  }
}).listen(port, () => console.log(`Rich text editor example: http://localhost:${port}`));
