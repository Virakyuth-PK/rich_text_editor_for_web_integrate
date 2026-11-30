// SAMPLE: the service side of a page that uses the rich text editor. Copy it and change the names.
//
// What the service must do:
//   - On save:  clean the HTML (HtmlSanitizer.Clean), then turn the private token links of the pictures into stored links (StoredFileHtml.ToStored).
//               A token link expires, a stored link (/files/{id}/preview) does not.
//   - On read:  turn the stored links back into fresh token links (StoredFileHtml.Expand) before the HTML goes to a screen or an API.
//   - Scope:    add the place to EditorFileScopes (which permission may upload, which folder holds the files). See SampleScopes below.
using MAM.SuperAppCustomer.Services.Common;
using MAM.SuperAppCustomer.Services.Files;

namespace Sample;

public sealed class SampleArticleSave
{
    public Dictionary<string, string> Title { get; set; } = new();
    /// <summary>The translated rich text: language (en, km, zh) to HTML.</summary>
    public Dictionary<string, string>? BodyHtml { get; set; }
    public string? NoteHtml { get; set; }
}

public interface ISampleArticleService
{
    Task CreateAsync(SampleArticleSave request, CancellationToken ct = default);
    /// <summary>The body for the editor: stored links turned into token links the browser can load.</summary>
    Task<Dictionary<string, string>?> GetBodyForEditAsync(int id, Func<int, string> tokenLink, CancellationToken ct = default);
}

public sealed class SampleArticleService(ISampleArticleRepository repository, IFilePreviewSigner signer) : ISampleArticleService
{
    public async Task CreateAsync(SampleArticleSave request, CancellationToken ct = default)
    {
        // Clean first, then store the links. The order matters: the cleaner would remove a blob: or javascript: address.
        request.BodyHtml = request.BodyHtml?.ToDictionary(pair => pair.Key, pair => Store(pair.Value));
        request.NoteHtml = request.NoteHtml is null ? null : Store(request.NoteHtml);
        await repository.CreateAsync(request, ct);
    }

    public async Task<Dictionary<string, string>?> GetBodyForEditAsync(int id, Func<int, string> tokenLink, CancellationToken ct = default)
    {
        var body = await repository.GetBodyAsync(id, ct);
        // The editor needs a token link to show a private file. On the web portal tokenLink is PortalFileLinks.Url.
        return body?.ToDictionary(pair => pair.Key, pair => StoredFileHtml.Expand(pair.Value, tokenLink));
    }

    private string Store(string html) => StoredFileHtml.ToStored(HtmlSanitizer.Clean(html), signer);
}

// The repository is yours: it stores the dictionary (for example as jsonb) and the note.
public interface ISampleArticleRepository
{
    Task CreateAsync(SampleArticleSave request, CancellationToken ct);
    Task<Dictionary<string, string>?> GetBodyAsync(int id, CancellationToken ct);
}

// The place of the text. Add one line to EditorFileScopes.All in Services/Files/EditorFileService.cs:
//
//     public const string Article = "article";
//     ...
//     [Article] = (ArticlePermissions.Write, "articles")     // permission that may upload, MinIO folder
//
// and use the same name in the page: UploadScope="@EditorFileScopes.Article".
public static class SampleScopes
{
    public const string Article = "article";
}
