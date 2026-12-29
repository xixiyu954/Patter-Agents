// Patter Studio's private, one-request adapter to the same desktop engine.
// No command-line arguments, listening sockets, project commands or automatic sends.
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using Relay;

internal sealed class Request {
    public string action {get;set;}
    public string root {get;set;}
    public string revision {get;set;}
    public string body {get;set;}
    public string agent {get;set;}
    public string parent {get;set;}
    public string reason {get;set;}
    public string steps {get;set;}
    public string expected {get;set;}
    public string evidence {get;set;}
    public string summary {get;set;}
    public string hash {get;set;}
    public string mailIds {get;set;}
    public string sha {get;set;}
    public string baseline {get;set;}
    public string file {get;set;}
    public string notePath {get;set;}
    public long client {get;set;}
    public string caption {get;set;}
    public long owner {get;set;}
    public int minWidth {get;set;}
    public string placement {get;set;}
    public int? percent {get;set;}
    public string scope {get;set;}
    public string refId {get;set;}
    public int offset {get;set;}
    public string picks {get;set;}
}
internal static class RelayHost {
    static object Node(WorkflowNode node) {
        if(node==null)return null;
        return new {node.Id,node.ParentId,node.Agent,node.Title,node.Status,node.Progress,node.Blocker,node.Summary,node.UpdatedAt,
            node.PacketHash,node.Reason,node.IntakeVerified,node.NextSteps,node.Evidence};
    }
    static object View(Project p,string guide,object archive=null,object windows=null,string placement=null,string excerpt=null,string[] preloadedHistory=null) {
        string[] docs=p.Docs;
        var review=p.State.Phase=="review";
        var diff=Enumerable.Range(0,3).Select(i=>review?String.Join("\n",p.Changes(i)):"").ToArray();
        string original;
        bool ready=p.State.Baseline.TryGetValue("HANDOFF.md",out original) && original.Trim()!=docs[0].Trim();
        var events=p.Events.Where(e=>e.Kind!="reply_link" && e.Kind!="memory_source").ToArray();
        var mail=p.Mail();
        string intakePacket="",packet="",summary;
        bool packetChanged=false,summaryChanged=false;
        if(p.State.Phase=="working" && p.Active.HumanConfirmed && !String.IsNullOrEmpty(p.Active.PacketHash)) {
            intakePacket=p.ReviewText(false,out packetChanged);
        }
        var counts=Project.Agents.ToDictionary(agent=>agent,agent=>mail.Count(m=>m.To==agent&&m.InBranch&&!m.Handled));
        var history=(preloadedHistory??p.History()).Take(40).ToArray();
        bool incoming=review||(p.Active!=null && p.Active.Status=="queued");
        if(incoming){
            packet=p.ReviewText(false,out packetChanged);
            summary=p.ReviewText(true,out summaryChanged);
        }else summary=p.Summary;
        var frozen=incoming && history.Any(line=>line.StartsWith(p.State.Snapshot+" "))
            ? Snapshot.Read(p.Root,p.State.Snapshot,".workbench/HANDOFF.md") : "";
        var hashes=review?p.State.ReviewHashes:p.State.ApprovedHashes;
        bool reviewChanged=incoming && (packetChanged || summaryChanged || frozen!=docs[0] || !(history.FirstOrDefault()??"").StartsWith(p.State.Snapshot+" ") ||
            !new[]{"HANDOFF.md","DECISIONS.md","MEMORY_POOL.md"}.Select((name,i)=>hashes.ContainsKey(name)&&hashes[name]==Project.Hash(docs[i])).All(v=>v));
        int unmatched=0;
        var artifacts=incoming ? Snapshot.ListedArtifacts(p.Root,p.State.Snapshot,frozen,out unmatched) : new string[0];
        return new {
            root=p.Root, branch=p.State.Branch, revision=p.ViewRevision, phase=p.State.Phase, owner=p.State.Owner,
            handoffReady=ready,archive=archive,windows=windows,placement=placement,excerpt=excerpt,
            history=history.Select(line=>new {sha=line.Substring(0,40),name=line.Substring(41).Replace("Relay snapshot · ","")}),
            artifacts=artifacts,unmatchedArtifacts=unmatched,frozenHandoff=frozen,reviewChanged=reviewChanged,eventCount=events.Length,
            events=events.Reverse().Take(180).Select(e=>new {e.Id,e.Kind,e.At,e.NodeId,e.From,e.To,e.Payload}),
            closing=p.State.Closing, snapshot=p.State.Snapshot, canFinish=p.CanFinish, goal=p.Flow.Goal,
            active=Node(p.Active), count=p.Flow.Nodes.Count,
            nodes=p.Flow.Nodes.AsEnumerable().Reverse().Take(120).Reverse().Select(n=>new {n.Id,n.ParentId,n.Agent,n.Status,n.Title,n.Progress,n.Blocker,n.Summary,n.UpdatedAt,n.Evidence,n.NextSteps}),
            messages=mail.Take(40),messageCount=mail.Count,pendingFor=counts,needsIntake=p.NeedsIntake,intakePacket=intakePacket,
            pendingCount=p.Active==null?0:counts[p.Active.Agent],
            pendingByNode=mail.Where(m=>p.Active!=null && m.InBranch && !m.Handled && m.To==p.Active.Agent)
                .GroupBy(m=>m.NodeId).ToDictionary(g=>g.Key,g=>g.Count()),
            pendingPreview=mail.Count>40&&p.Active!=null?mail.Where(m=>m.InBranch&&!m.Handled&&m.To==p.Active.Agent).Take(40):null,
            lastCheck=events.LastOrDefault(e=>e.NodeId==p.Flow.ActiveId && (e.Kind=="check_passed"||e.Kind=="check_failed")),
            handoff=docs[0],decisions=RelayText.Tail(docs[1],12000),memory=RelayText.Tail(docs[2],12000),effectiveMemory=RelayText.Tail(p.EffectiveMemory(),12000),
            summary=RelayText.Prefix(summary,64000),summaryStale=p.SummaryStale,packet=packet,packetChanged=packetChanged,
            diff=diff,guide=guide,
            demo=File.Exists(Path.Combine(p.Root,"RELAY-DEMO.txt"))
        };
    }
    static Project Demo(string root){
        if(Directory.Exists(root)||File.Exists(root))throw new InvalidOperationException("示例已存在，请重试。");
        var p=Project.Open(root);
        File.WriteAllText(Path.Combine(root,"RELAY-DEMO.txt"),"独立示例，进度与测试均为模拟数据。");
        File.WriteAllText(Path.Combine(root,"README.md"),"# Atlas\n\n为搜索结果增加批量导出。");
        p.Begin("Antigravity","搜索结果批量导出","");
        p.Progress(40,"已确认导出字段");
        p.Append(1,"导出列顺序与列表保持一致。");
        p.Append(2,"测试数据包含空标签、中文和逗号。");
        p.Message("Codex","请核对空标签对分页的影响。");
        p.Write(0,p.Docs[0],"## 已完成\n确认导出字段\n## 改动文件\nREADME.md\n## 未解决\n分页边界\n## 下一步\n复测分页");
        var first=p.Active.Id;
        p.Transfer("Codex","stage","已确认导出字段","复测分页","对照字段表");
        p.Confirm(p.Active.PacketHash);
        p.Start("Codex");
        p.RecordCheck("示例字段已核对",true);
        p.Write(0,p.Docs[0],"## 已完成\n复测分页\n## 改动文件\nREADME.md\n## 未解决\n大文件导出\n## 下一步\n准备脱敏样本");
        p.Message("Claude Code","大文件测试请保留标题行，核对导出总数。");
        p.Finish("分页测试通过（演示）");p.Confirm(p.Active.PacketHash);
        p.Begin("Claude Code","验证大文件导出",first);
        p.Progress(68,"小批量导出通过，等待长表样本");
        p.Block("缺少 10 万行脱敏样本，尚未验证分批导出。");
        p.Write(0,p.Docs[0],"## 已完成\n复核导出顺序\n## 改动文件\nREADME.md\n## 未解决\n缺少大文件样本\n## 下一步\n准备脱敏数据并复核行数");
        return p;
    }
    static object Invoke(Request a){
        // Restoring the user's layout must still work if the project was moved
        // or changed by the other editor. No project files are accessed here.
        if(a.action=="restore"){
            var other=Desktop.Windows(a.agent).FirstOrDefault(w=>w.Handle.ToInt64()==a.client);
            Desktop.ResetPair(other,new IntPtr(a.owner),a.placement);
            return new {restored=true};
        }
        if(a.action=="demo")return View(Demo(a.root),null);
        if(a.action=="init")return View(Project.Open(a.root),null);
        Project p=Project.Existing(a.root);
        if(a.action=="status")return View(p,null);
        p.ExpectedView=a.revision;
        if(p.ViewRevision!=a.revision)throw new InvalidOperationException("项目记录或共享文档已更新，请刷新后核对。");
        string guide=null;
        switch(a.action) {
            case "lookup":return p.Lookup(a.scope,a.body,a.agent,a.offset,a.refId,a.hash,a.picks,a.mailIds);
            case "handle":case "reopen":p.Receipt(a.refId,a.action=="handle");break;
            case "index":p.Reindex();break;
            case "journal":
                var records=p.Events.Where(e=>e.Kind!="reply_link" && e.Kind!="memory_source").Reverse().ToArray();
                if(a.offset<0 || a.offset>records.Length)throw new InvalidOperationException("记录范围已变化，请刷新。");
                return new {total=records.Length,rows=records.Skip(a.offset).Take(120).Select(e=>new {e.Id,e.Kind,e.At,e.NodeId,e.From,e.To,e.Payload})};
            case "source":return p.CompareSource(a.sha,a.file,a.baseline);
            case "snapshot":
                if(String.IsNullOrEmpty(a.sha)||a.sha.Length!=40)throw new InvalidOperationException("请选择有效的快照。");
                string[] snapshotHistory;
                var snapshotDocs=p.ReadSnapshotDocs(a.sha,out snapshotHistory);
                return View(p,null,new {sha=a.sha,docs=snapshotDocs},preloadedHistory:snapshotHistory);
            case "note":
                if(p.State.Phase!="working")throw new InvalidOperationException("请先领取任务。");
                return View(p,null,excerpt:p.ImportMemory(a.notePath));
            case "windows":
                return View(p,null,windows:Desktop.Windows(a.agent).Take(30).Select(w=>new{client=w.Handle.ToInt64(),caption=w.Title}).ToArray());
            case "focus":case "dock":
                var client=Desktop.Windows(a.agent).FirstOrDefault(w=>w.Handle.ToInt64()==a.client && w.Title==a.caption);
                if(client==null)throw new InvalidOperationException("窗口已变化，请重新查找。");
                if(a.action=="dock")return View(p,null,placement:Desktop.TilePair(client,new IntPtr(a.owner),a.minWidth));
                if(!Desktop.Focus(client))throw new InvalidOperationException("系统未切换窗口，请手动切换。");
                return View(p,null);
            case "start":p.Begin(a.agent,a.body??"",a.parent??"");break;
            case "pass":p.RecordCheck(a.body,true);break;
            case "fail":p.RecordCheck(a.body,false);break;
            case "progress":p.Progress(a.percent??-1,a.body);break;
            case "block":p.Block(a.body);break;
            case "resolve":p.Resolve();break;
            case "message":p.Message(a.agent,a.body,a.refId);break;
            case "decision":p.Append(1,a.body);break;
            case "memory":if(a.refId==null)p.Append(2,a.body);else p.CiteMail(a.refId,a.body);break;
            case "correct":p.CorrectMemory(a.hash,a.body);break;
            case "handoff":p.Write(0,a.expected,a.body);break;
            case "transfer":p.Transfer(a.agent,a.reason,a.summary,a.steps,a.evidence??"",a.picks,a.mailIds);break;
            case "finish":p.Finish(a.evidence,a.picks);break;
            case "freeze":p.Freeze(a.picks);break;
            case "release":p.Release();break;
            case "revise":p.Revise();break;
            case "verify":p.Verify();break;
            case "guide":case "stop":guide=p.Guide(a.action=="stop");break;
            case "confirm":
                p.Confirm(a.hash);break;
            default:throw new InvalidOperationException("无法识别该操作。");
        }
        return View(p,guide);
    }
    public static void Main(){
        if(!Console.IsInputRedirected || !Console.IsOutputRedirected)return;
        var json=new JavaScriptSerializer{MaxJsonLength=8*1024*1024};
        var utf8=new UTF8Encoding(false,true);
        using(var input=new StreamReader(Console.OpenStandardInput(),utf8))
        using(var output=new StreamWriter(Console.OpenStandardOutput(),utf8)){
            LibGit2Sharp.GlobalSettings.NativeLibraryPath=AppDomain.CurrentDomain.BaseDirectory;
            if(Environment.GetEnvironmentVariable("PATTER_RELAY_READER")=="1"){
                // A pipe has exactly one initial operation. Thereafter only read
                // snapshots of the exact original root, rechecking every revision.
                string root=null, line;
                while((line=input.ReadLine())!=null){
                    try {
                        var r=json.Deserialize<Request>(line);
                        bool read=r.action=="snapshot" || r.action=="source" || r.action=="journal";
                        if(String.IsNullOrEmpty(r.root) || (root==null
                           ? !read && r.action!="init" && r.action!="demo" && r.action!="status"
                           : !read || !String.Equals(root,r.root,StringComparison.Ordinal)))return;
                        root=r.root;
                        output.WriteLine(json.Serialize(new {ok=true,data=Invoke(r)}));
                    } catch(InvalidOperationException e) {
                        output.WriteLine(json.Serialize(new {ok=false,error=e.Message}));
                    } catch(Exception) {
                        output.WriteLine(json.Serialize(new {ok=false,error="读取失败，请核对项目文件及权限。"}));
                    }
                    output.Flush();
                }
                return;
            }
            try {
                var request=json.Deserialize<Request>(input.ReadToEnd());
                output.Write(json.Serialize(new {ok=true,data=Invoke(request)}));
            } catch(InvalidOperationException e) {
                output.Write(json.Serialize(new {ok=false,error=e.Message}));
            } catch(Exception) {
                output.Write(json.Serialize(new {ok=false,error="无法读取项目，请检查文件、权限与目标目录后刷新。"}));
            }
        }
    }
}
