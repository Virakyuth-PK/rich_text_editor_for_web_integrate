using MAM.SuperAppCustomer.Services.Files.Dtos;

namespace MAM.SuperAppCustomer.Services.Files;

/// <summary>
/// The pictures of the rich text editor (the HtmlEditor of the portal). A picture goes to the private storage when the person saves the text,
/// and the editor gets a token link back. Each place that uses the editor is a scope (see <see cref="EditorFileScopes"/>): the scope says which
/// permission may upload and which storage folder holds the files.
/// </summary>
public interface IEditorFileService
{
    /// <summary>
    /// Stores one picture (jpg, png, webp or gif) for the scope. The first bytes of the file must be the picture type it says. Needs the write permission of the scope.
    /// </summary>
    Task<StoredFileDto> StoreAsync(string scope, FileUploadItem file, CancellationToken ct = default);
}
