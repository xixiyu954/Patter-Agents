// Compiled into the NSIS installer and uninstaller, never loaded from the install target.
// Only paths compiled into this helper may be replaced or removed. Preview-Data is not one.
using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;

class Deploy {
    const string App = "Patter-Studio.exe", Un = "Uninstall.exe", Marker = ".xiyu-install";
    const string Id = "PatterStudio.Xiyu.x64";
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Id;
    const string Title = "Patter 淅语工作室";
    static string root, mode, source = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "payload");
    static readonly string release = Read("version");

    static string Read(string id) {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(id))
        using (var reader = new StreamReader(stream)) return reader.ReadToEnd().Trim();
    }
    static string Hash(string file) {
        using (var sha = SHA256.Create())
        using (var stream = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read))
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }
    static void Require(bool ok) {
        if (!ok) throw new InvalidOperationException();
    }
    static bool Same(string a, string b) {
        return String.Equals(a, b, StringComparison.OrdinalIgnoreCase);
    }
    // Check every existing path component (including junctions and dangling links).
    static void Check(string path) {
        for (string p = path; p != null; p = Path.GetDirectoryName(p)) {
            try { Require((File.GetAttributes(p) & FileAttributes.ReparsePoint) == 0); }
            catch (FileNotFoundException) {}
            catch (DirectoryNotFoundException) {}
        }
    }
    static string Target(string name) {
        string path = Path.GetFullPath(Path.Combine(root, name));
        Require(path.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase));
        Check(path);
        return path;
    }
    static Dictionary<string,string> Manifest(IEnumerable<string> lines) {
        return lines.Select(x => x.TrimEnd('\r')).ToDictionary(x => x.Substring(66), x => x.Substring(0,64));
    }
    static void EmptyOnly(string dir) {
        Check(dir);
        if (Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir, false);
    }
    static string[] Shortcuts() {
        string name = Title + ".lnk";
        if (mode == "isolated")
            return new string[] {Target("Desktop.lnk"), Target("StartMenu.lnk")};
        return new string[] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),name),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),name)
        };
    }
    static void Integrate(bool install, long bytes) {
        string exe = Target(App), un = "\"" + Target(Un) + "\"";
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        foreach (string link in Shortcuts()) {
            dynamic shortcut = shell.CreateShortcut(link);
            if (install && !File.Exists(link)) {
                shortcut.TargetPath = exe;
                shortcut.WorkingDirectory = root;
                shortcut.IconLocation = exe + ",0";
                shortcut.Description = Title;
                shortcut.Save();
            } else if (!install && File.Exists(link) && Same(shortcut.TargetPath,exe)
                       && shortcut.Description == Title && shortcut.Arguments == "") File.Delete(link);
        }
        if (mode == "isolated") return;
        if (!install) {
            // Never remove a registry subtree or somebody else's registration.
            using (var key = Registry.CurrentUser.OpenSubKey(Key,true)) {
                if (key == null || !Same((string)key.GetValue("InstallLocation"),root)) return;
                foreach (var item in RegistryFields(un,exe,bytes)) key.DeleteValue(item.Key,false);
                if (key.SubKeyCount != 0 || key.ValueCount != 0) return;
            }
            Registry.CurrentUser.DeleteSubKey(Key,false);
            return;
        }
        using (var key = Registry.CurrentUser.CreateSubKey(Key))
            foreach (var item in RegistryFields(un,exe,bytes)) key.SetValue(item.Key,item.Value);
    }
    static Dictionary<string,object> RegistryFields(string un,string exe,long bytes) {
        return new Dictionary<string,object> {
            {"DisplayName",Title}, {"Publisher","Patter"}, {"DisplayVersion",release},
            {"InstallLocation",root}, {"DisplayIcon","\"" + exe + "\",0"},
            {"UninstallString",un}, {"QuietUninstallString",un+" /S"},
            {"EstimatedSize",(int)((bytes+1023)/1024)}, {"NoModify",1}, {"NoRepair",1}
        };
    }
    static int Main(string[] args) {
        try {
            Require(args.Length == 3 && (args[0] == "install" || args[0] == "remove"));
            root = Path.GetFullPath(args[1]).TrimEnd('\\');
            Require(root.Length > 3 && root[1] == ':' && new DriveInfo(root.Substring(0,3)).DriveType == DriveType.Fixed);
            Check(root);
            mode = args[2];
            string test = Environment.GetEnvironmentVariable("PATTER_SETUP_TEST_ROOT");
            if (test != null) Require(Same(root,test) && (mode == "isolated" || mode == "auto"));
            using (var mutex = new System.Threading.Mutex(false,@"Local\" + Id + ".Install")) {
                if (!mutex.WaitOne(0)) return 9;
                try { Run(args[0] == "install"); }
                finally { mutex.ReleaseMutex(); }
            }
            return 0;
        } catch { return 3; }
    }
    // Explorer or a scanner can still hold a fresh executable after the application exits.
    // One deadline for the entire preflight. Never force an unlock or replace a live file.
    static void VerifyExisting(string path, string expected, System.Diagnostics.Stopwatch waiting) {
        while (true) {
            Check(path);
            try {
                using (var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.None))
                using (var sha = SHA256.Create()) {
                    Require(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant() == expected);
                }
                return;
            } catch (IOException e) {
                int code = e.HResult & 0xffff;
                if ((code != 32 && code != 33) || waiting.ElapsedMilliseconds >= 20000) throw;
                waiting.Start();
                System.Threading.Thread.Sleep(250);
                waiting.Stop();
            }
        }
    }
    static void Run(bool install) {
        var payload = Manifest(Read("payload").Split('\n'));
        var names = payload.Keys.Concat(new string[]{Un}).ToArray();
        var previous = new Dictionary<string,string>();
        var marker = Target(Marker);
        Target("Preview-Data");
        if (File.Exists(marker)) {
            string[] text = File.ReadAllLines(marker);
            Require(text.Length >= 4 && text[0] == Id && Same(text[1],root));
            if (!install) mode = text[2];
            Require(mode == text[2]);
            if (text[3] != "removed") {
                var old = new Version(text[3].Split('-')[0]);
                Require(install ? old <= new Version(release.Split('-')[0]) : text[3] == release);
                previous = Manifest(text.Skip(4));
                // Unknown historical files are never actionable. Uninstall the original
                // package before changing the layout between releases.
                Require(previous.Count == names.Length && names.All(previous.ContainsKey));
            } else Require(install);
        } else {
            Require(install && (!Directory.Exists(root) || !Directory.EnumerateFileSystemEntries(root).Any()));
        }
        Require(mode == "user" || mode == "isolated");
        if (Environment.GetEnvironmentVariable("PATTER_SETUP_TEST_ROOT") != null) Require(mode == "isolated");
        if (install && mode == "user")
            using (var key = Registry.CurrentUser.OpenSubKey(Key))
                Require(key == null || Same((string)key.GetValue("InstallLocation"),root));
        // Refuse a live install, modified binaries or collisions before any writes.
        var waiting = new System.Diagnostics.Stopwatch();
        foreach (var name in names) {
            var path = Target(name);
            Require(!Directory.Exists(path));
            if (!File.Exists(path)) continue;
            Require(previous.ContainsKey(name));
            VerifyExisting(path, previous[name], waiting);
        }
        Directory.CreateDirectory(root);
        string stage = Target(".xiyu-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        var undo = new Stack<Action>();
        var temporary = new List<string>();
        bool safeClean = true;
        try {
            var next = new Dictionary<string,string>();
            long bytes = 0;
            if (install) foreach (var name in names) {
                var file = Path.Combine(stage,"new-" + next.Count);
                temporary.Add(file);
                File.Copy(Path.Combine(source,name),file,false);
                bytes += new FileInfo(file).Length;
                string digest = Hash(file);
                if (name != Un) Require(digest == payload[name]);
                payload[name] = digest;
                next.Add(name,file);
            }
            string status = Path.Combine(stage,"new-marker");
            temporary.Add(status);
            var lines = new List<string>{Id,root,mode,install ? release : "removed"};
            if (install) lines.AddRange(payload.Select(p => p.Value + "  " + p.Key));
            File.WriteAllLines(status,lines);
            next.Add(Marker,status);
            foreach (var name in names.Concat(new string[]{Marker})) {
                string path = Target(name);
                if (File.Exists(path)) {
                    string hold = Path.Combine(stage,"old-" + undo.Count);
                    File.Move(path,hold);
                    temporary.Add(hold);
                    undo.Push(() => File.Move(hold,path));
                }
                if (next.ContainsKey(name)) {
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    File.Move(next[name],path);
                    undo.Push(() => File.Move(path,next[name]));
                }
            }
            Integrate(install,bytes);
        } catch {
            safeClean = false;
            while (undo.Count > 0) undo.Pop()();
            safeClean = true;
            throw;
        } finally {
            if (safeClean) {
                foreach (var path in temporary) { Check(path); File.Delete(path); }
                EmptyOnly(stage);
            }
        }
        if (!install) {
            foreach (var name in names) {
                string parent = Path.GetDirectoryName(Target(name));
                while (!Same(parent,root)) {
                    EmptyOnly(parent);
                    parent = Path.GetDirectoryName(parent);
                }
            }
            if (Directory.EnumerateFileSystemEntries(root).All(f => Same(f,marker))) {
                File.Delete(marker);
                EmptyOnly(root);
            }
        }
    }
}
