# Rich text editor for the web

A light rich text editor that works on any web page, in any framework. It is plain JavaScript and CSS (no library) on top of `contenteditable`.

- Toolbar: undo and redo, block type, font, size, bold, italic, underline, strikethrough, code, link, text and highlight colour, clear formatting, lists, picture, alignment.
- Type `/` for a menu (headings, lists, quote, picture, divider).
- Tooltips with the shortcut for the system (`⌘` on Mac, `Ctrl` on Windows and Linux).
- Pictures are chosen from the computer, checked (type and file signature), shown at once and **uploaded only when you save**. Click a picture to resize it.
- **Copy keeps the pictures** and their size.
- A helper for a text in three languages (English, Khmer, Chinese): tabs, a picture shared by all, **Translate with Google** into the open tab (selected text or all), Copy.

## Branches

| Branch | What it has |
|---|---|
| `main` | The framework-neutral core: `src/` (the editor), `examples/` (plain page, three-language page), `docs/`. Start here. |
| `aspnet` | `main` plus an ASP.NET Core / Blazor integration in `aspnet/`: Razor components, upload endpoint, services, samples. |
| `nodejs` | `main` plus a Node.js server in `nodejs/` (no dependencies): upload endpoint, private files, expiring links, an article API, and the examples running against it. |
| `all` | Everything: `main`, `aspnet` and `nodejs` together. |

Use another framework (React, Vue, Angular, Svelte, Laravel, Django, ...)? Take `main`: call `appHtmlEditor.create` from a mount hook and write the upload endpoint to the contract in `docs/upload-contract.md`. The `nodejs` and `aspnet` branches are two working examples of that endpoint.

## Try it

Open `examples/plain/index.html` or `examples/i18n-tabs/index.html` in a browser. No server is needed.

## Documents

- [`docs/usage.md`](docs/usage.md): the API, the host object, the save pattern, the look.
- [`docs/upload-contract.md`](docs/upload-contract.md): what a backend must answer and check.

## Layout

```
src/html-editor.js        the editor
src/html-editor.css       its look (CSS variables, light and dark friendly)
src/google-translate.js   the Translate with Google button for the three-language helper
examples/plain/           one editor on a plain page
examples/i18n-tabs/       three languages in plain JavaScript (config.js sets the server addresses)
docs/                     usage and the upload contract
```

## Limits

Built on `document.execCommand`, which is deprecated but works in all current browsers. No tables, no HTML source view, no full screen. Copying pictures needs `ClipboardItem`.
