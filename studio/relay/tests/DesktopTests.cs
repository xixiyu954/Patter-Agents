using System;
using Relay;
internal static class DesktopTests
{
    internal static void Run() {
        if(!Desktop.Matches(@"C:\Program Files\WindowsApps\OpenAI.Codex_1\app\ChatGPT.exe","Codex")||
           !Desktop.Matches(@"C:\Programs\Antigravity\Antigravity.exe","Antigravity")||
           !Desktop.Matches(@"C:\Claude\app-1\Claude.exe","Claude Code")||
           !Desktop.Matches(@"C:\Users\Demo\AppData\Local\AnthropicClaude\app-0.9.3\claude.exe","Claude Code")||
           !Desktop.Matches(@"C:\Users\Demo\AppData\Local\AnthropicClaude\claude.exe","Claude Code")||
           Desktop.Matches(@"C:\Fake\ChatGPT.exe","Codex")||Desktop.Matches("", "Codex")||
           Desktop.Matches(@"C:\Tools\claude.exe","Claude Code"))throw new Exception("window match");
        try { Desktop.Matches("", "unknown"); throw new Exception("unknown"); } catch(InvalidOperationException){}
        Console.WriteLine("PASS desktop path matching, no external actions");
    }
}
