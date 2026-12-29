using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using LibGit2Sharp;

namespace Relay
{
    internal static class Snapshot
    {
        private const long MaxFileBytes = 16L * 1024L * 1024L;
        private static readonly string[] Forced = { "AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "GEMINI.md",
            ".workbench/HANDOFF.md", ".workbench/DECISIONS.md", ".workbench/MEMORY_POOL.md",
            ".workbench/MESSAGES/codex.md", ".workbench/MESSAGES/claude-code.md", ".workbench/MESSAGES/antigravity.md" };
        private static readonly string[] PrivateNames = { ".env", ".pem", ".key", ".p12", ".pfx", ".kdbx", ".jks", ".keystore", ".ovpn", ".npmrc", ".netrc", ".pypirc", ".git-credentials",
            "credentials.json", "secrets.json", "token.json", "tokens.json", "cookie.json", "cookies.txt", "auth.json", "session.json", ".sqlite", ".db", ".log" };
        private static readonly string[] PrivateDirectories = { ".git", ".codex", ".claude", ".gemini", ".antigravity", ".ssh", ".aws", ".gnupg", ".azure", ".kube", ".config", ".gcloud", ".secrets", "node_modules", ".venv", ".cache", "bin", "obj", "build", "dist", "target", ".next", "__pycache__" };
        internal static string Full(string path)
        {
            if (String.IsNullOrWhiteSpace(path)) throw new InvalidOperationException("项目路径不能为空。");
            string absolute = Path.GetFullPath(path);
            if (absolute.Length <= Path.GetPathRoot(absolute).Length || absolute.StartsWith(@"\\") ||
                new DriveInfo(Path.GetPathRoot(absolute)).DriveType == DriveType.Network)
                throw new InvalidOperationException("仅支持本机磁盘上的项目子目录。");
            return absolute.TrimEnd('\\', '/');
        }

        internal static void SafePath(string path)
        {
            for (string p = Path.GetFullPath(path); p != null; p = Path.GetDirectoryName(p))
            {
                try {
                    if ((File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0)
                        throw new InvalidOperationException("拒绝访问链接或重定向目录 " + Path.GetFileName(p));
                }
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
            }
        }

        internal static void CheckRoot(string root)
        {
            root = Full(root);
            if (root.Split('\\').Any(x => PrivateDirectories.TakeWhile(n=>n!="node_modules").Concat(new[]{".workbench"}).Contains(x,StringComparer.OrdinalIgnoreCase)) ||
                root.Equals(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("请选择项目子目录，避开个人主目录和客户端私有目录。");
            string git = Path.Combine(root, ".git");
            SafePath(git);
            if (File.Exists(git)) throw new InvalidOperationException(".git 是外部指针，请选独立仓库。");
            foreach(string name in new[]{"config","HEAD","objects","refs","refs/relay","index","info","objects/info/alternates"}) SafePath(Path.Combine(git,name));
            if (File.Exists(Path.Combine(git,"objects/info/alternates")) || File.Exists(Path.Combine(git,"commondir")))
                throw new InvalidOperationException("不支持指向其他仓库的对象目录。");
            for (var parent = Directory.GetParent(root); parent != null; parent = parent.Parent) {
                string other = Path.Combine(parent.FullName,".git");
                if (Directory.Exists(other) || File.Exists(other)) throw new InvalidOperationException("不能在已有 Git 项目内部再建接力项目。");
            }
        }

        internal static string Init(string root)
        {
            root = Full(root);
            CheckRoot(root);
            Directory.CreateDirectory(root);
            if (!Directory.Exists(Path.Combine(root,".git"))) Repository.Init(root, false);
            if (!Repository.IsValid(root)) throw new InvalidOperationException("Git 仓库无效，已保留原有目录。");
            return Branch(root);
        }

        private static string Head(Repository repo)
        {
            if (repo.Info.IsBare || repo.Info.IsHeadDetached) throw new InvalidOperationException("请先在工作目录选择有效分支。");
            return repo.Head.FriendlyName;
        }
        internal static string Branch(string root)
        {
            CheckRoot(root);
            using (var repo = new Repository(Full(root))) return Head(repo);
        }

        private static string RefName(string branch) { return "refs/relay/" + branch.Replace("%","%25").Replace("/", "%2F"); }

        private static bool ForcedPath(string relative) { return Forced.Contains(relative, StringComparer.OrdinalIgnoreCase); }
        internal static bool PrivateFile(string path)
        {
            string name = Path.GetFileName(path).ToLowerInvariant();
            return PrivateNames.Any(x => name.EndsWith(x, StringComparison.Ordinal)) || name.StartsWith(".env")
                || name.Contains(".env.") || name.StartsWith("id_rsa") || name.StartsWith("id_ed25519") || name.StartsWith("id_ecdsa")
                || name.StartsWith("secrets.") || name.StartsWith("credentials.") || name.StartsWith("service-account") || name.StartsWith("client_secret");
        }
        internal static bool PrivateFolder(string path) { return path.Split('\\','/').Any(x => PrivateDirectories.Contains(x,StringComparer.OrdinalIgnoreCase)); }

        private static string[] Files(string root)
        {
            var result = new List<string>();
            var stack = new Stack<string>();
            stack.Push(root);
            using (var repo = new Repository(root)) {
                while(stack.Count>0) {
                    string folder=stack.Pop();
                    SafePath(folder);
                    var info = new DirectoryInfo(folder);
                    foreach(var entry in info.EnumerateFileSystemInfos()) {
                        if ((entry.Attributes & FileAttributes.ReparsePoint)!=0) continue;
                        string relative=entry.FullName.Substring(root.Length+1).Replace('\\','/');
                        bool directory=(entry.Attributes & FileAttributes.Directory)!=0;
                        bool forced=ForcedPath(relative);
                        if (entry.Name.Equals(".workbench", StringComparison.OrdinalIgnoreCase) ||
                            relative.StartsWith(".workbench/",StringComparison.OrdinalIgnoreCase)) {
                            if (!forced && !relative.Equals(".workbench",StringComparison.OrdinalIgnoreCase) &&
                                !relative.Equals(".workbench/MESSAGES",StringComparison.OrdinalIgnoreCase)) continue;
                            if (directory && !forced) stack.Push(entry.FullName);
                            if(!forced || directory) continue;
                        }
                        if (!forced && (PrivateDirectories.Contains(entry.Name,StringComparer.OrdinalIgnoreCase) || PrivateFile(entry.Name) ||
                            repo.Ignore.IsPathIgnored(relative+(directory?"/":"")))) continue;
                        if (directory) {
                            string nested=Path.Combine(entry.FullName,".git");
                            if (!Directory.Exists(nested) && !File.Exists(nested)) stack.Push(entry.FullName);
                        } else result.Add(entry.FullName);
                        if (result.Count > 50000) throw new InvalidOperationException("超过五万份文件，请先设置 .gitignore。");
                    }
                }
            }
            return result.OrderBy(p=>p,StringComparer.Ordinal).ToArray();
        }

        internal sealed class FileData
        {
            public string Relative { get; set; }
            public string Digest { get; set; }
            public long Bytes { get; set; }
            public string Heading { get; set; }
        }
        internal static byte[] ReadStable(string path)
        {
            SafePath(path);
            using (var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                if(stream.Length>MaxFileBytes) throw new InvalidOperationException("文件超过 16 MiB，请检查忽略规则 " + Path.GetFileName(path));
                byte[] bytes=new byte[stream.Length];
                int i=0;
                while(i<bytes.Length) {
                    int n=stream.Read(bytes,i,bytes.Length-i);
                    if(n==0)throw new IOException("读取中断。");
                    i+=n;
                }
                return bytes;
            }
        }
        private static string Digest(byte[] data)
        {
            using(var sha=System.Security.Cryptography.SHA256.Create())return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();
        }
        private static string Decode(byte[] bytes)
        {
            if(bytes.Length>=2 && bytes[0]==255 && bytes[1]==254) return Encoding.Unicode.GetString(bytes);
            if(bytes.Length>=2 && bytes[0]==254 && bytes[1]==255) return Encoding.BigEndianUnicode.GetString(bytes);
            if(bytes.Take(4096).Contains((byte)0))return "";
            return Encoding.UTF8.GetString(bytes);
        }
        internal static List<FileData> Inspect(string root,Action<string,string> check)
        {
            CheckRoot(root);
            var data=new List<FileData>();
            foreach(string file in Files(root)) {
                string relative=file.Substring(root.Length+1).Replace('\\','/');
                byte[] bytes=ReadStable(file);
                string text=Decode(bytes);
                if(check!=null)check(relative,text);
                string heading="";
                if(relative.EndsWith(".md",StringComparison.OrdinalIgnoreCase))
                    heading=RelayText.Prefix(text,4096).TrimStart('\uFEFF').Split('\r','\n').FirstOrDefault(s=>s.StartsWith("# ")) ?? "";
                data.Add(new FileData { Relative=relative, Bytes=bytes.Length, Digest=Digest(bytes), Heading=RelayText.Prefix(heading,100) });
            }
            return data;
        }

        internal static void Match(string root, IList<FileData> data)
        {
            var files=Files(root);
            if(!files.SequenceEqual(data.Select(x=>Path.Combine(root,x.Relative.Replace('/','\\')))))
                throw new InvalidOperationException("文件清单有变动，请重新冻结。");
            foreach(var item in data)
                if(Digest(ReadStable(Path.Combine(root,item.Relative)))!=item.Digest)
                    throw new InvalidOperationException("审查后文件发生变化，请重新冻结 " + item.Relative);
        }
        internal static string Save(string root,string owner, Action<string,string> check)
        {
            return CommitFiles(root,owner,Inspect(root,check),Branch(root));
        }
        internal static string CommitFiles(string root,string owner,IList<FileData> data,string branch,bool deferRef=false)
        {
            Match(root,data);
            SafePath(Path.Combine(root,".git",RefName(branch)));
            using (var repo = new Repository(root))
            {
                if (Head(repo)!=branch)throw new InvalidOperationException("当前 Git 分支变化，请切回 " + branch);
                var treeDefinition = new TreeDefinition();
                foreach (FileData item in data)
                {
                    byte[] bytes=ReadStable(Path.Combine(root,item.Relative));
                    if(Digest(bytes)!=item.Digest)throw new InvalidOperationException("冻结时文件发生变化 " + item.Relative);
                    using (var stream = new MemoryStream(bytes, false))
                    {
                        Blob blob = repo.ObjectDatabase.CreateBlob(stream);
                        treeDefinition.Add(item.Relative, blob, Mode.NonExecutableFile);
                    }
                }
                Tree tree = repo.ObjectDatabase.CreateTree(treeDefinition);
                Commit parent = null;
                Reference old = repo.Refs[RefName(branch)];
                if (old != null && !String.IsNullOrEmpty(old.TargetIdentifier)) parent = repo.Lookup<Commit>(old.TargetIdentifier);
                var parents = parent == null ? new Commit[0] : new[] { parent };
                string label = String.IsNullOrWhiteSpace(owner) ? "Workbench" : owner.Trim();
                var signature = new Signature("Relay Workbench", "relay@localhost", DateTimeOffset.Now);
                Commit commit = repo.ObjectDatabase.CreateCommit(signature, signature, "Relay snapshot · " + label, tree, parents, false);
                if(!deferRef)Publish(repo,branch,commit);
                return commit.Sha;
            }
        }

        // Publish only after protocol files were replaced successfully, while the project guard is still held.
        private static void Publish(Repository repo,string branch,Commit commit)
        {
            if(commit==null || Head(repo)!=branch) throw new InvalidOperationException("Git 分支或快照发生了变化。");
            var head=repo.Refs[RefName(branch)];
            var previous=commit.Parents.FirstOrDefault();
            if((previous==null && head!=null) || (previous!=null && (head==null || head.TargetIdentifier!=previous.Sha)))
                throw new InvalidOperationException("本地快照历史已变动，请重新冻结。");
            if(head==null)repo.Refs.Add(RefName(branch),commit.Id);
            else repo.Refs.UpdateTarget(head,commit.Id);
        }
        internal static void Publish(string root,string branch,string sha)
        {
            CheckRoot(root);
            SafePath(Path.Combine(root,".git",RefName(branch)));
            using(var repo=new Repository(root))Publish(repo,branch,repo.Lookup<Commit>(sha));
        }

        // Handoff text is untrusted. Look up exact paths in a frozen Git tree only,
        // never resolve them relative to the worktree or load their blob contents.
        internal static string[] ListedArtifacts(string root, string sha, string handoff)
        {
            int missed;
            return ListedArtifacts(root,sha,handoff,out missed);
        }

        internal static string[] ListedArtifacts(string root, string sha, string handoff, out int missed)
        {
            missed = 0;
            if (String.IsNullOrWhiteSpace(handoff) || String.IsNullOrWhiteSpace(root) ||
                sha == null || sha.Length != 40 || !sha.All(Uri.IsHexDigit)) return new string[0];
            var paths = new List<string>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            bool listing = false;
            foreach (string raw in handoff.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n')) {
                string line = raw.Trim();
                if (!listing) { listing = System.Text.RegularExpressions.Regex.IsMatch(line, @"^##[ \t]+改动文件$"); continue; }
                if (System.Text.RegularExpressions.Regex.IsMatch(line, @"^##[ \t]+未解决$")) break;
                if (line.Length > 1 && "-*+•".IndexOf(line[0]) >= 0 && Char.IsWhiteSpace(line[1]))
                    line = line.Substring(2).TrimStart();
                if (line.Length >= 2 && line[0] == '`' && line[line.Length - 1] == '`')
                    line = line.Substring(1, line.Length - 2);
                string path = line.Replace('\\', '/');
                if (path.Length == 0 || !seen.Add(path)) continue;
                // Keep a count of unmatched declarations. Never send rejected paths as files.
                missed++;
                if (path.Length > 800 || path.Any(Char.IsControl) ||
                    path.IndexOfAny(Path.GetInvalidPathChars()) >= 0 || path.IndexOf(':') >= 0 ||
                    PrivateFolder(path) || path.Split('/').Any(part => part.Length == 0 ||
                        part.EndsWith(".", StringComparison.Ordinal) || part.EndsWith(" ", StringComparison.Ordinal) ||
                        part.Equals(".workbench", StringComparison.OrdinalIgnoreCase) || PrivateFile(part))) continue;
                paths.Add(path);
            }
            if (seen.Count == 1 && (seen.Contains("无") || seen.Contains("无改动") || seen.Contains("暂无"))) missed = 0;
            if (paths.Count == 0) return new string[0];
            CheckRoot(root);
            using (var repo = new Repository(Full(root))) {
                Commit commit = repo.Lookup<Commit>(new ObjectId(sha));
                if (commit == null) return new string[0];
                Tree tree = commit.Tree;
                var matches = paths.Where(path => {
                    TreeEntry entry = tree[path];
                    return entry != null && entry.TargetType == TreeEntryTargetType.Blob &&
                        (entry.Mode == Mode.NonExecutableFile || entry.Mode == Mode.ExecutableFile);
                }).ToArray();
                missed = Math.Max(0,missed - matches.Length);
                return matches;
            }
        }

        private static byte[] TextBlob(Commit commit,string file,int limit)
        {
            if(commit==null)throw new InvalidOperationException("快照不可用。");
            var entry=commit[file];
            if(entry==null)return null;
            var blob=entry.Target as Blob;
            if(blob==null || blob.Size>limit || (entry.Mode!=Mode.NonExecutableFile && entry.Mode!=Mode.ExecutableFile))
                throw new InvalidOperationException("仅支持 192 KiB 以内的普通文本文件。");
            using(var stream=blob.GetContentStream())
            using(var memory=new MemoryStream()) {stream.CopyTo(memory);return memory.ToArray();}
        }
        // Only offer text in the current project's own snapshot allow-list.
        // Never pass a renderer-supplied relative path directly to the filesystem.
        internal static object CompareSource(string root,string sha,string file,string baseline,Action<string,string> check)
        {
            CheckRoot(root);
            const int limit=192*1024;
            var extensions=new HashSet<string>(".txt .md .mdx .rst .js .jsx .cjs .mjs .ts .tsx .vue .css .scss .html .cs .cpp .h .c .rs .java .go .py .rb .sql .sh .ps1 .swift .kt .json .yaml .yml .toml".Split(' '),StringComparer.OrdinalIgnoreCase);
            Func<string,bool> allowed=p=>!String.IsNullOrEmpty(p) && p.Length<=512 && !p.Any(Char.IsControl)
                && p.IndexOfAny(new[]{':','\\'})<0 && !PrivateFolder(p)
                && !p.Split('/').Any(t=>t.Length==0 || t.StartsWith(".",StringComparison.Ordinal) || PrivateFile(t))
                && extensions.Contains(Path.GetExtension(p));
            if(baseline!=null) {
                using(var repo=new Repository(root)) {
                    var previous=repo.Lookup<Commit>(new ObjectId(baseline));
                    var current=repo.Lookup<Commit>(new ObjectId(sha));
                    if(previous==null || current==null || current.Parents.FirstOrDefault()==null || current.Parents.First().Sha!=baseline)
                        throw new InvalidOperationException("快照链已变动，请刷新。");
                    var changed=repo.Diff.Compare<TreeChanges>(previous.Tree,current.Tree)
                        .SelectMany(x=>new[]{x.Path,x.OldPath}).Where(allowed).Distinct(StringComparer.Ordinal).OrderBy(p=>p,StringComparer.OrdinalIgnoreCase).ToArray();
                    if(String.IsNullOrEmpty(file))return new {files=changed.Take(2000).ToArray(),total=changed.Length};
                    if(!changed.Contains(file,StringComparer.Ordinal))throw new InvalidOperationException("请选择这两次冻结之间改动的项目文本。");
                    return TextPair(file,sha,baseline,TextBlob(previous,file,limit),TextBlob(current,file,limit),check);
                }
            }
            var candidates=Files(root).Where(f=>extensions.Contains(Path.GetExtension(f)))
                .Select(f=>new {full=f,rel=f.Substring(root.Length+1).Replace('\\','/')})
                .Where(x=>allowed(x.rel)).ToArray();
            if(String.IsNullOrEmpty(file)) {
                return new {files=candidates.Select(x=>x.rel).OrderBy(x=>x,StringComparer.OrdinalIgnoreCase).Take(2000).ToArray(),total=candidates.Length};
            }
            var source=candidates.SingleOrDefault(x=>String.Equals(x.rel,file,StringComparison.Ordinal));
            if(source==null)throw new InvalidOperationException("文件不存在或不属于可核对的项目文本。");
            byte[] oldBytes;
            using(var repo=new Repository(root))oldBytes=TextBlob(repo.Lookup<Commit>(new ObjectId(sha)),file,limit);
            if(new FileInfo(source.full).Length>limit)throw new InvalidOperationException("当前文件超过 192 KiB。");
            var live=ReadStable(source.full);
            if(live.Length>limit)throw new InvalidOperationException("当前文件超过 192 KiB。");
            return TextPair(file,sha,null,oldBytes,live,check);
        }
        private static object TextPair(string file,string sha,string baseline,byte[] oldBytes,byte[] live,Action<string,string> check)
        {
            bool added=oldBytes==null,deleted=live==null;
            if(added)oldBytes=new byte[0];
            if(deleted)live=new byte[0];
            if(live.Contains((byte)0) || oldBytes.Contains((byte)0))
                throw new InvalidOperationException("仅支持不含空字节的 UTF-8 文本。");
            var utf8=new UTF8Encoding(false,true);
            string before=utf8.GetString(oldBytes).TrimStart('\uFEFF'),after=utf8.GetString(live).TrimStart('\uFEFF');
            check(file,before);
            check(file,after);
            return new {file,sha,baseline,before,after,added,deleted,version=sha+":"+(baseline??"work")+":"+Digest(oldBytes)+":"+Digest(live)};
        }

        private static string ReadBlob(Commit commit, string path)
        {
            if (commit == null || String.IsNullOrWhiteSpace(path)) return "";
            TreeEntry entry = commit[path.Replace('\\', '/')];
            Blob blob = entry == null ? null : entry.Target as Blob;
            if (blob == null) return "";
            using (var stream = blob.GetContentStream())
            using (var memory = new MemoryStream())
            {
                stream.CopyTo(memory);
                byte[] bytes = memory.ToArray();
                if (bytes.Length >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb && bytes[2] == 0xbf) bytes = bytes.Skip(3).ToArray();
                return Encoding.UTF8.GetString(bytes);
            }
        }

        internal static string Read(string root, string sha, string path)
        {
            if (String.IsNullOrWhiteSpace(sha) || String.IsNullOrWhiteSpace(path)) return "";
            CheckRoot(root);
            using (var repo = new Repository(Full(root)))
                return ReadBlob(repo.Lookup<Commit>(sha), path);
        }

        internal static string[] ReadMany(string root, string sha, string[] paths)
        {
            if (paths == null || paths.Length == 0) return new string[0];
            if (String.IsNullOrWhiteSpace(sha)) return paths.Select(_ => "").ToArray();
            CheckRoot(root);
            using (var repo = new Repository(Full(root)))
            {
                Commit commit = repo.Lookup<Commit>(sha);
                return paths.Select(path => ReadBlob(commit, path)).ToArray();
            }
        }

        internal static string[] History(string root)
        {
            CheckRoot(root);
            using (var repo = new Repository(Full(root)))
            {
                string branch = Head(repo);
                Reference reference = repo.Refs[RefName(branch)];
                if (reference == null || String.IsNullOrEmpty(reference.TargetIdentifier)) return new string[0];
                var list = new List<string>();
                Commit commit = repo.Lookup<Commit>(reference.TargetIdentifier);
                while (commit != null)
                {
                    list.Add(commit.Sha + " " + commit.MessageShort);
                    commit = commit.Parents.FirstOrDefault();
                }
                return list.ToArray();
            }
        }

        internal static string Fork(string root,string name,Action<string,string> check=null)
        {
            if (String.IsNullOrWhiteSpace(name) || !System.Text.RegularExpressions.Regex.IsMatch(name, @"\A[A-Za-z0-9_-]{1,32}\z"))
                throw new InvalidOperationException("副本名称只允许字母、数字、下划线和短横线。");
            root=Full(root);
            string fork=root+"-"+name;
            CheckRoot(fork);
            if(File.Exists(fork) || Directory.Exists(fork))throw new InvalidOperationException("已有同名目录。");
            var data=Inspect(root,check);
            Match(root,data);
            string temp=Path.Combine(Directory.GetParent(root).FullName,".relay-copy-"+Guid.NewGuid().ToString("N").Substring(0,12));
            SafePath(temp);
            if(Directory.Exists(temp))throw new InvalidOperationException("请重试创建副本。");
            Directory.CreateDirectory(temp);
            try {
                foreach(var item in data) {
                    byte[] bytes=ReadStable(Path.Combine(root,item.Relative));
                    if(Digest(bytes)!=item.Digest)throw new InvalidOperationException("复制过程中项目文件已改变。");
                    string target=Path.Combine(temp,item.Relative);
                    SafePath(target);
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    using(var stream=new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.None))stream.Write(bytes,0,bytes.Length);
                }
                Repository.Init(temp,false);
                File.WriteAllText(Path.Combine(temp,".git","HEAD"),"ref: refs/heads/relay-"+name+"\n",new UTF8Encoding(false));
                Match(root,data);
                Directory.Move(temp,fork);
                return fork;
            } catch(Exception ex) {
                throw new InvalidOperationException("复制失败。未完成的文件保留在 "+temp+"。"+ex.Message,ex);
            }
        }
    }
}
