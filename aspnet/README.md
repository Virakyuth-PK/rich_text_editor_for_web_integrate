# Rich text editor: ASP.NET Core / Blazor integration

This folder is the .NET side of the editor: two Razor components, the upload endpoint, and the services (scopes, picture checks, stored links). The editor itself is the framework-neutral core in `../src` (`html-editor.js`, `html-editor.css`, `google-translate.js`). Use it wherever a person writes formatted text. Two components wrap it:

| Component | Use for |
|---|---|
| `HtmlEditor` | One text, one language. |
| `I18nHtmlField` | A text in English, Khmer and Chinese (language tabs, one editor each). |

Both live in `MAM.SuperAppCustomer.Web/Components/Shared/`.

## Layout of this folder

```
aspnet/
  README.md                              this guide
  Web/Components/Shared/HtmlEditor.razor       one text
  Web/Components/Shared/I18nHtmlField.razor    a text in English, Khmer and Chinese
  Web/Infrastructure/EditorFileEndpoints.cs     POST /editor-files (picture upload)
  Web/wwwroot/css/i18n-field.css                the language tabs
  Services/Files/                               IEditorFileService, EditorFileService (scopes, permission, picture checks), StoredFileHtml, FileSignature
  Services/Common/HtmlSanitizer.cs              removes scripts and event handlers from the HTML
  samples/SampleArticlePage.razor               a page: Save, Cancel and leaving the page
  samples/SampleArticleService.cs               the service side: clean, store links, expand links, add a scope
```

The code is copied from a working portal, so its namespaces are `MAM.SuperAppCustomer.*`. Rename them for your project. To try the editor without any .NET, open `../examples/plain/index.html`.

## Install in a project

1. **Copy the files**: `Web/*` into the Web project, `Services/*` into the Services project (same sub-folders), and `../src/html-editor.js`, `../src/html-editor.css`, `../src/google-translate.js` into `wwwroot/js` and `wwwroot/css`. Change the namespaces `MAM.SuperAppCustomer.*` to those of the project.
2. **Link the style and the scripts** in the root component (`App.razor`):
   ```razor
   <link rel="stylesheet" href="@Assets["css/i18n-field.css"]" />
   <link rel="stylesheet" href="@Assets["css/html-editor.css"]" />
   ...
   <script src="@Assets["js/google-translate.js"]"></script>
   <script src="@Assets["js/html-editor.js"]"></script>
   ```
3. **Register the service** (Services or Data start-up): `services.AddScoped<IEditorFileService, EditorFileService>();`
4. **Map the upload endpoint** (web start-up, after authentication): `app.MapEditorFileEndpoints();`
5. **Add a scope** for each place that uses the editor (see "1. Add a scope" below).
6. **Use the component** in a page, and follow the Save and Cancel pattern: see `samples/SampleArticlePage.razor`.
7. **Store the HTML with stored links** in the service: see `samples/SampleArticleService.cs`.

What the kit needs from the host project (the names are those of this solution):

| Needs | Used by |
|---|---|
| `IFileUploadService` (stores a file in MinIO, answers the file id) | `EditorFileService` |
| `IPermissionService`, `ICurrentUser` | `EditorFileService` (the permission of the scope) |
| `IFilePreviewSigner` (private token links) and `PortalFileLinks` (web) | `StoredFileHtml`, the pages |
| Ant Design Blazor (`AntDesign`) | `HtmlEditor`, `I18nHtmlField` |
| `IMessageService` | `HtmlEditor` (the Copy message) |
| A signed-in person | `EditorFileEndpoints` has no policy of its own: `EditorFileService` checks the permission of the scope, so an anonymous call is refused. Add `.RequireAuthorization()` too if the host has no default policy. |


## For the user (portal)

### Toolbar
One line (it scrolls sideways on a narrow screen). Hover an item for its name; Undo, Redo, Bold, Italic and Underline also show the shortcut (`⌘` on Mac, `Ctrl` on Windows and Linux).

| Group | Items |
|---|---|
| History | Undo, Redo |
| Style | Block type (Normal, Heading 1–3, Quote), Font, size (− and +) |
| Text | Bold, Italic, Underline, Strikethrough, Code, Link |
| Colour | Text colour, Highlight colour (a palette and a custom colour), Clear formatting |
| Lists | Bulleted list, Numbered list |
| Insert | Picture |
| Align | Left, Centre, Right, Justify |

### The `/` menu
Type `/` in the text to open a menu: Text, Heading 1–3, Bulleted List, Numbered List, Quote, Picture, Divider. Keep typing to filter. Use the arrow keys and Enter, or click. Escape closes it.

### Writing
- Paste is plain text. Text from Word or a web page does not bring its fonts and colours.
- Enter in an empty bullet, or Backspace at the start of a bullet, leaves the list. The text stays as a normal paragraph.
- **Link** opens a small box for the address. Only `http`, `https`, `mailto` and `tel` are accepted. With text selected the text becomes the link; with nothing selected the address is inserted as the link text. Click inside a link and open the box again to change it or to remove it.
- The footer shows a hint on the left, and the words and characters on the right. While text is selected it shows how many characters are selected.

### Pictures
- **Copy keeps pictures.** Copy (the button, or Ctrl or Command + C on a selection) puts the picture itself in the clipboard, not a link: pasted in a mail or a document the picture shows, at the size it has in the editor. Click a picture to select it, then copy. When the text is only one picture, it is also copied as a PNG for programs that take a picture from the clipboard.
- **Picture** takes files from your computer only: jpg, png, webp, gif, up to 20 MB. The file content must be a real picture of that type. A renamed script is refused.
- A picture shows at once but is **not uploaded** while you write. It uploads when you press **Save** on the form. Press **Cancel** and nothing is uploaded.
- Click a picture to resize it: drag a corner. The ratio is kept, and the size shows above the picture. Delete or Backspace removes it.
- Files are private in MinIO. Every file shows in the **Files** menu under "other", with where it is used. A super admin can delete them there.

### Three languages (`I18nHtmlField`)
- Tabs: English, Khmer, Chinese. A dot shows which tabs have text. A blank language is left out.
- A picture added in one language is added at the end of the other two. It uploads once and the three texts share one file. Deleting or resizing it in one language does not change the others.
- **Translate with Google** translates into the language of the open tab: on the Khmer tab it opens Google Translate from English into Khmer, on the Chinese tab into Chinese. It is off on the English tab. Select part of the English text first to translate only that part; with nothing selected the whole English text is translated. The selection is remembered, so you can select in English, open the Khmer tab and click. Google opens in one small window that is reused. Copy the result back into the tab. A text longer than 1500 characters is copied to the clipboard instead (the text goes in the link), and Google opens empty to paste it into.
- **Copy** copies the open tab as rich text and plain text.

## For the developer

### Where it is used
- **Help articles** (`/help-articles`): the Answer of an article. An article opens on its own page: `/help-articles/new` and `/help-articles/{id}` (`Components/Pages/Help/Edit.razor`).

### 1. Add a scope
A scope says which permission may upload and which MinIO folder holds the files. In `Services/Files/EditorFileService.cs`:

```csharp
public const string News = "news";

public static readonly IReadOnlyDictionary<string, (string Permission, string Folder)> All = new Dictionary<string, (string, string)>
{
    [Help] = (HelpPermissions.Write, "help"),
    [News] = (NewsPermissions.Write, "news")
};
```

### 2. Put the component in the form

```razor
<I18nHtmlField @ref="bodyField" Label="Body" Required
               UploadScope="@EditorFileScopes.News" @bind-Value="form.BodyHtml" />
```

Single language:

```razor
<HtmlEditor @ref="editor" UploadScope="@EditorFileScopes.News" @bind-Value="text" Height="320" />
```

Parameters: `UploadScope` (required), `Height` (default 320, the height of the writing area in pixels), `Value`/`ValueChanged`. `HtmlEditor` also has `ShowCopy` (the Copy button above the editor), `Language` (en, km or zh: the editor remembers the text selected in it under that name, for Translate) and `PictureAdded`.

### 3. Save and cancel
Call `FlushAsync()` once the form is valid. It uploads the pending pictures and puts private token links in the text. It returns an error message or `null`.

```csharp
private async Task Save()
{
    var problem = await bodyField!.FlushAsync();
    if (problem is not null) { Messages.Error(problem); return; }
    await News.SaveAsync(form);
    await CloseForm();
}

private async Task CloseForm()
{
    await bodyField!.DiscardAsync();   // forget pictures that were never saved
    visible = false;
}
```

### 4. Turn token links into stored links (service layer)
A token link expires. Before the HTML is stored, convert it to `/files/{id}/preview`:

```csharp
var html = StoredFileHtml.ToStored(HtmlSanitizer.Clean(raw), signer);
```

When the HTML goes back to a client (edit form, API), expand it to fresh token links:

```csharp
StoredFileHtml.Expand(html, links)      // portal: FileLinks.Url
links.Create(id).Url                    // API
```

See `HelpService.ValidateAsync` and `HelpTopicResponse.From` for working examples.

### 5. Upload endpoint
`POST /editor-files?scope={scope}` with multipart field `file`. It checks the scope, the permission, the picture type and the file signature (`FileSignature.CheckAsync`), then stores a private file. It answers `{ code: 200, state, url, title, original, type, size }`, or `{ code, state: message }` on error. The JS client checks the signature too, but the server check is the one that counts.

### What the HTML looks like
Bold, italic and underline are tags (`b`, `i`, `u`). Colours, highlight, alignment, font name and font size are written as `style` on a `span` or a block. A resized picture has a `width` attribute. `HtmlSanitizer.Clean` removes scripts, event attributes and `javascript:`, `data:` and `blob:` addresses; it keeps `style`. The mobile app must render these styles.

### How the script works
`window.appHtmlEditor` has `load`, `create`, `destroy`, `copy`, `hasPending`, `flush` and `discard`. The Razor components call them through JS interop and receive `OnChanged` and `OnPictureAdded` calls back. The tooltip, colour palette, link box and `/` menu are made once for the page. The editor is `execCommand` based, so one browser may behave a little differently from another.

### Files in the solution
| File | Role |
|---|---|
| `Components/Shared/HtmlEditor.razor` | Single text editor. |
| `Components/Shared/I18nHtmlField.razor` | Language tabs, translate, shared pictures. |
| `Components/Pages/Help/Edit.razor` | The help article page. |
| `wwwroot/js/html-editor.js` | The editor: toolbar, `/` menu, link box, palette, picture rules and resizing, deferred upload (`flush`, `discard`), copy. |
| `wwwroot/css/html-editor.css` | Editor look (follows the portal theme through the Ant Design variables). |
| `wwwroot/js/google-translate.js` | `appTranslateAll`. |
| `Infrastructure/EditorFileEndpoints.cs` | Upload endpoint. |
| `Services/Files/EditorFileService.cs` | Scopes, permission, type and signature checks. |
| `Services/Files/StoredFileHtml.cs` | Token link to stored link and back. |

### Known limits
- Not checked in a browser yet.
- No tables, no HTML source view and no full screen (the old editor had them).
- `document.execCommand` is deprecated. It works in all current browsers, but it may be removed one day. A library such as Lexical or Tiptap would replace it.
- The server validates the form after pictures upload, so a failed save can leave unused files. They show in the Files menu "other" list and can be deleted.
