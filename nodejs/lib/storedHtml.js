// Files inside stored HTML. A file is private, so a link to it holds a token that stops working after a while, and a token must never be stored.
// The stored form of a link is /files/{id}/preview: it never expires and holds no secret.
//   toStored(html, signer): token links (made by the upload) become the stored form, before the text is saved.
//   expand(html, signer):   the stored form becomes a fresh token link, when the text is shown (an edit form, an API).
const attribute = /\b(src|href|poster)\s*=\s*(["'])([^"']*)\2/gi;
const tokenLink = /(?:^|\/)files\/preview\?(?:[^#]*?&(?:amp;)?)?token=([^&#]+)/i;
const storedLink = /^\/files\/([\w-]+)\/preview$/;

export const storedUrl = (id) => `/files/${id}/preview`;

export function toStored(html, signer) {
  if (!html) return html || "";
  return html.replace(attribute, (match, name, quote, url) => {
    const link = tokenLink.exec(url);
    if (!link) return match;
    const id = signer.verifyOrRenew(decodeURIComponent(link[1]));
    return id ? `${name}=${quote}${storedUrl(id)}${quote}` : match;
  });
}

export function expand(html, signer) {
  if (!html) return html || "";
  return html.replace(attribute, (match, name, quote, url) => {
    const stored = storedLink.exec(url);
    return stored ? `${name}=${quote}${signer.link(stored[1])}${quote}` : match;
  });
}
