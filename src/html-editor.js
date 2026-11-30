// The rich text editor of the portal: a light editor built on the editing of the browser (contenteditable). No other script is needed.
// It has a toolbar (undo, redo, block type, font, size, bold, italic, underline, strikethrough, code, link, colours, picture, lists, alignment),
// a "/" menu, picture resizing, tooltips, and a footer with the words and characters.
//
// Pictures are NOT uploaded while the person writes. A chosen file is shown in the editor from the computer of the person
// (a blob: address) and kept here. flush() uploads the files, once, when the person saves, and puts the private token links in the text.
// Only pictures are taken, and the first bytes of a file must be the picture type it says (the server checks the same again).
// discard() drops them when the person cancels. So nothing reaches the storage unless the article is saved.
window.appHtmlEditor = (function () {
    var files = {};    // blob address -> File, for the files chosen and not saved yet
    var uploaded = {}; // blob address -> private token link, for the files already uploaded in this save. One picture in three languages is uploaded once.
    var editors = {};  // holder id -> editor
    var dataCache = {};  // picture address (blob: or a link of this site) -> data: address, so a copy of a picture can carry the picture itself
    var seeking = {};    // picture address -> true while its data is being read
    var selections = {}; // language -> the text last selected in the editor of that language (see I18nHtmlField, Translate with Google)

    var imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    var maxBytes = 20 * 1024 * 1024;
    var SIZES = [10, 13, 16, 18, 24, 32, 48]; // the sizes of the - and + buttons (the default is the third)

    var COLORS = {
        foreColor: ["#1f1f1f", "#8c8c8c", "#dc2626", "#ea580c", "#d97706", "#16a34a", "#0891b2", "#2563eb", "#7c3aed", "#db2777"],
        hiliteColor: ["#fde68a", "#fed7aa", "#fecaca", "#bbf7d0", "#a5f3fc", "#bfdbfe", "#ddd6fe", "#fbcfe8", "#e5e7eb", "#fef08a"]
    };

    function esc(text) { return String(text).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

    // The key that goes with the shortcuts: Command on Mac, Ctrl on the other systems.
    function isMac() {
        var platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent;
        return /Mac|iPhone|iPad/.test(platform);
    }

    // The page that owns the editor is told of a change and of a chosen picture. In Blazor it is a DotNetObjectReference (invokeMethodAsync). In any other
    // page it is a plain object with onChange(html) and onPicture(url, name).
    function notify(ed, name, first, second) {
        var host = ed.dotnet;
        if (!host) return;
        if (typeof host.invokeMethodAsync === "function") { if (name === "OnChanged") host.invokeMethodAsync(name, first); else host.invokeMethodAsync(name, first, second); }
        else if (name === "OnChanged" && typeof host.onChange === "function") host.onChange(first);
        else if (name === "OnPictureAdded" && typeof host.onPicture === "function") host.onPicture(first, second);
    }

    // ---------- pictures ----------

    // Opens the file chooser of the browser. Resolves with the chosen files, or an empty list.
    function choose(accept, multiple) {
        return new Promise(function (resolve) {
            var input = document.createElement("input");
            input.type = "file";
            input.accept = accept;
            input.multiple = multiple;
            input.style.display = "none";
            input.onchange = function () { resolve(Array.prototype.slice.call(input.files)); input.remove(); };
            input.oncancel = function () { resolve([]); input.remove(); };
            document.body.appendChild(input);
            input.click();
        });
    }

    function startsWith(bytes, values, offset) {
        offset = offset || 0;
        return values.every(function (value, index) { return bytes[offset + index] === value; });
    }

    function ascii(text) { return text.split("").map(function (c) { return c.charCodeAt(0); }); }

    // Answers the picture type found in the first bytes of the file (its signature): image/jpeg, image/png, image/gif or image/webp, or null.
    // A script renamed to photo.png has the wrong bytes.
    async function pictureType(file) {
        var bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        if (startsWith(bytes, [0xFF, 0xD8, 0xFF])) return "image/jpeg";
        if (startsWith(bytes, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return "image/png";
        if (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a"))) return "image/gif";
        if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
        return null;
    }

    function keep(file) {
        var url = URL.createObjectURL(file);
        files[url] = file;
        return url;
    }

    // ---------- copying pictures ----------
    // A picture in the text is a blob: address or a private link of this site. Pasted in a mail or a document, such an address shows nothing.
    // So a copy carries the picture itself (a data: address) and its size. The data is read ahead, because the copy event cannot wait.

    function readData(src) {
        if (dataCache[src]) return Promise.resolve(dataCache[src]);
        return fetch(src, { credentials: "same-origin" }).then(function (r) { return r.blob(); }).then(function (blob) {
            return new Promise(function (resolve, reject) {
                var reader = new FileReader();
                reader.onload = function () { dataCache[src] = reader.result; resolve(reader.result); };
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
        });
    }

    function cacheImages(ed) {
        Array.prototype.forEach.call(ed.body.querySelectorAll("img"), function (img) {
            var src = img.getAttribute("src");
            if (!src || dataCache[src] || seeking[src]) return;
            seeking[src] = true;
            readData(src).catch(function () { }).then(function () { delete seeking[src]; });
        });
    }

    // The same text for a copy: every picture has its data and the size it has on the screen.
    function copyable(ed, root, live) {
        var shown = Array.prototype.slice.call(live.querySelectorAll("img"));
        Array.prototype.forEach.call(root.querySelectorAll("img"), function (img, i) {
            var src = img.getAttribute("src"), size = (shown[i] || img).getBoundingClientRect();
            if (dataCache[src]) img.setAttribute("src", dataCache[src]);
            if (size.width) { img.setAttribute("width", Math.round(size.width)); img.setAttribute("height", Math.round(size.height)); }
            img.removeAttribute("style");
        });
        return root;
    }

    // A PNG of one picture, at its size on the screen, for programs that take a picture from the clipboard.
    function pngOf(dataUrl, width, height) {
        return new Promise(function (resolve) {
            var image = new Image();
            image.onload = function () {
                var canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(width || image.naturalWidth));
                canvas.height = Math.max(1, Math.round(height || image.naturalHeight));
                canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
                canvas.toBlob(function (blob) { resolve(blob); }, "image/png");
            };
            image.onerror = function () { resolve(null); };
            image.src = dataUrl;
        });
    }

    async function insertPicture(ed) {
        var chosen = await choose(imageTypes.join(","), true);
        for (var i = 0; i < chosen.length; i++) {
            var file = chosen[i];
            if (file.size > maxBytes) { say(ed, file.name + " is larger than 20 MB.", true); continue; }
            // The declared type must say a picture, and the bytes must be that same picture type.
            var real = await pictureType(file);
            if (!real || imageTypes.indexOf(file.type) < 0 || real !== file.type) {
                say(ed, file.name + " is not a real jpg, png, webp or gif picture.", true);
                continue;
            }
            var url = keep(file);
            focusEditor(ed);
            document.execCommand("insertImage", false, url);
            Array.prototype.forEach.call(ed.body.querySelectorAll("img"), function (img) { if (img.getAttribute("src") === url) img.setAttribute("alt", file.name); });
            changed(ed);
            // The same picture goes into the text of the other languages too.
            notify(ed, "OnPictureAdded", url, file.name);
        }
    }

    // ---------- the editor ----------

    var icon = {
        undo: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.5h6.8a3.7 3.7 0 0 1 0 7.4H6"/><path d="M5.3 3.5 2.5 6.5l2.8 3"/></svg>',
        redo: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 6.5H6.7a3.7 3.7 0 0 0 0 7.4H10"/><path d="M10.7 3.5l2.8 3-2.8 3"/></svg>',
        link: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6.8 9.2a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2L8 3.8"/><path d="M9.2 6.8a3 3 0 0 0-4.2 0L2.8 9a3 3 0 0 0 4.2 4.2L8 12.2"/></svg>',
        picture: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2"/><circle cx="5.4" cy="6.4" r="1.2"/><path d="M2.4 12 6.2 8.6l2.6 2.4 2-1.8 3 2.8"/></svg>',
        bullets: '<svg width="16" height="14" viewBox="0 0 16 14" fill="currentColor"><circle cx="2" cy="2.5" r="1.3"/><circle cx="2" cy="7" r="1.3"/><circle cx="2" cy="11.5" r="1.3"/><rect x="6" y="1.8" width="9" height="1.5" rx=".7"/><rect x="6" y="6.3" width="9" height="1.5" rx=".7"/><rect x="6" y="10.8" width="9" height="1.5" rx=".7"/></svg>',
        numbers: '<svg width="16" height="14" viewBox="0 0 16 14" fill="currentColor"><text x="0" y="4" font-size="5" font-family="sans-serif">1</text><text x="0" y="9" font-size="5" font-family="sans-serif">2</text><text x="0" y="14" font-size="5" font-family="sans-serif">3</text><rect x="6" y="1.8" width="9" height="1.5" rx=".7"/><rect x="6" y="6.3" width="9" height="1.5" rx=".7"/><rect x="6" y="10.8" width="9" height="1.5" rx=".7"/></svg>'
    };

    function align(kind) {
        var lines = { l: [[1, 15], [1, 10], [1, 15], [1, 10]], c: [[1, 15], [4, 12], [1, 15], [4, 12]], r: [[1, 15], [6, 15], [1, 15], [6, 15]], j: [[1, 15], [1, 15], [1, 15], [1, 15]] }[kind];
        return '<svg width="16" height="14" viewBox="0 0 16 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">' +
            lines.map(function (p, i) { return '<line x1="' + p[0] + '" y1="' + (1 + i * 4) + '" x2="' + p[1] + '" y2="' + (1 + i * 4) + '"/>'; }).join("") + "</svg>";
    }

    var sep = '<span class="rte-sep"></span>';

    function toolbarHtml() {
        return '<button type="button" data-cmd="undo" data-tip="Undo">' + icon.undo + '</button>' +
            '<button type="button" data-cmd="redo" data-tip="Redo">' + icon.redo + '</button>' + sep +
            '<select data-block data-tip="Block type"><option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="blockquote">Quote</option></select>' + sep +
            '<select data-font data-tip="Font"><option value="">Default</option><option value="Arial">Arial</option><option value="Georgia">Georgia</option><option value="Courier New">Courier</option><option value="Verdana">Verdana</option></select>' + sep +
            '<button type="button" data-size="-1" data-tip="Smaller">−</button><span class="rte-fs" data-fs>16</span><button type="button" data-size="1" data-tip="Larger">+</button>' + sep +
            '<button type="button" data-cmd="bold" data-tip="Bold"><b>B</b></button>' +
            '<button type="button" data-cmd="italic" data-tip="Italic"><i>I</i></button>' +
            '<button type="button" data-cmd="underline" data-tip="Underline"><u>U</u></button>' +
            '<button type="button" data-cmd="strikeThrough" data-tip="Strikethrough"><s>S</s></button>' +
            '<button type="button" data-cmd="code" data-tip="Code">&lt;/&gt;</button>' +
            '<button type="button" data-link data-tip="Link">' + icon.link + '</button>' + sep +
            '<button type="button" data-pop="foreColor" data-tip="Text colour"><span class="rte-color">A<i style="background:#dc2626"></i></span></button>' +
            '<button type="button" data-pop="hiliteColor" data-tip="Highlight colour"><span class="rte-color">▨<i style="background:#fde68a"></i></span></button>' +
            '<button type="button" data-cmd="removeFormat" data-tip="Clear formatting">Aa</button>' + sep +
            '<button type="button" data-cmd="insertUnorderedList" data-tip="Bulleted list">' + icon.bullets + '</button>' +
            '<button type="button" data-cmd="insertOrderedList" data-tip="Numbered list">' + icon.numbers + '</button>' + sep +
            '<button type="button" data-picture data-tip="Picture">' + icon.picture + '</button>' + sep +
            '<button type="button" data-cmd="justifyLeft" data-tip="Align left">' + align("l") + '</button>' +
            '<button type="button" data-cmd="justifyCenter" data-tip="Align centre">' + align("c") + '</button>' +
            '<button type="button" data-cmd="justifyRight" data-tip="Align right">' + align("r") + '</button>' +
            '<button type="button" data-cmd="justifyFull" data-tip="Justify">' + align("j") + '</button>';
    }

    var segmenter = window.Intl && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;

    function countWords(text) {
        if (!text.trim()) return 0;
        if (segmenter) { var n = 0; for (var part of segmenter.segment(text)) if (part.isWordLike) n++; return n; }
        return text.trim().split(/\s+/).length;
    }

    function isEmpty(body) { return body.textContent.trim() === "" && !body.querySelector("img,hr,video"); }

    function getContent(ed) { return isEmpty(ed.body) ? "" : ed.body.innerHTML; }

    // Tells the page the text changed, and updates the footer.
    function changed(ed) {
        var text = ed.body.textContent.trim(), words = countWords(text);
        ed.body.classList.toggle("is-empty", isEmpty(ed.body));
        ed.root.querySelector("[data-words]").textContent = words + (words === 1 ? " word" : " words");
        ed.root.querySelector("[data-chars]").textContent = text.length;
        placeBox(ed);
        cacheImages(ed);
        var now = getContent(ed);
        if (now === ed.last) return;
        ed.last = now;
        notify(ed, "OnChanged", now);
    }

    function say(ed, message, bad) {
        var el = ed.root.querySelector("[data-status]");
        el.textContent = message;
        el.classList.toggle("rte-bad", !!bad);
        clearTimeout(ed.statusTimer);
        ed.statusTimer = setTimeout(function () { el.textContent = ""; }, 4000);
    }

    function owner(node) {
        var el = node && (node.nodeType === 1 ? node : node.parentElement);
        if (!el) return null;
        for (var id in editors) if (editors[id].body.contains(el)) return editors[id];
        return null;
    }

    function listItem(ed) {
        var node = getSelection().anchorNode, el = node && (node.nodeType === 1 ? node : node.parentElement), li = el && el.closest && el.closest("li");
        return li && ed.body.contains(li) ? li : null;
    }

    // Leave a bullet or numbered list. The browser does not turn a list item into a paragraph with formatBlock, so the list is toggled off first.
    function leaveList(ed) {
        var li;
        while ((li = listItem(ed))) document.execCommand(li.parentElement.tagName === "OL" ? "insertOrderedList" : "insertUnorderedList");
    }

    function focusEditor(ed) {
        var s = getSelection();
        if (!ed.body.contains(s.anchorNode)) {
            ed.body.focus();
            if (ed.range) { s.removeAllRanges(); s.addRange(ed.range); }
        }
    }

    // Colours, alignment and font names are written as styles (a span with style). Bold, italic and underline are tags.
    var styled = { foreColor: 1, hiliteColor: 1, fontName: 1, justifyLeft: 1, justifyCenter: 1, justifyRight: 1, justifyFull: 1 };

    function run(ed, cmd, value) {
        focusEditor(ed);
        document.execCommand("styleWithCSS", false, !!styled[cmd]);
        if (cmd === "code") {
            var text = getSelection().toString();
            if (text) document.execCommand("insertHTML", false, "<code>" + esc(text) + "</code>");
        } else if (cmd === "formatBlock") {
            leaveList(ed);
            document.execCommand("formatBlock", false, "<" + value + ">");
        } else if (cmd === "fontName" && !value) {
            document.execCommand("removeFormat");
        } else if (cmd === "fontSize") {
            // The browser only knows seven sizes. Write size 7, then turn it into an exact pixel size.
            document.execCommand("fontSize", false, "7");
            Array.prototype.forEach.call(ed.body.querySelectorAll('font[size="7"]'), function (font) {
                var span = document.createElement("span");
                span.style.fontSize = SIZES[ed.size - 1] + "px";
                while (font.firstChild) span.appendChild(font.firstChild);
                font.replaceWith(span);
            });
        } else document.execCommand(cmd, false, value || null);
        changed(ed);
        state(ed);
    }

    function state(ed) {
        ["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList", "justifyLeft", "justifyCenter", "justifyRight", "justifyFull"].forEach(function (cmd) {
            var button = ed.bar.querySelector('[data-cmd="' + cmd + '"]');
            if (button) button.classList.toggle("on", document.queryCommandState(cmd));
        });
        var block = (document.queryCommandValue("formatBlock") || "").toLowerCase().replace(/[<>]/g, "");
        ed.bar.querySelector("[data-block]").value = ["h1", "h2", "h3", "blockquote"].indexOf(block) >= 0 ? block : "p";
    }

    function selectionInfo(ed) {
        var s = getSelection(), info = ed.root.querySelector("[data-sel]"), words = ed.root.querySelector("[data-words]");
        if (s.rangeCount && !s.isCollapsed && ed.body.contains(s.anchorNode)) {
            info.textContent = s.toString().length + " selected";
            info.hidden = false;
            words.hidden = true;
        } else {
            info.hidden = true;
            words.hidden = false;
        }
    }

    // ---------- tooltips (one for the page) ----------

    var tip = null, tipTimer = null;

    function tipText(el) {
        var name = el.getAttribute("data-tip"), mac = isMac(), keys = null;
        if (name === "Undo") keys = [mac ? "⌘" : "Ctrl", "Z"];
        else if (name === "Redo") keys = mac ? ["⇧", "⌘", "Z"] : ["Ctrl", "Y"];
        else if (name === "Bold") keys = [mac ? "⌘" : "Ctrl", "B"];
        else if (name === "Italic") keys = [mac ? "⌘" : "Ctrl", "I"];
        else if (name === "Underline") keys = [mac ? "⌘" : "Ctrl", "U"];
        return esc(name) + (keys ? '<span class="rte-keys">' + keys.map(function (k) { return "<kbd>" + esc(k) + "</kbd>"; }).join("") + "</span>" : "");
    }

    function showTip(el) {
        clearTimeout(tipTimer);
        tipTimer = setTimeout(function () {
            tip.innerHTML = tipText(el);
            tip.hidden = false;
            var r = el.getBoundingClientRect(), w = tip.offsetWidth;
            tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + "px";
            tip.style.top = (r.bottom + 8) + "px";
        }, 300);
    }

    function hideTip() { clearTimeout(tipTimer); if (tip) tip.hidden = true; }

    // ---------- colour palette and link box (one each for the page) ----------

    var pal = null, palFor = null, link = null, linkFor = null;

    function closePalette() { if (pal) pal.hidden = true; palFor = null; }
    function closeLink() { if (link) link.hidden = true; linkFor = null; }

    function openPalette(ed, button) {
        if (!pal.hidden && palFor && palFor.button === button) { closePalette(); return; }
        hideTip(); closeLink();
        var cmd = button.getAttribute("data-pop");
        palFor = { ed: ed, button: button, cmd: cmd };
        pal.innerHTML = '<div class="rte-grid">' + COLORS[cmd].map(function (c) { return '<button type="button" class="rte-swatch" data-c="' + c + '" style="background:' + c + '" aria-label="' + c + '"></button>'; }).join("") + "</div>" +
            '<button type="button" class="rte-none" data-c="' + (cmd === "hiliteColor" ? "transparent" : "#1f1f1f") + '">' + (cmd === "hiliteColor" ? "No highlight" : "Default colour") + "</button>" +
            '<label class="rte-custom">Custom <input type="color" value="' + (cmd === "hiliteColor" ? "#fde68a" : "#2563eb") + '"></label>';
        var r = button.getBoundingClientRect();
        pal.hidden = false;
        pal.style.left = Math.max(8, Math.min(r.left, innerWidth - pal.offsetWidth - 8)) + "px";
        pal.style.top = (r.bottom + 8) + "px";
    }

    function applyColor(color) {
        if (!palFor) return;
        run(palFor.ed, palFor.cmd, color);
        var mark = palFor.button.querySelector("i");
        if (mark) mark.style.background = color === "transparent" ? "" : color;
    }

    // Only web, mail and phone addresses become links. Anything else (javascript:) is not accepted.
    function cleanLink(text) {
        text = (text || "").trim();
        if (!text) return null;
        if (/^(https?:|mailto:|tel:)/i.test(text)) return text;
        if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return null;
        return "https://" + text;
    }

    function openLink(ed, button) {
        if (!link.hidden && linkFor && linkFor.button === button) { closeLink(); return; }
        hideTip(); closePalette();
        var s = getSelection(), node = s.anchorNode, el = node && (node.nodeType === 1 ? node : node.parentElement), anchor = el && el.closest && el.closest("a");
        linkFor = { ed: ed, button: button, range: ed.range ? ed.range.cloneRange() : null };
        link.innerHTML = '<input type="text" placeholder="https://example.com" aria-label="Link address" value="' + esc(anchor ? anchor.getAttribute("href") || "" : "") + '">' +
            '<button type="button" class="rte-apply" data-link-apply>Apply</button>' + (anchor ? '<button type="button" class="rte-none" data-link-remove>Remove</button>' : "");
        var r = button.getBoundingClientRect();
        link.hidden = false;
        link.style.left = Math.max(8, Math.min(r.left, innerWidth - link.offsetWidth - 8)) + "px";
        link.style.top = (r.bottom + 8) + "px";
        link.querySelector("input").focus();
    }

    function applyLink(remove) {
        if (!linkFor) return;
        var ed = linkFor.ed, url = cleanLink(link.querySelector("input").value);
        ed.body.focus();
        if (linkFor.range) { var s = getSelection(); s.removeAllRanges(); s.addRange(linkFor.range); }
        if (remove) document.execCommand("unlink");
        else if (url) {
            if (getSelection().isCollapsed) document.execCommand("insertHTML", false, '<a href="' + esc(url) + '">' + esc(url) + "</a>");
            else document.execCommand("createLink", false, url);
        } else { say(ed, "Write a web address that starts with http, https, mailto or tel.", true); return; }
        closeLink();
        changed(ed);
    }

    // ---------- the "/" menu (one for the page) ----------

    var menu = null, slash = { on: false, index: 0, items: [], ed: null };

    var SLASH = [
        { name: "Text", mark: "≡", run: function (ed) { leaveList(ed); document.execCommand("formatBlock", false, "<p>"); } },
        { name: "Heading 1", mark: "H1", run: function (ed) { leaveList(ed); document.execCommand("formatBlock", false, "<h1>"); } },
        { name: "Heading 2", mark: "H2", run: function (ed) { leaveList(ed); document.execCommand("formatBlock", false, "<h2>"); } },
        { name: "Heading 3", mark: "H3", run: function (ed) { leaveList(ed); document.execCommand("formatBlock", false, "<h3>"); } },
        { name: "Bulleted List", mark: "☰", run: function () { document.execCommand("insertUnorderedList"); } },
        { name: "Numbered List", mark: "1.", run: function () { document.execCommand("insertOrderedList"); } },
        { name: "Quote", mark: "❝", run: function (ed) { leaveList(ed); document.execCommand("formatBlock", false, "<blockquote>"); } },
        { name: "Picture", mark: "▣", run: function (ed) { setTimeout(function () { insertPicture(ed); }, 0); } },
        { name: "Divider", mark: "—", run: function () { document.execCommand("insertHorizontalRule"); } }
    ];

    function slashInfo() {
        var s = getSelection();
        if (!s.rangeCount || !s.isCollapsed) return null;
        var r = s.getRangeAt(0), node = r.startContainer;
        if (node.nodeType !== 3) return null;
        var m = node.textContent.slice(0, r.startOffset).match(/(^|\s)\/([A-Za-z0-9 ]{0,14})$/);
        return m ? { node: node, end: r.startOffset, start: r.startOffset - m[2].length - 1, query: m[2] } : null;
    }

    function closeSlash() { slash.on = false; if (menu) menu.hidden = true; }

    function drawSlash() {
        menu.innerHTML = slash.items.map(function (item, i) { return '<div class="rte-item' + (i === slash.index ? " on" : "") + '" data-i="' + i + '"><i>' + item.mark + "</i>" + item.name + "</div>"; }).join("");
        var on = menu.querySelector(".on");
        if (on) on.scrollIntoView({ block: "nearest" });
    }

    function updateSlash(ed) {
        var info = slashInfo();
        if (!info) { closeSlash(); return; }
        slash.items = SLASH.filter(function (item) { return item.name.toLowerCase().indexOf(info.query.toLowerCase()) >= 0; });
        if (!slash.items.length) { closeSlash(); return; }
        slash.on = true; slash.ed = ed; slash.index = Math.min(slash.index, slash.items.length - 1);
        var rect = getSelection().getRangeAt(0).cloneRange().getClientRects()[0] || ed.body.getBoundingClientRect();
        menu.hidden = false;
        menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - 270)) + "px";
        menu.style.top = Math.min(rect.bottom + 6, innerHeight - 280) + "px";
        drawSlash();
    }

    function pickSlash(i) {
        var item = slash.items[i], info = slashInfo(), ed = slash.ed;
        if (!item || !ed) return;
        if (info) {
            var r = document.createRange();
            r.setStart(info.node, info.start); r.setEnd(info.node, info.end); r.deleteContents();
            var s = getSelection(); s.removeAllRanges(); s.addRange(r);
        }
        closeSlash();
        item.run(ed);
        changed(ed);
        state(ed);
    }

    // ---------- picture resizing ----------

    function placeBox(ed) {
        if (!ed.pic || !ed.body.contains(ed.pic)) { ed.pic = null; ed.box.hidden = true; return; }
        var a = ed.pic.getBoundingClientRect(), b = ed.root.getBoundingClientRect();
        ed.box.style.left = (a.left - b.left - ed.root.clientLeft) + "px";
        ed.box.style.top = (a.top - b.top - ed.root.clientTop) + "px";
        ed.box.style.width = a.width + "px";
        ed.box.style.height = a.height + "px";
        ed.box.querySelector("b").textContent = Math.round(a.width) + " × " + Math.round(a.height) + " px";
        ed.box.hidden = false;
    }

    // ---------- page-wide parts: made once ----------

    var ready = false;

    function setupPage() {
        if (ready) return;
        ready = true;
        tip = document.createElement("div"); tip.className = "app-rte-pop rte-tip"; tip.hidden = true; document.body.appendChild(tip);
        pal = document.createElement("div"); pal.className = "app-rte-pop rte-palette"; pal.hidden = true; document.body.appendChild(pal);
        link = document.createElement("div"); link.className = "app-rte-pop rte-linkbox"; link.hidden = true; document.body.appendChild(link);
        menu = document.createElement("div"); menu.className = "app-rte-pop rte-slash"; menu.hidden = true; document.body.appendChild(menu);

        pal.addEventListener("mousedown", function (e) { if (!e.target.closest("input")) e.preventDefault(); });
        pal.addEventListener("click", function (e) { var c = e.target.closest("[data-c]"); if (c) { applyColor(c.getAttribute("data-c")); closePalette(); } });
        pal.addEventListener("input", function (e) { if (e.target.type === "color") applyColor(e.target.value); });

        link.addEventListener("click", function (e) {
            if (e.target.closest("[data-link-apply]")) applyLink(false);
            else if (e.target.closest("[data-link-remove]")) applyLink(true);
        });
        link.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); applyLink(false); } else if (e.key === "Escape") closeLink(); });

        menu.addEventListener("mousedown", function (e) { var item = e.target.closest(".rte-item"); if (item) { e.preventDefault(); pickSlash(+item.getAttribute("data-i")); } });

        document.addEventListener("mousedown", function (e) {
            if (!pal.hidden && !e.target.closest(".rte-palette") && !e.target.closest("[data-pop]")) closePalette();
            if (!link.hidden && !e.target.closest(".rte-linkbox") && !e.target.closest("[data-link]")) closeLink();
            if (slash.on && !e.target.closest(".rte-slash")) closeSlash();
            for (var id in editors) {
                var ed = editors[id];
                if (ed.pic && e.target !== ed.pic && !e.target.closest(".rte-imgsel")) { ed.pic = null; placeBox(ed); }
            }
        });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") { hideTip(); closePalette(); closeLink(); } });
        document.addEventListener("selectionchange", function () {
            var node = getSelection().anchorNode, ed = owner(node);
            for (var id in editors) selectionInfo(editors[id]);
            // The text selected in an editor with a language is remembered, also after the editor is gone (a tab was opened). A click in the text forgets it.
            var language = ed && ed.holder.getAttribute("data-lang");
            if (language) {
                var picked = getSelection().toString().trim();
                if (picked) selections[language] = picked; else if (getSelection().isCollapsed) delete selections[language];
            }
            if (ed) { var s = getSelection(); if (s.rangeCount) ed.range = s.getRangeAt(0).cloneRange(); state(ed); }
        });
        window.addEventListener("resize", function () { for (var id in editors) placeBox(editors[id]); });
    }

    function build(holderId, dotnet, html, height) {
        var holder = document.getElementById(holderId);
        if (!holder) { console.error("[html-editor] no element", holderId); return; }
        setupPage();
        holder.innerHTML =
            '<div class="app-rte"><div class="rte-bar">' + toolbarHtml() + "</div>" +
            '<div class="rte-body" contenteditable="true" spellcheck="false" data-ph="Enter some text… type / for commands" style="height:' + height + 'px"></div>' +
            '<div class="rte-foot"><span class="rte-hint">Type <span class="rte-k">/</span> for commands</span><span class="rte-grow"></span>' +
            '<span data-status></span><span data-sel hidden></span><span data-words>0 words</span><span><b data-chars>0</b> characters</span></div>' +
            '<div class="rte-imgsel" hidden><b></b><i data-c="tl"></i><i data-c="tr"></i><i data-c="bl"></i><i data-c="br"></i></div></div>';

        var root = holder.firstChild;
        var ed = { id: holderId, holder: holder, root: root, bar: root.querySelector(".rte-bar"), body: root.querySelector(".rte-body"), box: root.querySelector(".rte-imgsel"),
            dotnet: dotnet, last: html || "", range: null, size: 3, pic: null, statusTimer: null };
        editors[holderId] = ed;

        document.execCommand("defaultParagraphSeparator", false, "p");
        ed.body.innerHTML = html && html.trim() ? html : "<p><br></p>";
        changed(ed);
        ed.last = html || "";

        ed.body.addEventListener("input", function () {
            // After everything is deleted the browser leaves the box with no paragraph. Put one back.
            if (!ed.body.firstChild || ed.body.innerHTML === "<br>") {
                ed.body.innerHTML = "<p><br></p>";
                var r = document.createRange(); r.setStart(ed.body.firstChild, 0); r.collapse(true);
                var s = getSelection(); s.removeAllRanges(); s.addRange(r);
            }
            changed(ed);
            updateSlash(ed);
        });
        ed.body.addEventListener("paste", function (e) { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text")); });
        ed.body.addEventListener("click", function (e) {
            ed.pic = e.target.tagName === "IMG" ? e.target : null;
            placeBox(ed);
            // A clicked picture is also selected, so Copy (Ctrl or Command + C) copies it.
            if (ed.pic) { var r = document.createRange(); r.selectNode(ed.pic); var s = getSelection(); s.removeAllRanges(); s.addRange(r); }
        });
        // Copy of a selection that holds a picture: the picture goes with the text, with its data and its size.
        ed.body.addEventListener("copy", function (e) {
            var s = getSelection();
            if (!s.rangeCount || s.isCollapsed) return;
            var box = document.createElement("div");
            box.appendChild(s.getRangeAt(0).cloneContents());
            if (!box.querySelector("img")) return;
            // The pictures of the selection, in the live text, to take their sizes.
            var sizes = Array.prototype.filter.call(ed.body.querySelectorAll("img"), function (img) { return s.containsNode(img, true); });
            Array.prototype.forEach.call(box.querySelectorAll("img"), function (img, i) {
                var src = img.getAttribute("src"), size = sizes[i] ? sizes[i].getBoundingClientRect() : null;
                if (dataCache[src]) img.setAttribute("src", dataCache[src]);
                if (size && size.width) { img.setAttribute("width", Math.round(size.width)); img.setAttribute("height", Math.round(size.height)); }
                img.removeAttribute("style");
            });
            e.clipboardData.setData("text/html", box.innerHTML);
            e.clipboardData.setData("text/plain", s.toString());
            e.preventDefault();
        });
        ed.body.addEventListener("scroll", function () { placeBox(ed); });
        ed.body.addEventListener("keydown", function (e) {
            if (slash.on && slash.ed === ed) {
                if (e.key === "ArrowDown") { e.preventDefault(); slash.index = (slash.index + 1) % slash.items.length; drawSlash(); return; }
                if (e.key === "ArrowUp") { e.preventDefault(); slash.index = (slash.index - 1 + slash.items.length) % slash.items.length; drawSlash(); return; }
                if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pickSlash(slash.index); return; }
                if (e.key === "Escape") { closeSlash(); return; }
            }
            if (ed.pic && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); ed.pic.remove(); ed.pic = null; placeBox(ed); changed(ed); return; }
            // Enter in an empty bullet, or Backspace at the start of any bullet, leaves the list: the text stays and becomes a normal paragraph.
            if ((e.key === "Enter" && !e.shiftKey) || e.key === "Backspace") {
                var li = listItem(ed);
                if (li && !li.querySelector("img")) {
                    var empty = li.textContent.trim() === "", s = getSelection(), atStart = false;
                    if (s.rangeCount && s.isCollapsed) {
                        var before = document.createRange(); before.setStart(li, 0); before.setEnd(s.anchorNode, s.anchorOffset);
                        atStart = before.toString() === "";
                    }
                    if ((e.key === "Enter" && empty) || (e.key === "Backspace" && atStart)) {
                        e.preventDefault(); leaveList(ed); document.execCommand("formatBlock", false, "<p>"); changed(ed); state(ed);
                    }
                }
            }
        });

        // The toolbar. A click on a button must not take the cursor out of the text, so the mouse press is stopped.
        ed.bar.addEventListener("mousedown", function (e) {
            var b = e.target.closest("button");
            hideTip();
            if (!b || e.target.closest("select")) return;
            e.preventDefault();
            if (b.hasAttribute("data-pop")) { openPalette(ed, b); return; }
            if (b.hasAttribute("data-link")) { openLink(ed, b); return; }
            if (b.hasAttribute("data-picture")) { insertPicture(ed); return; }
            if (b.hasAttribute("data-size")) {
                ed.size = Math.min(7, Math.max(1, ed.size + Number(b.getAttribute("data-size"))));
                run(ed, "fontSize");
                ed.bar.querySelector("[data-fs]").textContent = SIZES[ed.size - 1];
                return;
            }
            run(ed, b.getAttribute("data-cmd"));
        });
        ed.bar.addEventListener("change", function (e) {
            var t = e.target;
            if (t.matches("[data-block]")) run(ed, "formatBlock", t.value);
            else if (t.matches("[data-font]")) run(ed, "fontName", t.value);
        });
        ed.bar.addEventListener("mouseover", function (e) { var el = e.target.closest("[data-tip]"); if (el) showTip(el); });
        ed.bar.addEventListener("mouseout", function (e) { if (e.target.closest("[data-tip]")) hideTip(); });
        ed.bar.addEventListener("focusin", function (e) { var el = e.target.closest("[data-tip]"); if (el) showTip(el); });
        ed.bar.addEventListener("focusout", hideTip);
        ed.bar.addEventListener("scroll", function () { hideTip(); closePalette(); closeLink(); });

        // Dragging a corner of a picture changes its width. The ratio is kept.
        ed.box.addEventListener("pointerdown", function (e) {
            var handle = e.target.closest("i");
            if (!handle || !ed.pic) return;
            e.preventDefault();
            handle.setPointerCapture(e.pointerId);
            var start = ed.pic.getBoundingClientRect().width, x0 = e.clientX, left = handle.getAttribute("data-c").indexOf("l") >= 0, max = ed.body.clientWidth - 40;
            function move(ev) {
                var w = Math.max(40, Math.min(max, start + (left ? x0 - ev.clientX : ev.clientX - x0)));
                ed.pic.setAttribute("width", Math.round(w));
                ed.pic.removeAttribute("height");
                ed.pic.style.removeProperty("height");
                placeBox(ed);
            }
            function up() { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); changed(ed); }
            handle.addEventListener("pointermove", move);
            handle.addEventListener("pointerup", up);
        });
    }

    return {
        // The editor needs no script to load. The upload address is given to flush() when the form is saved.
        load: function () { return Promise.resolve(); },

        // Makes an editor inside the element holderId. dotnet.OnChanged(html) is called when the text changes.
        create: build,

        destroy: function (holderId) {
            var ed = editors[holderId];
            if (ed) {
                if (palFor && palFor.ed === ed) closePalette();
                if (linkFor && linkFor.ed === ed) closeLink();
                if (slash.ed === ed) closeSlash();
                hideTip();
                delete editors[holderId];
            }
            var holder = document.getElementById(holderId);
            if (holder) holder.innerHTML = "";
        },

        // Copies the text of the editor to the clipboard, as rich text and as plain text, so it pastes well in a mail, a document or Google Translate.
        // Answers true when it worked.
        copy: async function (holderId) {
            var ed = editors[holderId];
            if (!ed) return false;
            // The text with every picture carried in it (its data and its size on the screen).
            var box = copyable(ed, ed.body.cloneNode(true), ed.body);
            var images = Array.prototype.slice.call(ed.body.querySelectorAll("img"));
            await Promise.all(images.map(function (img) { return readData(img.getAttribute("src")).catch(function () { }); }));
            box = copyable(ed, ed.body.cloneNode(true), ed.body);
            var html = isEmpty(ed.body) ? "" : box.innerHTML, plain = ed.body.innerText;
            try {
                if (window.ClipboardItem && navigator.clipboard.write) {
                    var parts = { "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) };
                    // Only a picture and nothing else: it goes as a picture too, at its size, for programs that take a picture from the clipboard.
                    if (images.length === 1 && plain.trim() === "" && dataCache[images[0].getAttribute("src")]) {
                        var size = images[0].getBoundingClientRect(), png = await pngOf(dataCache[images[0].getAttribute("src")], size.width, size.height);
                        if (png) parts["image/png"] = png;
                    }
                    await navigator.clipboard.write([new ClipboardItem(parts)]);
                } else {
                    await navigator.clipboard.writeText(plain);
                }
                return true;
            } catch (error) {
                console.warn("[html-editor] copy", error);
                return false;
            }
        },

        // The text last selected in the editor of a language (en, km, zh), or an empty text.
        selected: function (language) { return selections[language] || ""; },

        // True when the text holds a file that is not uploaded yet.
        hasPending: function (html) { return /blob:/.test(html || ""); },

        // Uploads the files of one text and answers { html, error }. html has the private token links in place of the blob addresses.
        // On a failure nothing in the text changes, and the files stay for another try.
        flush: async function (html, uploadUrl) {
            var urls = Array.from(new Set((html || "").match(/blob:[^"'\s<>)]+/g) || []));
            var done = {};
            try {
                for (var i = 0; i < urls.length; i++) {
                    if (uploaded[urls[i]]) { done[urls[i]] = uploaded[urls[i]]; continue; }
                    var file = files[urls[i]];
                    if (!file) continue;
                    var form = new FormData();
                    form.append("file", file, file.name);
                    var response = await fetch(uploadUrl, { method: "POST", body: form, credentials: "same-origin" });
                    var result = await response.json();
                    if (result.code !== 200 || !result.url) return { html: html, error: file.name + ": " + (result.state || "the upload failed.") };
                    done[urls[i]] = result.url;
                    uploaded[urls[i]] = result.url;
                }
            } catch (error) {
                return { html: html, error: "The upload failed. Check the connection and try again." };
            }
            var text = html;
            // The files stay until discard(): the same picture in the text of another language is found in uploaded, and is not sent again.
            Object.keys(done).forEach(function (url) { text = text.split(url).join(done[url]); });
            return { html: text, error: null };
        },

        // The person cancelled: forget every file that was not saved.
        discard: function () {
            selections = {};
            Object.keys(files).forEach(function (url) { URL.revokeObjectURL(url); });
            files = {};
            uploaded = {};
        }
    };
})();
