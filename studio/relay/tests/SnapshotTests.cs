using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using LibGit2Sharp;

namespace Relay
{
    internal static class SnapshotTests
    {
        static void Expect(bool yes, string detail)
        {
            if (!yes) throw new Exception("Snapshot: " + detail);
        }

        static void Reject(Action action, string detail)
        {
            try { action(); }
            catch (InvalidOperationException) { return; }
            throw new Exception("Expected rejection: " + detail);
        }

        static void Write(string root, string name, string content)
        {
            string path = Path.Combine(root, name);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(path, content, new UTF8Encoding(false));
        }

        internal static void Run()
        {
            var scratch = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "relay-" + Guid.NewGuid().ToString("N")));
            try
            {
                string root = scratch.CreateSubdirectory("中文 项目").FullName;
                string branch = Snapshot.Init(root);
                Expect(Directory.Exists(Path.Combine(root, ".git")) && branch.Length > 0, "initialize a local repository");
                Expect(Snapshot.Init(root) == branch && Snapshot.Branch(root) == branch, "retain existing branch");
                Expect(Snapshot.History(root).Length == 0, "no initial history");
                string child = Directory.CreateDirectory(Path.Combine(root, "src")).FullName;
                Reject(() => Snapshot.Init(child), "nested project");
                Expect(!Directory.Exists(Path.Combine(child, ".git")), "do not create nested git directories");
                string redirect = scratch.CreateSubdirectory("redirect").FullName;
                Write(redirect, ".git", "gitdir: " + Path.Combine(root, ".git") + "\n");
                Reject(() => Snapshot.Init(redirect), "redirected .git file");
                string first = FilesAndHistory(root, branch);
                Failures(root);
                StagingAndBranches(root, branch, first);
                Fork(root, branch);
            }
            finally
            {
                // Generated test repositories contain read-only Git objects.
                foreach (FileInfo f in scratch.GetFiles("*", SearchOption.AllDirectories))
                    if (f.IsReadOnly) f.IsReadOnly = false;
                scratch.Delete(true);
            }
            Console.WriteLine("PASS snapshot history + isolation");
        }

        static string FilesAndHistory(string root, string branch)
        {
            const string doc = ".workbench/HANDOFF.md";
            const string content = "# 交接\r\n本轮变更\n书签\r\n";
            var rules = new[] { "AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "GEMINI.md",
                ".workbench/DECISIONS.md", ".workbench/MEMORY_POOL.md" };
            foreach (string name in rules) Write(root, name, "保留 " + name);
            File.WriteAllText(Path.Combine(root, doc), content, new UTF8Encoding(true));
            Write(root, ".gitignore", "*.md\n.workbench/\nignored.txt\nignored/\n");
            Write(root, "src/样例.txt", "第一版");
            string[] excluded = { "ignored.txt", "ignored/a.txt", ".workbench/LOCK.json", ".workbench/backups/old.txt",
                ".env", "src/.env.local", "src/id_rsa", "private.key", "private.pem", "credentials.json",
                "node_modules/x.js", "build/a.txt", ".ssh/config", "bin/a.dll" };
            foreach (string name in excluded) Write(root, name, "不应读取");
            var seen = new Dictionary<string, string>();
            string first = Snapshot.Save(root, "Codex", (path, text) => seen.Add(path, text));
            Expect(first.Length == 40 && seen["src/样例.txt"] == "第一版", "check the selected files");
            Expect(Snapshot.Read(root, first, doc) == content, "strip UTF-8 BOM on read, preserve line endings");
            Expect(Snapshot.Read(root, first, "src\\样例.txt") == "第一版", "read Chinese paths");
            using (var repo = new Repository(root))
            {
                var tree = repo.Lookup<Commit>(first).Tree;
                foreach (string name in rules) Expect(tree[name] != null && seen.ContainsKey(name), "missing rule " + name);
                foreach (string name in excluded) Expect(tree[name] == null && !seen.ContainsKey(name), "excluded file " + name);
                using (var s = ((Blob)tree[doc].Target).GetContentStream())
                using (var m = new MemoryStream())
                {
                    s.CopyTo(m);
                    Expect(m.ToArray().SequenceEqual(File.ReadAllBytes(Path.Combine(root, doc))), "byte-exact Markdown");
                }
                Expect(repo.Info.IsHeadUnborn && repo.Head.FriendlyName == branch, "leave unborn HEAD unchanged");
            }
            Write(root, "src/样例.txt", "第二版");
            string second = Snapshot.Save(root, "Claude", delegate { });
            string[] history = Snapshot.History(root);
            Expect(history.Length == 2 && history[0].StartsWith(second) && history[0].Contains("Claude")
                && history[1].StartsWith(first), "newest first");
            Expect(Snapshot.Read(root, first, "src/样例.txt") == "第一版"
                && Snapshot.Read(root, second, "src/样例.txt") == "第二版", "immutable history");
            Expect(Snapshot.Read(root, second, "missing.md") == "", "absent path");
            return first;
        }

        static void Failures(string root)
        {
            string[] history = Snapshot.History(root);
            string db = Path.Combine(root, ".git", "objects");
            int count = Directory.GetFiles(db, "*", SearchOption.AllDirectories).Length;
            Write(root, "a.txt", "new, not yet checked");
            Write(root, "z.txt", "reject me");
            Reject(() => Snapshot.Save(root, "Codex", (path, text) => {
                if (text.Contains("reject me")) throw new InvalidOperationException("blocked");
            }), "secret detected");
            Expect(Directory.GetFiles(db, "*", SearchOption.AllDirectories).Length == count, "check everything before writing blobs");
            using (var f = File.OpenWrite(Path.Combine(root, "z.txt"))) f.SetLength(16 * 1024 * 1024 + 1);
            Reject(() => Snapshot.Save(root, "Codex", delegate { }), "large file");
            Write(root, "z.txt", "fixed");
            Reject(() => Snapshot.Save(root, "Codex", (path, text) => {
                if (path == "a.txt") Write(root, "a.txt", "changed during inspection");
            }), "changed file");
            Expect(Snapshot.History(root).SequenceEqual(history), "failed save leaves history intact");
        }

        static void StagingAndBranches(string root, string branch, string first)
        {
            Write(root, "user.txt", "commit");
            var sig = new Signature("Test", "test@localhost", DateTimeOffset.Now);
            string head;
            using (var repo = new Repository(root))
            {
                Commands.Stage(repo, "user.txt");
                head = repo.Commit("user commit", sig, sig).Sha;
                Write(root, "user.txt", "staged");
                Commands.Stage(repo, "user.txt");
            }
            Write(root, "user.txt", "working");
            string index = Path.Combine(root, ".git", "index");
            byte[] before = File.ReadAllBytes(index);
            string sha = Snapshot.Save(root, "Codex", delegate { });
            Expect(File.ReadAllBytes(index).SequenceEqual(before), "preserve staged index bytes");
            Expect(Snapshot.Read(root, sha, "user.txt") == "working", "use working content");
            using (var repo = new Repository(root))
            {
                Expect(repo.Head.Tip.Sha == head && repo.Head.FriendlyName == branch, "preserve user commit");
                repo.Branches.Add("topic/demo", repo.Head.Tip);
                repo.Refs.UpdateTarget("HEAD", "refs/heads/topic/demo");
            }
            Expect(Snapshot.History(root).Length == 0, "branch-specific refs");
            Snapshot.Save(root, "Gemini", delegate { });
            using (var repo = new Repository(root)) repo.Refs.UpdateTarget("HEAD", "refs/heads/" + branch);
            string[] history = Snapshot.History(root);
            Expect(history.Length == 3 && history.Last().StartsWith(first), "preserve original history");
        }

        static void Fork(string root, string branch)
        {
            Reject(() => Snapshot.Fork(root, "../unsafe"), "bad worktree name");
            string fork = Snapshot.Fork(root, "testA");
            Expect(Path.IsPathRooted(fork) && Path.GetDirectoryName(fork) == Path.GetDirectoryName(root), "sibling worktree");
            Expect(File.ReadAllText(Path.Combine(fork, "user.txt")) == "working", "fork latest local snapshot");
            Expect(!File.Exists(Path.Combine(fork, ".env")) && !File.Exists(Path.Combine(fork, ".workbench", "LOCK.json")),
                "fork omits private data");
            Expect(Snapshot.Init(fork) != branch && Snapshot.Branch(root) == branch, "independent branch");
            Write(fork, "user.txt", "fork");
            Snapshot.Save(fork, "Codex", delegate { });
            Expect(File.ReadAllText(Path.Combine(root, "user.txt")) == "working" && Snapshot.History(root).Length == 3,
                "isolated files and refs");
            Reject(() => Snapshot.Fork(root, "testA"), "duplicate worktree");
        }
    }
}
