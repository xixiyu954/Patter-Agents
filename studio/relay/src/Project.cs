using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Relay
{
    public sealed class ProjectState
    {
        public string Phase { get; set; }
        public string Owner { get; set; }
        public string Snapshot { get; set; }
        public Dictionary<string, string> Baseline { get; set; }
        public Dictionary<string, string> ReviewHashes { get; set; }
        public Dictionary<string, string> ApprovedHashes { get; set; }
        public string Branch { get; set; }
        public string Revision { get; set; }
        public string LogHead { get; set; }
        public string WorkflowHash { get; set; }
        public string ManifestHash { get; set; }
        public string SummaryHash { get; set; }
        public string SummaryBasis { get; set; }
        public string PacketId { get; set; }
        public string ContentBaseline { get; set; }
        public string DecisionHash { get; set; }
        public bool Closing { get; set; }
    }

    public sealed partial class Project
    {
        internal static readonly string[] Names = { "HANDOFF.md", "DECISIONS.md", "MEMORY_POOL.md" };
        internal static readonly string[] Agents = { "Antigravity", "Codex", "Claude Code" };
        private static readonly Encoding Utf8 = new UTF8Encoding(false,true);
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 16*1024*1024 };
        private readonly string root, workbench;
        private string[] docs;
        private Dictionary<string,string> pending;
        private Action publish;
        private readonly List<WorkflowEvent> events = new List<WorkflowEvent>();
        public string Root { get { return root; } }
        public ProjectState State { get; private set; }
        public WorkflowState Flow { get; private set; }
        public WorkflowNode Active { get { return Flow.Nodes.FirstOrDefault(n=>n.Id==Flow.ActiveId); } }
        public WorkflowEvent[] Events { get { return events.ToArray(); } }
        public string[] Docs { get { return docs.ToArray(); } }
        // The embedded view must also notice editor changes outside the Relay log.
        internal string ViewRevision { get { return Hash(State.Revision+String.Concat(docs.Select(Hash))).Substring(0,32); } }
        internal string ExpectedView { get; set; }
        private string Local(string name) {
            string f=Path.GetFullPath(Path.Combine(workbench,name));
            Require(f.StartsWith(workbench+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase) && name.IndexOf(':')<0 && !name.Contains(".."),"工作台文件路径无效。");
            Snapshot.SafePath(f);
            return f;
        }
        private static string ReadText(string path) {
            Snapshot.SafePath(path);
            if(new FileInfo(path).Length>16*1024*1024) throw new InvalidOperationException("文件过大 " + Path.GetFileName(path));
            return File.ReadAllText(path,Utf8);
        }
        public string Packet { get { string path=Local("RELAY_PACKET.md"); return File.Exists(path)?ReadText(path):""; } }
        public string Summary { get { string path=Local("CONTEXT_SUMMARY.md"); return File.Exists(path)?ReadText(path):""; } }
        public string Index { get { string path=Local("CONTEXT_INDEX.md"); return File.Exists(path)?ReadText(path):""; } }
        private Project(string folder,bool create)
        {
            root=Snapshot.Full(folder);
            Snapshot.CheckRoot(root);
            workbench=Path.Combine(root,".workbench");
            Snapshot.SafePath(workbench);
            if(!create && !File.Exists(Local("LOCK.json")))throw new InvalidOperationException("请先用工作台初始化项目。");
            if(!Directory.Exists(workbench))Directory.CreateDirectory(workbench);
            using (Guard()) {
                if (!File.Exists(Local("LOCK.json"))) {
                    Require(!File.Exists(Local("WORKFLOW.json")) && !File.Exists(Local("EVENTS.jsonl")), "缺少 LOCK.json，已停止以保护现场。");
                    string branch=Snapshot.Init(root);
                    foreach(string f in new[]{"AGENTS.md","CLAUDE.md"}) Snapshot.SafePath(Path.Combine(root,f));
                    foreach(string f in Names) Local(f);
                    EnsureRules(); EnsureDocs();
                    State=new ProjectState { Phase="ready", Owner="", Branch=branch, Snapshot="", LogHead="",
                        Baseline=new Dictionary<string,string>(), ReviewHashes=new Dictionary<string,string>(), ApprovedHashes=new Dictionary<string,string>() };
                    Flow=new WorkflowState{ Schema=2,Goal=Path.GetFileName(root),ActiveId="",CreatedAt=Now(),Nodes=new List<WorkflowNode>() };
                    docs=ReadDocs();
                    pending=new Dictionary<string,string>();
                    Log("created","","","新建项目");
                    ImportCopiedMessages();
                    Commit();
                }
                Reload();
            }
        }
        public static Project Open(string folder) { return new Project(folder,true); }
        public static Project Existing(string folder) { return new Project(folder,false); }
        private IDisposable Guard() {
            // Polling a second window can hold this file briefly. Retry acquisition only,
            // before reading the current revision or performing any writes.
            for (int attempt=0;;attempt++) {
                try { return new FileStream(Local(".LOCK.guard"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None); }
                catch(IOException error) {
                    const int SharingViolation=32;
                    if ((error.HResult & 0xffff)!=SharingViolation || attempt>=5)
                        throw new InvalidOperationException("另一个窗口正在保存，请稍后刷新。",error);
                    System.Threading.Thread.Sleep(20 << attempt);
                }
            }
        }
        internal static void Require(bool condition,string message) { if(!condition)throw new InvalidOperationException(message); }
        private static string Now() { return DateTimeOffset.Now.ToString("o"); }
        private static string NewId() { return Guid.NewGuid().ToString("N"); }
        private string DocPath(int index) { Require(index>=0 && index<Names.Length,"未知文档。");return Local(Names[index]); }

        private void EnsureRules()
        {
            const string rule="<!-- relay-workbench -->\n## Relay 接力约定\n开工前先核对 .workbench/LOCK.json 持有人，阅读 .workbench/HANDOFF.md、.workbench/DECISIONS.md 与 .workbench/MEMORY_POOL.md。先验证上一阶段的证据，再动手。\\n停工或额度将尽时更新 HANDOFF.md 的已完成、改动文件、未解决、下一步四栏，并记录决策原话和已验证的经验。\\n工作台负责锁与流程文件。未经本人指示，不替其他客户端执行操作。\\n";
            AddRules("AGENTS.md",rule.Replace("\\n","\n"),"<!-- relay-workbench -->");
            AddRules("CLAUDE.md","@AGENTS.md\n","@AGENTS.md");
        }
        private void AddRules(string name,string content,string marker) {
            string path=Path.Combine(root,name);
            string old=File.Exists(path)?ReadText(path):"";
            if(old.Split('\n').Any(l=>l.Trim()==marker))return;
            if(!File.Exists(path))Atomic(path,Utf8.GetBytes(content));
            else {
                Encoding encoding;
                using(var reader=new StreamReader(path,Utf8,true)){ reader.ReadToEnd(); encoding=reader.CurrentEncoding; }
                var original=Snapshot.ReadStable(path);
                var addition=encoding.GetBytes((old.EndsWith("\n")?"":"\n")+content);
                Atomic(path,original.Concat(addition).ToArray());
            }
        }
        private void EnsureDocs()
        {
            string[] defaults = {
                "# 当前交接\n\n## 已完成\n尚未开始\n\n## 改动文件\n无\n\n## 未解决\n无\n\n## 下一步\n选择一个官方客户端并由本人粘贴接力指令。\n",
                "# 决策账本\n\n",
                "# 共享记忆池\n\n"
            };
            for (int i = 0; i < Names.Length; i++) if (!File.Exists(DocPath(i))) File.WriteAllText(DocPath(i), defaults[i], Utf8);
        }

        private string[] ReadDocs() {return Names.Select(name=>ReadText(Local(name))).ToArray();}
        internal static string Hash(string text) {
            using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(Utf8.GetBytes(text ?? ""))).Replace("-", "").ToLowerInvariant();
        }
        private static void Atomic(string path,byte[] bytes) {
            Snapshot.SafePath(path);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            // Keep the atomic rename on the same volume without appending a GUID
            // to the already long ARCHIVE/<packet>.confirmed.json path.
            string temp=Path.Combine(Path.GetDirectoryName(path),".tmp-"+NewId());
            bool created=false;
            try {
                using(var stream=new FileStream(temp, FileMode.CreateNew,FileAccess.Write, FileShare.None)) {
                    created=true; stream.Write(bytes,0,bytes.Length); stream.Flush(true);
                }
                if(File.Exists(path)) File.Replace(temp,path,null); else File.Move(temp,path);
            } finally { if(created && File.Exists(temp))File.Delete(temp); }
        }
        private void Commit() {
            CheckDoc(1,docs[1]);
            if(State.DecisionHash!=Hash(docs[1])) {
                State.DecisionHash=Hash(docs[1]);
                pending["DECISIONS.last.md"]=docs[1];
            }
            var stateText=json.Serialize(Flow);
            Require(Utf8.GetByteCount(stateText)<=15*1024*1024,"工作流超过本地文件大小限制。");
            State.WorkflowHash=Hash(stateText);
            State.Revision=NewId();
            pending["WORKFLOW.json"]=stateText;
            pending["WORKFLOW.md"]=Timeline();
            string log=String.Join("\n",events.Select(EventJson))+"\n";
            Require(Utf8.GetByteCount(log)<=15*1024*1024,"本地日志已达上限，请分项目归档。");
            pending["EVENTS.jsonl"]=log;
            var writes=pending.Select(item=>new KeyValuePair<string,string>(Local(item.Key),item.Value)).ToList();
            writes.Add(new KeyValuePair<string,string>(Local("LOCK.json"),json.Serialize(State)));
            // Last write publishes the revision. On an interrupted write the next open checks both hashes.
            var rollback=new Stack<KeyValuePair<string,byte[]>>();
            try {
                foreach(var pair in writes) {
                    Require(Utf8.GetByteCount(pair.Value)<=16*1024*1024,"生成的文件过大，请缩小索引范围。");
                    byte[] old=File.Exists(pair.Key)?Snapshot.ReadStable(pair.Key):null;
                    Atomic(pair.Key,Utf8.GetBytes(pair.Value));
                    rollback.Push(new KeyValuePair<string,byte[]>(pair.Key,old));
                }
                if(publish!=null)publish();
            } catch {
                foreach(var old in rollback) {
                    if(old.Value==null)File.Delete(old.Key); else Atomic(old.Key,old.Value);
                }
                throw;
            }
            pending=null;publish=null;
        }
        private void ReloadExpected(string revision) {
            // Don't accept a second click from an out-of-date window until the user refreshes.
            Reload(revision);
            Require(ExpectedView==null || ExpectedView==ViewRevision,"项目文档已更新，请刷新后核对。");
            Require(Snapshot.Branch(root)==State.Branch,"请切回项目分支 "+State.Branch+" 再操作。");
        }
        private void Reload(string expected=null) {
            try {
                var s=json.Deserialize<ProjectState>(ReadText(Local("LOCK.json")));
                Require(s!=null && s.Revision!=null && s.Baseline!=null && s.ApprovedHashes!=null && s.ReviewHashes!=null,
                    "旧版或损坏的 LOCK.json，已停止。请在独立副本迁移，不要删除原件。");
                Require(expected==null || expected==s.Revision,"另一个窗口已更新工作流，请刷新后核对。");
                var raw=ReadText(Local("WORKFLOW.json"));
                Require(Hash(raw)==s.WorkflowHash,"工作流与锁的版本不符，请检查备份。");
                var flow=json.Deserialize<WorkflowState>(raw);
                Require(flow.Schema==2 && flow.Nodes!=null && flow.Nodes.Select(n=>n.Id).Distinct().Count()==flow.Nodes.Count,"工作流格式不符。");
                Require(String.IsNullOrEmpty(s.PacketId) || Regex.IsMatch(s.PacketId,@"\AN-\d+-[a-f0-9]{32}\z"),"归档编号无效。");
                Require(flow.Nodes.All(n=>Regex.IsMatch(n.Id??"", @"\AN-\d+\z") && Agents.Contains(n.Agent) && n.Children!=null
                    && n.NextSteps!=null && n.Evidence!=null && n.Progress>=0 && n.Progress<=100),"检测到无效节点。");
                var node=flow.Nodes.FirstOrDefault(n=>n.Id==flow.ActiveId);
                Require(node!=null || flow.Nodes.Count==0,"找不到当前节点。");
                int writing=flow.Nodes.Count(n=>n.Status=="working"||n.Status=="blocked");
                Require((s.Phase=="working" && writing==1 && node!=null && (node.Status=="working"||node.Status=="blocked") && node.Agent==s.Owner && Agents.Contains(s.Owner)) ||
                    (writing==0 && s.Owner=="" && (s.Phase=="ready" || (s.Phase=="review" && node!=null && (node.Status=="queued" || node.Status=="review")))), "锁与节点状态不一致。");
                var checkedEvents=new List<WorkflowEvent>();
                string head="";
                foreach(var line in ReadText(Local("EVENTS.jsonl")).Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries)){
                    var e=json.Deserialize<WorkflowEvent>(line);
                    var digest=e.Hash; e.Hash=null;
                    Require(head==e.PreviousHash && digest==Hash(EventJson(e)),"事件记录校验未通过，已停止。");
                    head=e.Hash=digest;
                    Require(line==EventJson(e),"事件字段或格式已改变，请检查备份。");
                    checkedEvents.Add(e);
                }
                Require(checkedEvents.Count>0 && s.LogHead==head,"事件日志不完整。");
                var loaded=ReadDocs();
                ValidateDecisions(s,loaded[1]);
                if(s.Phase=="working" && !String.IsNullOrWhiteSpace(node.Blocker))node.Status="blocked";
                State=s; Flow=flow; docs=loaded;
                events.Clear(); events.AddRange(checkedEvents);
            }
            catch(InvalidOperationException){throw;}
            catch(Exception error){throw new InvalidOperationException("项目协议文件无法读取，已停止以保护现场。",error);}
        }
        public void Refresh() { using(Guard())Reload(); }
        private void Change(Action action) {
            var revision=State.Revision;
            var previous=docs.ToArray();
            using(Guard()) {
                ReloadExpected(revision);
                pending=new Dictionary<string,string>();
                try { action();Commit(); }
                catch { pending=null;publish=null; Reload();docs=previous;throw; }
            }
        }

        private string Fingerprint(IEnumerable<Snapshot.FileData> files) {
            return Hash(String.Join("\n",files.Select(item=>item.Digest+" "+item.Relative)));
        }
        private void CaptureContentBaseline(List<Snapshot.FileData> approved=null) {
            State.ContentBaseline=Fingerprint(approved??Snapshot.Inspect(root,CheckFile));
        }

        private void EnsureContentUnchanged() {
            Require(State.ContentBaseline!=null,"旧版工作轮次没有项目基线。请更新交接单并冻结阶段快照，再审核领取。");
            Require(Fingerprint(Snapshot.Inspect(root,null))==State.ContentBaseline,
                "领取后项目文件已变化。请核对差异，恢复现场或更新交接单并冻结审核。");
        }

        private void ImportCopiedMessages() {
            foreach(string agent in Agents) {
                string name=WorkflowInbox(agent);
                string path=Local(name);
                if(!File.Exists(path))continue;
                var body=ReadText(path);
                if(String.IsNullOrWhiteSpace(body))continue;
                TextCheck(body,"收件箱",500000);
                Log("message","副本",agent,"已导入 .workbench/"+name+"\n"+(body.Length<=4000?body:"最近摘录\n"+RelayText.Tail(body,1000)));
            }
        }
        // Stable v1.2 field order, independent of reflection cache and serializer member order.
        private string EventJson(WorkflowEvent e) {
            return "{\"Id\":"+json.Serialize(e.Id)+",\"Kind\":"+json.Serialize(e.Kind)+
                ",\"NodeId\":"+json.Serialize(e.NodeId)+",\"From\":"+json.Serialize(e.From)+
                ",\"To\":"+json.Serialize(e.To)+",\"At\":"+json.Serialize(e.At)+
                ",\"Payload\":"+json.Serialize(e.Payload)+",\"PreviousHash\":"+json.Serialize(e.PreviousHash)+
                ",\"Hash\":"+json.Serialize(e.Hash)+"}";
        }
        private void Log(string kind,string from,string to,string body) {
            var item=new WorkflowEvent{ Id=NewId(),Kind=kind,NodeId=Flow.ActiveId,From=from,To=to,Payload=body,At=Now(),PreviousHash=State.LogHead };
            item.Hash=Hash(EventJson(item)); State.LogHead=item.Hash;
            events.Add(item);
            if(Active!=null)Active.UpdatedAt=item.At;
        }
        private void RequireOwner() { Require(State.Phase=="working" && Active!=null,"请先领取接力棒。"); }
        private static void ValidateAgent(string name) { Require(Agents.Contains(name),"请选择支持的客户端。"); }
        private static readonly Regex Sensitive = new Regex(
            @"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?i:\b(?:api[_-]?key|password|secret|access_token|token|authorization|refresh_token|client_secret|cookie)[""']?\s*[:=]\s*[""']?[^\s""',;}]+|\bbearer\s+[a-z0-9._-]{10,})|\bsk-[A-Za-z0-9_-]{16,}\b|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}",RegexOptions.Compiled,TimeSpan.FromSeconds(2));
        private static void ScanSensitive(string text) { Require(String.IsNullOrEmpty(text) || !Sensitive.IsMatch(text),"疑似包含凭据，已停止。请移除敏感值。"); }
        private static void CheckFile(string path,string text) {
            try { ScanSensitive(path); ScanSensitive(text); }
            catch(InvalidOperationException){throw new InvalidOperationException("疑似包含凭据，请先检查 "+Path.GetFileName(path));}
        }
        private static void TextCheck(string text,string field,int limit) {
            Require(!String.IsNullOrWhiteSpace(text) && text.Length<=limit,field+"不能为空，最多 "+limit+" 个字符。");
            ScanSensitive(text);
        }
        private static void CheckDoc(int i,string text) {
            TextCheck(text,Names[i],i==0?800:250000);
            if(i!=0)return;
            string[] sections={"已完成","改动文件","未解决","下一步"};
            var parts=Regex.Split(text.Replace("\r\n","\n"),@"(?m)^##[ \t]+(已完成|改动文件|未解决|下一步)[ \t]*$");
            Require(parts.Length==9 && Enumerable.Range(0,4).All(j=>parts[j*2+1]==sections[j] && !String.IsNullOrWhiteSpace(parts[j*2+2])),
                "请按顺序填全已完成、改动文件、未解决、下一步四个二级标题及内容。");
        }
        private static int MaxDecisionNumber(string text) {
            return Regex.Matches(text??"", @"(?m)^[ \t]*(?:- )?D-(\d{1,8})\b")
                .Cast<Match>().Select(m=>Int32.Parse(m.Groups[1].Value)).DefaultIfEmpty(0).Max();
        }
        private void ValidateDecisions(ProjectState state,string actual) {
            string prior=null;
            if(state.DecisionHash!=null) {
                prior=ReadText(Local("DECISIONS.last.md"));
                Require(Hash(prior)==state.DecisionHash,"决策备份校验失败。请保留文件，从可信备份恢复 DECISIONS.last.md。");
            } else if(!String.IsNullOrEmpty(state.Snapshot) && (state.ApprovedHashes.Count>0 || state.ReviewHashes.Count>0)) {
                prior=Snapshot.Read(root,state.Snapshot,".workbench/DECISIONS.md");
                Require(!String.IsNullOrEmpty(prior),"找不到旧版决策快照，请先核对历史。");
            } else state.Baseline.TryGetValue(Names[1],out prior);
            if(prior==null || prior==actual)return;
            Require(state.Phase=="working","非工作阶段决策已变化。请先另存差异并恢复原文。");
            CheckDoc(1,actual);
            CheckDecisionAppend(prior,actual,true);
        }
        private static void CheckDecisionAppend(string expected,string text,bool external=false) {
            Require(text.StartsWith(expected,StringComparison.Ordinal) && text.Length>expected.Length,
                "决策原文被改写。请先另存冲突内容，核对 DECISIONS.last.md 恢复原文，再追加新编号。");
            string tail=text.Substring(expected.Length).Replace("\r\n","\n").Replace('\r','\n');
            Require(expected.EndsWith("\n")||tail.StartsWith("\n"),"决策必须另起一行。");
            int next=MaxDecisionNumber(expected)+1, count=0;
            foreach(var line in tail.Split('\n')) {
                if(String.IsNullOrWhiteSpace(line))continue;
                if(count>0 && !Regex.IsMatch(line,@"^\s*(?:-\s+)?D-\d",RegexOptions.IgnoreCase))continue;
                var match=Regex.Match(line,@"^[ \t]*(?:- )?D-([0-9]{3,8})[ \t]+(\S.*)$");
                Require(match.Success && next<=99999999 && match.Groups[1].Value==next.ToString("000"),
                    "请逐行追加非空决策，下一编号 D-"+next.ToString("000")+"。");
                next++;count++;
            }
            Require(count>0 && (external||count==1),"请每次追加一条新决策。");
        }
        public void Write(int index,string expected,string text) {
            Change(()=>{
                RequireOwner();
                Require(index>=0 && index<Names.Length && docs[index]==expected,"文档已被外部修改，请先保留草稿再刷新。");
                if(index!=0)ProtectIntake();
                CheckDoc(index,text);
                if(index==1)CheckDecisionAppend(expected,text);
                docs[index]=pending[Names[index]]=text;
                Log("edit",State.Owner,"",Names[index]);
            });
        }
        public void Append(int index, string text)
        {
            Require(index>=0 && index<Names.Length,"未知文档。");
            if (String.IsNullOrWhiteSpace(text)) throw new InvalidOperationException("追加内容不能为空。");
            string current = Docs[index];
            if(index==2){SaveMemory(current,text,null);return;}
            if (index == 1)
            {
                int next = MaxDecisionNumber(current) + 1;
                Write(index, current, current + (current.EndsWith("\n")?"\n":"\n\n") + "D-" + next.ToString("000") + " " + text + "\n");
            }
            else Write(index, current, current.TrimEnd() + "\n\n- " + text.Trim() + "\n");
        }

        public string[] Changes(int index) {
            if(!State.Baseline.ContainsKey(Names[index])) return new string[0];
            var before=State.Baseline[Names[index]].Replace("\r\n","\n").Split('\n');
            var after=docs[index].Replace("\r\n","\n").Split('\n');
            int start=0,b=before.Length,a=after.Length;
            while(start<b && start<a && before[start]==after[start])start++;
            while(b>start && a>start && before[b-1]==after[a-1]){b--;a--;}
            var result=new List<string>();
            if((long)(a-start)*(b-start)>1000000) {
                result.AddRange(before.Skip(start).Take(b-start).Select(s=>"- "+s));
                result.AddRange(after.Skip(start).Take(a-start).Select(s=>"+ "+s));return result.ToArray();
            }
            int n=b-start,m=a-start;
            var common=new int[n+1,m+1];
            for(int i=n-1;i>=0;i--)for(int k=m-1;k>=0;k--)
                common[i,k]=before[i+start]==after[k+start]?1+common[i+1,k+1]:Math.Max(common[i+1,k],common[i,k+1]);
            int x=0,y=0;
            while(x<n || y<m) {
                if(x<n && y<m && before[x+start]==after[y+start]){x++;y++;}
                else if(y==m || x<n && common[x+1,y]>=common[x,y+1])result.Add("- "+before[start+x++]);
                else result.Add("+ "+after[start+y++]);
            }
            return result.ToArray();
        }
        public string ImportMemory(string markdownPath) {
            var file=Snapshot.Full(markdownPath);
            Require(Path.GetExtension(file).Equals(".md",StringComparison.OrdinalIgnoreCase) && !Snapshot.PrivateFolder(file) && !Snapshot.PrivateFile(file)
                && !file.Contains(".workbench"+Path.DirectorySeparatorChar) && File.Exists(file) && new FileInfo(file).Length<=80000,"请选择普通目录内的短 Markdown 笔记。");
            string text=ReadText(file);
            TextCheck(text,"记忆摘录",20000);
            return text;
        }
        public string Prompt(bool closing) {return Guide(closing);}
        private string ComposePrompt(bool closing) {
            RequireOwner();
            string start="请核对当前项目为 "+root+"，分支为 "+State.Branch+"，本轮由 "+State.Owner+" 负责 "+Active.Title+"。\n";
            if(closing)return start+"请暂停新改动，更新 .workbench/HANDOFF.md 的已完成、改动文件、未解决和下一步四栏（800 字符内）。请将经验证的经验写入 .workbench/MEMORY_POOL.md，新决策从 D-"+(MaxDecisionNumber(docs[1])+1).ToString("000")+" 开始另起一行追加至 .workbench/DECISIONS.md，保留已有原文。列出实测结果及未测项，然后停止写入。";
            string inbox=WorkflowInbox(State.Owner);
            var mail=Mail();
            int count=mail.Count(m=>m.InBranch && !m.Handled && m.To==State.Owner);
            string messageHint=count>0?" 本分支有 "+count+" 条给你的待处理传话。仅核对当前分支的记录，完整列表见 Patter 传话页。历史原件 .workbench/"+inbox+" 不代表本轮待办。":
                mail.Any(m=>m.To==State.Owner&&!m.InBranch)?" .workbench/"+inbox+" 含其他分支或导入的历史记录，请勿当成本轮待办。":"";
            return start+"先读 AGENTS.md、.workbench/HANDOFF.md、.workbench/DECISIONS.md、.workbench/MEMORY_POOL.md。"+messageHint+
                "经验有修正时，按修正后的记录核实，旧条目只作历史参考。"+
                (String.IsNullOrEmpty(Active.PacketHash)?"":"核对 .workbench/RELAY_PACKET.md 的本轮重点、接手清单与冻结摘要 .workbench/ARCHIVE/"+State.PacketId+".summary.md，快照 "+State.Snapshot+"。摘录不完整时以项目原文为准。")+
                "\n先抽查一项已完成的改动或核对初始项目，说明验证依据或差异。等我在工作台确认后再改文件。遇到冲突先问我。停工前更新交接单。";
        }
    }
}
