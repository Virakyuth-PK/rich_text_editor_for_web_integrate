# The upload contract

`flush(html, uploadUrl)` posts each pending picture to `uploadUrl`. Any backend can answer it.

## Request

`POST {uploadUrl}` with `multipart/form-data`, one field named `file`, sent with `credentials: "same-origin"` (so a sign-in cookie goes along).

## Response (JSON)

Success:

```json
{ "code": 200, "state": "SUCCESS", "url": "/files/preview?token=...", "title": "photo.png", "original": "photo.png", "type": ".png", "size": 12345 }
```

`url` is what goes into the text. Everything else is for information.

Failure (any HTTP status; the editor reads `code` and `state`):

```json
{ "code": 400, "state": "Only jpg, png, webp or gif pictures are allowed." }
```

`state` is shown to the person.

## What the server must do

1. **Check who may upload** (sign-in, permission).
2. **Only pictures:** `image/jpeg`, `image/png`, `image/webp`, `image/gif`, up to 20 MB.
3. **Check the file signature** (the first bytes). A script renamed to `photo.png` has the wrong bytes. The browser checks too, but only the server check counts.
4. **Store the file privately** (not in a public folder).
5. **Answer a link that stops working after a while.** A private file needs a signed, expiring link: `/files/preview?token=...`.

## Stored form

An expiring link must never be saved in the text. Before saving the HTML, turn every `.../files/preview?token=XYZ` into `/files/{id}/preview` (no secret, never expires). When the HTML is shown again (an edit form, an API), turn `/files/{id}/preview` into a fresh token link. The `aspnet` and `nodejs` branches each have this conversion (`StoredFileHtml`, `storedHtml.js`).

## Clean the HTML

Remove `script`, `style`, `iframe`, `object`, `embed`, `form`, `link`, `meta`, event attributes (`onclick=...`) and `javascript:`, `vbscript:`, `data:`, `blob:` addresses before saving. The editor writes only simple tags and `style` attributes.
