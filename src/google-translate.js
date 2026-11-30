// Opens Google Translate in one small window. The window is kept, so each click reuses it and never opens a second one.
// Returns false when the window opened (the link then does not also open a tab), and true when the browser blocked it (the link opens a tab).
window.appTranslatePopup = (function () {
    let popup = null;

    return function (url) {
        if (popup && !popup.closed) {
            popup.location.href = url;
            popup.focus();
            return false;
        }
        popup = window.open(url, "google-translate",
            "popup=yes,width=560,height=700,left=" + Math.max(0, screen.width - 600) + ",top=60");
        return !popup;
    };
})();


// Opens Google Translate in the one small window, from English into the language of the open tab (the link holds it: data-to).
// The text is the part of the English text that was selected in the editor, or all of the English text when nothing is selected (data-text).
// A text too long for an address is copied to the clipboard instead, and Google opens empty to paste it into.
// Returns false when the window opened (the link then does not also open a tab), and true when the browser blocked it (the link opens a tab).
window.appTranslate = function (link) {
    const to = link.getAttribute("data-to") || "km";
    const text = (window.appHtmlEditor && window.appHtmlEditor.selected("en")) || link.getAttribute("data-text") || "";
    let url = "https://translate.google.com/?sl=en&tl=" + encodeURIComponent(to) + "&op=translate";
    if (text.length > 0 && text.length <= 1500) url += "&text=" + encodeURIComponent(text);
    else if (text.length > 1500 && navigator.clipboard) navigator.clipboard.writeText(text).catch(function () { });
    return window.appTranslatePopup(url);
};
