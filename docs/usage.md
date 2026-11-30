# Using the editor

The editor is two files and works on any page, in any framework.

```html
<link rel="stylesheet" href="src/html-editor.css">
<div id="holder" class="app-html-editor"></div>
<script src="src/html-editor.js"></script>
<script>
  appHtmlEditor.create("holder", host, "<p>Start text</p>", 300);
</script>
```

## The host

The page that owns the editor passes a *host*: a plain object the editor tells about changes.

```js
const host = {
  onChange(html) { /* the text changed: keep html in your state */ },
  onPicture(url, name) { /* optional: a picture was chosen (a blob: address and the file name) */ }
};
```

(Blazor passes a `DotNetObjectReference` instead. The editor calls `invokeMethodAsync("OnChanged", html)` and `invokeMethodAsync("OnPictureAdded", url, name)` on it.)

## API: `window.appHtmlEditor`

| Call | What it does |
|---|---|
| `create(holderId, host, html, height)` | Builds an editor inside the element with that id. `height` is the writing area in pixels. |
| `destroy(holderId)` | Removes the editor and its floating parts. Call it when the element goes away, or before `create` on the same element. |
| `copy(holderId)` | Copies the text as rich text and plain text. Pictures are copied as pictures (data in the HTML, and a PNG when the text is only one picture) at the size they have in the editor. Returns `Promise<boolean>`. |
| `hasPending(html)` | `true` when the html holds a picture that is not uploaded yet (a `blob:` address). |
| `flush(html, uploadUrl)` | Uploads the pending pictures, once each, to `uploadUrl`, and returns `Promise<{ html, error }>`. `html` has the links the server answered. On an error the html is unchanged and the pictures stay for another try. |
| `discard()` | Forgets the pictures that were not saved. Call it on Cancel, and when the page is left. |
| `selected(language)` | The text last selected in an editor whose holder has `data-lang="language"`. Used by Translate with Google. |

`load()` exists only so older code that waited for a script to load still works: it resolves at once.

## The save pattern

1. The person writes. Pictures are shown from the browser (`blob:`), nothing is uploaded.
2. **Save:** `for each text: if (hasPending(html)) html = (await flush(html, uploadUrl)).html`, then send the texts to your server.
3. **Cancel or leave:** `discard()`.

So a picture reaches the storage only when the text is saved.

## Several languages

`examples/i18n-tabs/index.html` shows a text in English, Khmer and Chinese with plain JavaScript: tabs, one editor under them, a picture chosen in one language added to the others (uploaded once), Translate with Google, and Copy.

- **Translate with Google** (`src/google-translate.js`, `appTranslate(link)`): the link holds `data-to` (the Google code of the open tab: `km`, `zh-CN`) and `data-text` (the English text). The script uses the English text selected in the editor if there is one, else all of it. A text longer than 1500 characters is copied to the clipboard and Google opens empty.
- Give the holder `data-lang="en"` (and so on) so `selected("en")` knows which editor the selection belongs to.

## Look

`src/html-editor.css` uses CSS variables with fallbacks. Override them on `.app-rte` and `.app-rte-pop` (the floating tooltip, palette, link box and slash menu), for example:

```css
.app-rte, .app-rte-pop { --rte-brand: #0b7285; --rte-brand-soft: rgba(11,114,133,.12); }
```

Variables: `--rte-bg`, `--rte-text`, `--rte-muted`, `--rte-line`, `--rte-border`, `--rte-soft`, `--rte-brand`, `--rte-brand-soft`.

## Limits

- It is built on `contenteditable` and `document.execCommand`. `execCommand` is deprecated, but it works in all current browsers. A library such as Lexical or Tiptap would replace it.
- Copying pictures needs `ClipboardItem`. Older browsers copy the text only.
- No tables, no HTML source view and no full screen.
