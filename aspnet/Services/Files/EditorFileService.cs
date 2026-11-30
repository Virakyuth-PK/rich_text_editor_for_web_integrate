using MAM.SuperAppCustomer.Services.Common;
using MAM.SuperAppCustomer.Services.Common.Exceptions;
using MAM.SuperAppCustomer.Services.Files.Dtos;
using MAM.SuperAppCustomer.Services.Help;
using MAM.SuperAppCustomer.Services.Permissions;

namespace MAM.SuperAppCustomer.Services.Files;

/// <summary>The places that use the rich text editor. To use the editor in a new place, add a scope here.</summary>
public static class EditorFileScopes
{
    public const string Help = "help";

    /// <summary>Scope to the permission that may upload and the storage folder.</summary>
    public static readonly IReadOnlyDictionary<string, (string Permission, string Folder)> All = new Dictionary<string, (string, string)>
    {
        [Help] = (HelpPermissions.Write, "help")
    };
}

/// <inheritdoc cref="IEditorFileService"/>
public sealed class EditorFileService(IFileUploadService files, IPermissionService permissions, ICurrentUser currentUser) : IEditorFileService
{
    /// <summary>The picture types the editor takes.</summary>
    public static readonly IReadOnlyList<string> ImageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];

    public async Task<StoredFileDto> StoreAsync(string scope, FileUploadItem file, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(file);
        scope = scope?.Trim().ToLowerInvariant() ?? "";
        if (!EditorFileScopes.All.TryGetValue(scope, out var place))
            throw RequestValidation.Field(nameof(scope), $"Use one of: {string.Join(", ", EditorFileScopes.All.Keys)}.");
        await permissions.RequireAsync(currentUser.ProfileId, place.Permission, ct);

        // Pictures only. The type must be one of four, and the first bytes must be that kind of picture (a script renamed to photo.png is refused).
        var type = file.ContentType?.Trim().ToLowerInvariant();
        if (type is null || !ImageTypes.Contains(type))
            throw RequestValidation.Field("file", "Only jpg, png, webp or gif pictures are allowed.");
        var content = await FileSignature.CheckAsync(file.Content, type, ct)
            ?? throw RequestValidation.Field("file", "This is not a real " + type[6..].ToUpperInvariant() + " picture. Its content does not match its type.");

        // A private file in MinIO. The editor gets a token link back, and the stored text keeps /files/{id}/preview.
        return await files.UploadAsync(file with { Content = content }, place.Folder, ct);
    }
}
