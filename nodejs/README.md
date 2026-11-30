# Rich text editor: Node.js server

A Node.js server with **no dependencies** (Node 20 or newer) that does what a backend must do for the editor, and serves the examples so the three-language page works with a real upload and a real save.

```
cd nodejs
node server.js        # then open http://localhost:3000
```

Pick a port with `PORT=4000`. Set `FILE_SECRET` to keep file links valid after a restart (a link's token is never stored, so a restart only makes old links expire).

## What it does

| Address | What |
|---|---|
| `POST /editor-files?scope=article` | The picture upload, to the contract in [`../docs/upload-contract.md`](../docs/upload-contract.md). Checks the scope, the declared type, and the **file signature** (first bytes). Stores a private file in `uploads/`. Answers `{ code: 200, url }` with a link that expires. |
| `GET /files/preview?token=...` | Shows a private file for a valid, not expired token. Otherwise 403. |
| `POST /api/articles` | Saves an article `{ title?, body: { en, km, zh } }`. Cleans the HTML, then turns the token links into **stored links** (`/files/{id}/preview`). English is required. |
| `GET /api/articles`, `GET /api/articles/:id` | Reads articles. Stored links become fresh token links, so the editor can show the pictures. |
| `/`, `/examples/...`, `/src/...` | The examples and the editor files from the repository. `/` opens the three-language page. |

Try it: open `http://localhost:3000`, write English, add a picture, open the Khmer tab and press Translate with Google (it opens Google Translate from English into Khmer), then Save. The right side shows the stored text: the picture is `/files/<id>/preview`, with no token.

## Files

```
server.js            the server (routes, upload, preview, articles, static files)
lib/signature.js     the picture type by its first bytes
lib/signer.js        expiring file links (HMAC), and renewing an old token when a text is saved
lib/storedHtml.js    toStored(html) and expand(html): token link <-> /files/{id}/preview
lib/sanitize.js      removes scripts, event attributes and javascript:/data:/blob: addresses
```

## Use it in your own server (Express, Fastify, Nest, ...)

The `lib/` files have no dependency on the server. Take them, and write the two routes (upload and preview) in your framework. In an Express app the upload route reads the multipart file with `multer` or `busboy`, then calls `pictureType(bytes)` and `signer.link(id)`.

## Before you use it for real

- `authorize(request)` in `server.js` lets everyone in. Put your sign-in check there.
- Files and articles are stored on disk (`uploads/`, `data/articles.json`). Use your own storage and database.
- `lib/sanitize.js` is a small clean-up. Add a full sanitizer for public pages.
- There is no upload limit per person, no virus scan and no cleaning of pictures that were uploaded and never saved.
