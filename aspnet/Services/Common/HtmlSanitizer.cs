using System.Text.RegularExpressions;

namespace MAM.SuperAppCustomer.Services.Common;

/// <summary>
/// A small clean-up for HTML written in the portal, before it is stored: it removes script-like elements, event handler
/// attributes and <c>javascript:</c> addresses. The mobile app renders the result as rich text.
/// </summary>
public static partial class HtmlSanitizer
{
    public static string Clean(string html)
    {
        if (string.IsNullOrEmpty(html)) return html;
        html = DangerousElement().Replace(html, "");
        html = DangerousTag().Replace(html, "");
        html = EventAttribute().Replace(html, "");
        html = ScriptUrl().Replace(html, "$1=\"#\"");
        return html;
    }

    [GeneratedRegex(@"<\s*(script|style|iframe|object|embed|form)\b[^>]*>.*?<\s*/\s*\1\s*>", RegexOptions.IgnoreCase | RegexOptions.Singleline)]
    private static partial Regex DangerousElement();

    [GeneratedRegex(@"<\s*/?\s*(script|style|iframe|object|embed|form|link|meta)\b[^>]*>", RegexOptions.IgnoreCase)]
    private static partial Regex DangerousTag();

    [GeneratedRegex(@"\s+on\w+\s*=\s*(""[^""]*""|'[^']*'|[^\s>]+)", RegexOptions.IgnoreCase)]
    private static partial Regex EventAttribute();

    [GeneratedRegex(@"\b(href|src)\s*=\s*(""|')?\s*(javascript|vbscript|data|blob):[^""'\s>]*(""|')?", RegexOptions.IgnoreCase)]
    private static partial Regex ScriptUrl();
}
