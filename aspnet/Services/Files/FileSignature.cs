using System.Text;

namespace MAM.SuperAppCustomer.Services.Files;

/// <summary>
/// Checks the first bytes of an upload (its signature, or "magic number") against the content type the caller said. The content type and the extension come from the
/// sender and can lie: a script renamed to photo.jpg has both right and the wrong bytes. Every upload goes through <see cref="FileUploadService"/>, so this is
/// the one place for the portal and the API.
/// </summary>
public static class FileSignature
{
    /// <summary>How many bytes are read to find the signature. A PDF may have a few bytes before its header.</summary>
    public const int HeadBytes = 1024;

    /// <summary>True when the first bytes fit the content type. A content type that is not known here does not fit.</summary>
    public static bool Matches(string contentType, ReadOnlySpan<byte> head) => contentType.ToLowerInvariant() switch
    {
        "image/jpeg" => head.StartsWith(new byte[] { 0xFF, 0xD8, 0xFF }),
        "image/png" => head.StartsWith(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }),
        "image/gif" => head.StartsWith("GIF87a"u8) || head.StartsWith("GIF89a"u8),
        "image/webp" => head.Length >= 12 && head[..4].SequenceEqual("RIFF"u8) && head.Slice(8, 4).SequenceEqual("WEBP"u8),
        "application/pdf" => head.IndexOf("%PDF-"u8) >= 0,
        "image/svg+xml" => IsText(head) && Contains(head, "<svg"),
        "text/html" => IsText(head) && Contains(head, "<"),
        _ => false
    };

    /// <summary>
    /// Reads the head of <paramref name="content"/> and checks it. Returns the stream to store: the same stream put back at its start when it can seek,
    /// else a stream that gives the head again and then the rest, so no byte is lost. Returns null when the signature does not fit.
    /// </summary>
    public static async Task<Stream?> CheckAsync(Stream content, string contentType, CancellationToken ct = default)
    {
        var start = content.CanSeek ? content.Position : 0;
        var head = new byte[HeadBytes];
        var read = 0;
        while (read < head.Length)
        {
            var count = await content.ReadAsync(head.AsMemory(read), ct);
            if (count == 0) break;
            read += count;
        }

        var fits = Matches(contentType, head.AsSpan(0, read));
        if (content.CanSeek)
        {
            content.Position = start;
            return fits ? content : null;
        }
        return fits ? new ReplayStream(head.AsMemory(0, read), content) : null;
    }

    // Text has no NUL byte in its head. A binary file renamed to .html or .svg has.
    private static bool IsText(ReadOnlySpan<byte> head) => head.Length > 0 && !head.Contains((byte)0);

    private static bool Contains(ReadOnlySpan<byte> head, string text) =>
        Encoding.UTF8.GetString(head).Contains(text, StringComparison.OrdinalIgnoreCase);

    // A read-only stream: the bytes that were already read, then the rest of the original.
    private sealed class ReplayStream(ReadOnlyMemory<byte> prefix, Stream rest) : Stream
    {
        private int _position;

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

        public override int Read(byte[] buffer, int offset, int count) => Read(buffer.AsSpan(offset, count));

        public override int Read(Span<byte> buffer)
        {
            if (_position < prefix.Length)
            {
                var count = Math.Min(buffer.Length, prefix.Length - _position);
                prefix.Span.Slice(_position, count).CopyTo(buffer);
                _position += count;
                return count;
            }
            return rest.Read(buffer);
        }

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            if (_position < prefix.Length)
            {
                var count = Math.Min(buffer.Length, prefix.Length - _position);
                prefix.Slice(_position, count).CopyTo(buffer);
                _position += count;
                return ValueTask.FromResult(count);
            }
            return rest.ReadAsync(buffer, cancellationToken);
        }

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            ReadAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
