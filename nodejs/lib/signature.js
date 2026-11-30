// The type of a picture by its first bytes (its signature). A script renamed to photo.png has the wrong bytes.
// Answers "image/jpeg", "image/png", "image/gif" or "image/webp", or null.
const starts = (bytes, values, offset = 0) => values.every((value, index) => bytes[offset + index] === value);
const ascii = (text) => [...text].map((c) => c.charCodeAt(0));

export function pictureType(bytes) {
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts(bytes, ascii("GIF87a")) || starts(bytes, ascii("GIF89a"))) return "image/gif";
  if (starts(bytes, ascii("RIFF")) && starts(bytes, ascii("WEBP"), 8)) return "image/webp";
  return null;
}

export const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const maxBytes = 20 * 1024 * 1024;
