using System.Text.RegularExpressions;
using MAM.SuperAppCustomer.Services.Common.Exceptions;

namespace MAM.SuperAppCustomer.Services.Files;

/// <summary>
/// Files inside stored HTML (a help article answer). A file is private, so a link to it holds a token that stops working after a while.
/// A token must never be stored. The stored form of a link is <c>/files/{id}/preview</c>: it never expires and holds no secret.
/// <see cref="ToStored"/> turns the token links the editor made into the stored form before the text is saved.
/// <see cref="Expand"/> turns the stored form into fresh token links when the text is shown (the portal editor, the mobile API).
/// </summary>
public static partial class StoredFileHtml
{
    public static string StoredUrl(int fileId) => $"/files/{fileId}/preview";

    // src="...", href="...", poster="..." of any element, with double or single quotes.
    [GeneratedRegex(@"\b(?<name>src|href|poster)\s*=\s*(?<quote>[""'])(?<url>[^""']*)\k<quote>", RegexOptions.IgnoreCase)]
    private static partial Regex Attribute();

    // A preview address of any host: .../files/preview?token=XYZ
    [GeneratedRegex(@"(?:^|/)files/preview\?(?:[^#]*?&(?:amp;)?)?token=(?<token>[^&#]+)", RegexOptions.IgnoreCase)]
    private static partial Regex TokenLink();

    [GeneratedRegex(@"^/files/(?<id>\d+)/preview$")]
    private static partial Regex StoredLink();

    /// <summary>Replaces every token link to a stored file by its stored form. A link whose token cannot be read is left as it is.</summary>
    public static string ToStored(string? html, IFilePreviewSigner signer)
    {
        ArgumentNullException.ThrowIfNull(signer);
        if (string.IsNullOrEmpty(html)) return html ?? "";
        return Attribute().Replace(html, match =>
        {
            var link = TokenLink().Match(match.Groups["url"].Value);
            if (!link.Success || FileIdOf(Uri.UnescapeDataString(link.Groups["token"].Value), signer) is not { } id) return match.Value;
            var quote = match.Groups["quote"].Value;
            return $"{match.Groups["name"].Value}={quote}{StoredUrl(id)}{quote}";
        });
    }

    /// <summary>Replaces every stored link by <paramref name="linkFor"/>(file id), for example a fresh token link.</summary>
    public static string Expand(string? html, Func<int, string> linkFor)
    {
        ArgumentNullException.ThrowIfNull(linkFor);
        if (string.IsNullOrEmpty(html)) return html ?? "";
        return Attribute().Replace(html, match =>
        {
            var stored = StoredLink().Match(match.Groups["url"].Value);
            if (!stored.Success) return match.Value;
            var quote = match.Groups["quote"].Value;
            return $"{match.Groups["name"].Value}={quote}{linkFor(int.Parse(stored.Groups["id"].Value))}{quote}";
        });
    }

    // The file id of a token. An expired token is renewed first, which only works for a genuine token that is not too old.
    private static int? FileIdOf(string token, IFilePreviewSigner signer)
    {
        try { return signer.Verify(token); }
        catch (ForbiddenException exception) when (exception.ErrorCode == ApiErrorCodes.PreviewLinkExpired)
        {
            try { return signer.Verify(signer.Renew(token).Token); }
            catch (ForbiddenException) { return null; }
        }
        catch (ForbiddenException) { return null; }
    }
}
