using MAM.SuperAppCustomer.Services.Common.Exceptions;
using MAM.SuperAppCustomer.Services.Files;
using MAM.SuperAppCustomer.Services.Files.Dtos;
using Microsoft.AspNetCore.Mvc;

namespace MAM.SuperAppCustomer.Web.Infrastructure;

/// <summary>
/// The upload address of the rich text editor (the HtmlEditor component), for every place that uses it. The page names its place in the
/// <c>scope</c> query value (see <see cref="EditorFileScopes"/>): the scope says which permission may upload and which folder holds the file.
/// A picture goes to MinIO as a private file. The editor gets a token link, <c>/files/preview?token=</c>: it stops working after a while, so the
/// saved text keeps <c>/files/{id}/preview</c> (see <see cref="StoredFileHtml"/>) and no token is stored.
/// </summary>
public static class EditorFileEndpoints
{
    public const string Route = "/editor-files";

    /// <summary>The upload address for a scope, for the editor script.</summary>
    public static string UrlFor(string scope) => $"{Route}?scope={Uri.EscapeDataString(scope)}";

    public static WebApplication MapEditorFileEndpoints(this WebApplication app)
    {
        // The editor posts a multipart form with the file in a field. The sign-in cookie is the proof (the whole portal requires sign-in) and
        // IEditorFileService checks the permission of the scope. The cookie is SameSite=Lax, so another site cannot post here with it. The
        // editor cannot send an antiforgery token, so the check is off for this one endpoint.
        app.MapPost(Route, async (HttpRequest request, [FromQuery] string? scope, [FromServices] IEditorFileService editorFiles, [FromServices] PortalFileLinks links, CancellationToken ct) =>
        {
            try
            {
                var form = await request.ReadFormAsync(ct);
                var file = form.Files.FirstOrDefault() ?? throw new BadRequestException(ApiErrorCodes.ValidationFailed, "Choose a file.");
                if (file.Length is <= 0 or > FileUploadRules.MaxFileBytes)
                    throw new BadRequestException(ApiErrorCodes.ValidationFailed, $"The file is empty or larger than {FileUploadRules.MaxFileBytes / 1024 / 1024} MB.");

                await using var content = file.OpenReadStream();
                var stored = await editorFiles.StoreAsync(scope ?? "", new FileUploadItem(content, file.FileName, file.ContentType, file.Length), ct);
                return Results.Json(new
                {
                    code = 200, state = "SUCCESS", url = links.Url(stored.FileId), title = stored.FileName, original = file.FileName,
                    type = Path.GetExtension(stored.FileName), size = stored.SizeBytes
                });
            }
            catch (ApiException exception)
            {
                var detail = exception.Errors.Count > 0 ? string.Join(" ", exception.Errors.Values) : exception.Message;
                return Results.Json(new { code = (int)exception.StatusCode, state = detail });
            }
        }).DisableAntiforgery();

        // The editor may ask for its server settings with a GET. Its settings are in the browser, so there is nothing to send.
        app.MapGet(Route, () => Results.Json(new { code = 200, state = "SUCCESS" }));
        return app;
    }
}
