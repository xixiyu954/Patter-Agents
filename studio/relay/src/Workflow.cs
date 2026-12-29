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
    public sealed class WorkflowNode
    {
        public string Id { get; set; }
        public string ParentId { get; set; }
        public string Title { get; set; }
        public string Agent { get; set; }
        public string Status { get; set; }
        // Human-entered or externally observed progress. The workbench never
        // infers this from a private client session.
        public int Progress { get; set; }
        // A handoff cannot be started until the person reviews and confirms its packet.
        public bool HumanConfirmed { get; set; }
        public string Branch { get; set; }
        public string Reason { get; set; }
        public string Summary { get; set; }
        public string Blocker { get; set; }
        public string CreatedAt { get; set; }
        public string UpdatedAt { get; set; }
        public string PacketHash { get; set; }
        public List<string> NextSteps { get; set; }
        public List<string> Evidence { get; set; }
        public List<string> Children { get; set; }
        public bool IntakeVerified { get; set; }
    }

    public sealed class WorkflowState
    {
        public int Schema { get; set; }
        public string Goal { get; set; }
        public string ActiveId { get; set; }
        public string CreatedAt { get; set; }
        public List<WorkflowNode> Nodes { get; set; }
    }

    public sealed class WorkflowEvent
    {
        public string Id { get; set; }
        public string Kind { get; set; }
        public string NodeId { get; set; }
        public string From { get; set; }
        public string To { get; set; }
        public string At { get; set; }
        public string Payload { get; set; }
        public string PreviousHash { get; set; }
        public string Hash { get; set; }
    }

    public sealed partial class Project
    {
        private WorkflowNode Add(string agent,string title,string parent,string status) {
            ValidateAgent(agent);
            TextCheck(title,"任务名称",160);
            var node=new WorkflowNode{ Id="N-"+(Flow.Nodes.Count+1).ToString("000"),Agent=agent,Title=title,ParentId=parent??"",
                Branch=State.Branch,Status=status,CreatedAt=Now(),UpdatedAt=Now(),NextSteps=new List<string>(),Evidence=new List<string>(),Children=new List<string>() };
            if(!String.IsNullOrEmpty(parent)) Find(parent).Children.Add(node.Id);
            Flow.Nodes.Add(node);Flow.ActiveId=node.Id;return node;
        }
        private WorkflowNode Find(string id) {
            var node=Flow.Nodes.SingleOrDefault(n=>n.Id==id);
            Require(node!=null,"找不到指定节点。");return node;
        }
        public void Start(string agent) { Begin(agent,"",""); }
        public void Begin(string agent,string title,string parent) {
            Change(()=>{
                ValidateAgent(agent);
                Require(State.Phase=="ready","请先完成审核。");
                for(int i=0;i<docs.Length;i++) TextCheck(docs[i],Names[i],250000);
                CaptureContentBaseline(State.ApprovedHashes.Count>0?ValidateBundle():null);
                if(Active!=null && Active.Status=="queued") {
                    Require(Active.HumanConfirmed && Active.Agent==agent && String.IsNullOrEmpty(title) && String.IsNullOrEmpty(parent),"请按已复核的目标接手。");
                    Find(Active.ParentId).Status="passed";
                    Active.Status=String.IsNullOrWhiteSpace(Active.Blocker)?"working":"blocked";
                } else {
                    if(Flow.Nodes.Count==0 && !String.IsNullOrWhiteSpace(title))Flow.Goal=title;
                    Add(agent,String.IsNullOrWhiteSpace(title)?Flow.Goal:title,parent,"working").HumanConfirmed=true;
                }
                State.Baseline=Names.Select((n,i)=>new{k=n,v=docs[i]}).ToDictionary(x=>x.k,x=>x.v);
                State.Owner=agent; State.Phase="working";
                Log("started","本人",agent,Active.Title);
            });
        }
        public void Release() {
            Change(()=>{
                RequireOwner();
                Require(Names.Select((n,i)=>docs[i]==State.Baseline[n]).All(x=>x),"文档已修改，需要先冻结。");
                EnsureContentUnchanged();
                Require(events.Last().Kind=="started","本轮已有记录，需要先冻结。");
                if(State.ApprovedHashes.Count>0 && !String.IsNullOrEmpty(Active.PacketHash))ValidateBundle();
                if(!String.IsNullOrEmpty(Active.PacketHash)) {
                    Active.Status="queued";Find(Active.ParentId).Status="handoff_wait";
                } else { Active.Status="cancelled"; State.ApprovedHashes.Clear(); }
                State.Owner="";State.Phase="ready";Log("released",Active.Agent,"","撤销领取");
            });
        }
        public void Progress(int percent,string note) {
            Change(()=>{
                RequireOwner(); Require(percent>=0 && percent<=99,"进度范围是 0 至 99，审核结项后才记为 100%。");
                TextCheck(note,"进展",1500); Active.Progress=percent;Active.Summary=note;
                Log("progress",State.Owner,"",percent+"% · "+note);
            });
        }
        public void RecordCheck(string note,bool passed) {
            Change(()=>{
                RequireOwner(); Require(Active.Status=="working","请先处理当前阻塞，再记录抽查结果。"); TextCheck(note,"抽查结果",1200);
                if(!passed){Active.Blocker=note;Active.Status="blocked";}
                else if(!Active.IntakeVerified) {
                    CheckIntake();
                    Active.IntakeVerified=true;
                }
                Log(passed?"check_passed":"check_failed",State.Owner,"",note);
            });
        }
        public bool CanFinish {
            get {
                if(Active==null || Active.Status=="blocked" || !String.IsNullOrWhiteSpace(Active.Blocker) || !Active.IntakeVerified)return false;
                var last=events.LastOrDefault(e=>e.NodeId==Flow.ActiveId && (e.Kind=="check_passed" || e.Kind=="check_failed" || e.Kind=="blocked" || e.Kind=="revised"));
                return last!=null && last.Kind=="check_passed";
            }
        }
        private void CheckIntake() {
            if(String.IsNullOrEmpty(Active.PacketHash))return;
            Require(Active.HumanConfirmed && Hash(Packet)==Active.PacketHash && ReadText(Local("RELAY_PACKET.json"))==Metadata(),
                "接力包内容变化，请核实原始交接单。");
            CheckArchive();
            if(!Active.IntakeVerified) {
                var files=json.Deserialize<List<Snapshot.FileData>>(ReadText(Local("ARCHIVE/"+State.PacketId+".index.json")));
                ValidateSnapshot(files);
            }
        }
        public void Block(string reason) {
            Change(()=>{
                RequireOwner();TextCheck(reason,"阻塞原因",1200);
                Active.Blocker=reason;Active.Status="blocked";Log("blocked",State.Owner,"",reason);
            });
        }
        public void Resolve() {
            Change(()=>{
                RequireOwner();Require(Active.Status=="blocked","当前没有阻塞。");
                Log("resolved",State.Owner,"",Active.Blocker);Active.Status="working";Active.Blocker="";
            });
        }
        private static string WorkflowInbox(string agent){ ValidateAgent(agent);return "MESSAGES/"+agent.ToLowerInvariant().Replace(" ","-")+".md"; }
        public void Message(string agent,string body,string refId=null) {
            Change(()=>{
                RequireOwner();ProtectIntake();ValidateAgent(agent);Require(agent!=State.Owner,"请选择另一位接收者。");TextCheck(body,"传话",4000);
                bool reply=!String.IsNullOrEmpty(refId);
                if(reply)Require(Mail().Any(m=>m.Id==refId && m.InBranch && m.To==State.Owner && m.From==agent),"请回复本分支的原发送者。");
                string name=WorkflowInbox(agent);
                string text=File.Exists(Local(name))? ReadText(Local(name)):"";
                string next=text+"\n## "+Active.Id+" · "+State.Owner+" → "+agent+" · "+Now()+(reply?" · 回复 #"+refId:"")+"\n\n"+body+"\n";
                TextCheck(next,"收件箱",500000);
                pending[name]=next;Log("message",State.Owner,agent,body);
                if(reply)Log("reply_link",State.Owner,agent,events.Last().Id+" "+refId);
            });
        }
        private static List<string> Lines(string text) {
            return (text??"").Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Where(s=>s.Trim().Length>0).ToList();
        }
        private Dictionary<string,string> DocHashes() { return Names.Select((n,i)=>new{k=n,v=Hash(docs[i])}).ToDictionary(k=>k.k,k=>k.v); }
        public string Freeze(string picks=null) { return Capture("","checkpoint","","","",false,picks); }
        public string Finish(string evidence,string picks=null) { return Capture("","completed","","",evidence,true,picks); }
        public string Transfer(string target,string reason,string summary,string steps,string evidence,string picks=null,string mailIds=null) {
            ValidateAgent(target);return Capture(target,reason,summary,steps,evidence,false,picks,mailIds);
        }
        private string Capture(string target,string reason,string summary,string steps,string evidence,bool closing,string picks,string mailIds=null) {
            Change(()=>{
                RequireOwner();
                var source=Active;
                var selected=ResolvePicks(picks,Notes());
                string recipient=target==""?source.Agent:target;
                var incoming=Incoming(recipient);
                string excerpt=Excerpt(selected,incoming,SelectMail(incoming,mailIds),recipient);
                for(int i=0;i<docs.Length;i++)CheckDoc(i,docs[i]);
                Require(State.Baseline[Names[0]].Trim()!=docs[0].Trim(),"请先更新交接单，写明已完成与未解决事项。");
                if(closing) {
                    Require(source.Status!="blocked","请先解除阻塞再完成任务。");
                    Require(CanFinish,"请在工作概览核验现场，记录抽查通过后再结项。");
                    TextCheck(evidence,"完成证据",4000);
                }
                if(target!="") {
                    Require(target!=State.Owner,"请选另一位接手者。");
                    TextCheck(reason,"原因",100); TextCheck(summary,"本轮摘要",1500);TextCheck(steps,"下一步",3000);
                }
                if(!String.IsNullOrEmpty(evidence))TextCheck(evidence,"证据",4000);
                var data=Snapshot.Inspect(root,CheckFile);
                Require(ReadDocs().SequenceEqual(docs),"读取期间文档已变化，请刷新。");
                State.Snapshot=Snapshot.CommitFiles(root,source.Agent,data,State.Branch,true);
                publish=()=>{Snapshot.Match(root,data);Snapshot.Publish(root,State.Branch,State.Snapshot);};
                State.Phase="review";State.Owner=""; State.Closing=closing;State.ReviewHashes=DocHashes();State.ApprovedHashes.Clear();
                source.Evidence=Lines(evidence);
                source.Status=target==""?"review":"handoff_wait";
                if(target!="") {
                    source.Summary=summary;
                    var child=Add(target,source.Title,source.Id,"queued");child.Progress=source.Progress;child.NextSteps=Lines(steps);
                    child.Summary=summary;child.Blocker=source.Blocker;child.Evidence=Lines(evidence);
                }
                Active.Reason=reason; Active.HumanConfirmed=false;
                Log("handoff",source.Agent,target,reason+" · "+State.Snapshot);
                WriteBundle(data,source,selected,excerpt);
            });
            return State.Snapshot;
        }
        public void Approve() {
            Require(Active!=null && Active.Status=="review" && !State.Closing,"请先核对当前接力包。");Confirm(Active.PacketHash);
        }
        public void Confirm(string expected) {
            Change(()=>{
                Require(State.Phase=="review" && !String.IsNullOrEmpty(expected) && Active.PacketHash==expected,"接力包已变化，请重新核对。");
                ValidateBundle();
                if(State.Closing)Require(CanFinish,"请退回修订，解除阻塞并重新核验后再结项。");
                Active.HumanConfirmed=true;
                if(Active.Status=="review") {
                    Active.Status=State.Closing?"done":"checkpoint";
                    if(State.Closing)Active.Progress=100;
                }
                State.Phase="ready";State.ApprovedHashes=State.ReviewHashes;State.ReviewHashes=new Dictionary<string,string>();
                pending["RELAY_PACKET.json"]=Metadata();
                pending["ARCHIVE/"+State.PacketId+".confirmed.json"]=Metadata();
                Log("confirmed","本人",Active.Agent,expected);
            });
        }
        public void Revise() {
            Change(()=>{
                Require(State.Phase=="review" || (State.Phase=="ready" && State.ApprovedHashes.Count>0 && Active!=null && Active.Status!="cancelled"),"没有可退回的审核。");
                if(Active.Status=="queued") {
                    Active.Status="cancelled";Active.HumanConfirmed=false; Flow.ActiveId=Active.ParentId;
                }
                Active.Status=String.IsNullOrEmpty(Active.Blocker)?"working":"blocked";
                if(Active.Progress==100)Active.Progress=99;
                Active.HumanConfirmed=true;Active.PacketHash="";
                State.Owner=Active.Agent;State.Phase="working";State.ReviewHashes.Clear();State.ApprovedHashes.Clear();
                CaptureContentBaseline();
                State.Closing=false;
                Log("revised","本人",Active.Agent,"退回修订");
            });
        }
        private string Timeline() {
            var s=new StringBuilder("# "+Flow.Goal+"\n\n");
            foreach(var n in Flow.Nodes)
                s.AppendLine("- "+(String.IsNullOrEmpty(n.ParentId)?"":n.ParentId+" → ")+n.Id+" · "+n.Agent+" · "+n.Title+" · "+n.Progress+"% · "+n.Status+
                    (String.IsNullOrEmpty(n.Blocker)?"":" · "+n.Blocker));
            s.AppendLine("\n## 事件");
            foreach(var e in events)s.AppendLine("- "+e.At+" · "+e.NodeId+" · "+e.Kind+" · "+e.Payload);
            return s.ToString();
        }
        private string Metadata() {
            return json.Serialize(new {schema=2,packet_id=State.PacketId,node_id=Active.Id,parent_id=Active.ParentId,to_agent=Active.Agent,
                reason=Active.Reason,branch=State.Branch,snapshot=State.Snapshot,packet_sha256=Active.PacketHash,
                index_sha256=State.ManifestHash,summary_sha256=State.SummaryHash,human_confirmed=Active.HumanConfirmed});
        }
        private static string RenderIndex(List<Snapshot.FileData> data) {
            return "# 上下文索引 · "+data.Count+" 个文件\n\n"+String.Join("\n",data.Select(d=>"- "+d.Relative+"   "+d.Digest.Substring(0,12)+"  "+d.Heading));
        }
        private string ChangesSinceLast(List<Snapshot.FileData> data) {
            if(String.IsNullOrEmpty(State.PacketId))return "首份基线。后续冻结会列出新增、修改和移除的文件。";
            string file=Local("ARCHIVE/"+State.PacketId+".index.json");
            if(!File.Exists(file))return "上一份索引缺失，未进行文件对比。";
            var raw=ReadText(file);
            if(Hash(raw)!=State.ManifestHash)return "上一份索引校验未通过，未比较。";
            var old=json.Deserialize<List<Snapshot.FileData>>(raw).ToDictionary(d=>d.Relative,d=>d.Digest);
            var changes=new List<string>();
            foreach(var item in data) {
                string digest;
                if(!old.TryGetValue(item.Relative,out digest))changes.Add("+ "+item.Relative);
                else if(digest!=item.Digest)changes.Add("~ "+item.Relative);
                old.Remove(item.Relative);
            }
            foreach(var removed in old.Keys.OrderBy(x=>x))changes.Add("- "+removed);
            return "与上次冻结相比有 "+changes.Count+" 处文件变动"+(changes.Count>80?"（前 80 处）":"")+"\n"+String.Join("\n",changes.Take(80));
        }
        // Keep the incoming node's original steps as history. Only an explicit
        // transfer uses that new child's plan. Local checkpoints use today's list.
        private string RemainingSteps() {
            if(Active.Status=="queued")return String.Join("\n",Active.NextSteps);
            var parts=Regex.Split(docs[0].Replace("\r\n","\n"),@"(?m)^##[ \t]+下一步[ \t]*$");
            if(parts.Length!=2)return "请核对交接单中的下一步。";
            string body=parts[1];
            if(Regex.IsMatch(body,@"(?m)^\s*(?:~{3}|\x60{3})"))return body.Trim();
            var rows=new List<string>();
            foreach(var line in body.Split('\n')){
                if(String.IsNullOrWhiteSpace(line))continue;
                var m=Regex.Match(line,@"^(\s*)((?:[-*+]|\d+[.)])\s+)?(?:\[([ xX])\]\s+)?(.+?)\s*$");
                if(!m.Success||(m.Groups[1].Length>0&&m.Groups[2].Length==0))return body.Trim();
                if(m.Groups[3].Value.Trim().Length!=0)continue;
                string prefix=m.Groups[2].Value;
                rows.Add((prefix.Length>0&&Char.IsDigit(prefix[0])?prefix:"")+m.Groups[4].Value);
            }
            return String.Join("\n",rows);
        }
        private string Context(WorkflowNode source,List<Snapshot.FileData> data,List<RelayNote> picked) {
            var groups=data.GroupBy(d=>d.Relative.Split('/')[0]).OrderByDescending(g=>g.Count()).Take(12).Select(g=>g.Key+" ("+g.Count()+")");
            var docsList=data.Where(d=>!String.IsNullOrWhiteSpace(d.Heading) && !d.Relative.StartsWith(".workbench/"))
                .Take(12).Select(d=>"- "+d.Relative+"   "+d.Heading);
            var checks=events.Where(e=>e.NodeId==source.Id && e.Kind.StartsWith("check_")).Reverse().Take(4).Reverse()
                .Select(e=>(e.Kind=="check_passed"?"抽查通过  ":"抽查不符  ")+e.Payload);
            var chain=new Stack<string>();
            var byId=Flow.Nodes.ToDictionary(n=>n.Id);
            var cursor=Active;
            for(int i=0;i<Flow.Nodes.Count && cursor!=null;i++){
                chain.Push(cursor.Id+" "+cursor.Agent);
                if(!byId.TryGetValue(cursor.ParentId??"",out cursor))break;
            }
            var sb=new StringBuilder("# 项目上下文\n\n## Task Overview · 任务\n");
            sb.AppendLine(Flow.Goal+"  /  "+source.Title).AppendLine(String.Join(" → ",chain));
            sb.AppendLine("\n## Current State · 当前进度").AppendLine(source.Agent+" · "+source.Progress+"%").AppendLine(source.Summary);
            if(!String.IsNullOrWhiteSpace(source.Blocker))sb.AppendLine("阻塞  "+source.Blocker);
            sb.AppendLine(docs[0]).AppendLine(String.Join("\n",checks)).AppendLine(ChangesSinceLast(data));
            sb.AppendLine("\n## Important Discoveries · 决策与记忆摘录").AppendLine(Discoveries(picked));
            string steps=RemainingSteps();
            sb.AppendLine("\n## Next Steps · 接下来").AppendLine(steps.Length>0?steps:"清单已全部勾选。");
            sb.AppendLine("\n## Context to Preserve · 原始依据").AppendLine(State.Branch+" · "+data.Count+" 份文件")
                .AppendLine(String.Join(" · ",groups)).AppendLine(String.Join("\n",docsList))
                .AppendLine("请先验证证据。完整文件索引见 CONTEXT_INDEX.md，决策和记忆以原件为准。");
            return sb.ToString();
        }
        private void StoreContext(List<Snapshot.FileData> data,WorkflowNode source,List<RelayNote> picked) {
            pending["CONTEXT_INDEX.md"]=RenderIndex(data);
            pending["CONTEXT_INDEX.json"]=json.Serialize(data);
            pending["CONTEXT_SUMMARY.md"]=Context(source,data,picked);
            State.SummaryBasis=SummaryBasis();
        }
        public void Reindex() {
            Change(()=>{
                RequireOwner();
                var data=Snapshot.Inspect(root,CheckFile);
                Snapshot.Match(root,data);
                Log("index",State.Owner,"","更新本地索引和摘要");
                StoreContext(data,Active,new List<RelayNote>());
            });
        }
        private void WriteBundle(List<Snapshot.FileData> data,WorkflowNode source,List<RelayNote> selected,string excerpt) {
            StoreContext(data,source,selected);
            State.ManifestHash=Hash(pending["CONTEXT_INDEX.json"]);
            State.SummaryHash=Hash(pending["CONTEXT_SUMMARY.md"]);
            State.PacketId=Active.Id+"-"+NewId();
            var s=new StringBuilder();
            s.AppendLine("# "+source.Title);
            s.AppendLine("\n"+source.Id+" · "+source.Agent+"  →  "+(Active.Status=="queued"?Active.Agent:"本人审核")+"   /   "+source.Progress+"%");
            s.AppendLine("项目目录 "+root+"\n分支 "+State.Branch+"\n快照 "+State.Snapshot+"\n原因 "+Active.Reason);
            s.AppendLine("\n## 进展\n"+source.Summary+"\n阻塞记录 "+(String.IsNullOrWhiteSpace(source.Blocker)?"无":source.Blocker));
            s.AppendLine("\n## 证据\n"+(source.Evidence.Count==0?"未验证，请先核查":String.Join("\n",source.Evidence)));
            foreach(var check in events.Where(e=>e.NodeId==source.Id && e.Kind.StartsWith("check_")).Reverse().Take(3))
                s.AppendLine((check.Kind=="check_passed"?"抽查通过  ":"抽查不符  ")+check.Payload);
            s.AppendLine("\n"+docs[0]);
            string steps=RemainingSteps();
            if(steps.Length>0)s.AppendLine("\n## 接手清单\n"+steps);
            if(excerpt.Length>0)s.AppendLine("\n"+excerpt);
            s.AppendLine("\n先抽查一项已完成的任务，再继续。完整记录见 .workbench 下的 DECISIONS.md、MEMORY_POOL.md、MESSAGES、EVENTS.jsonl 及 CONTEXT_INDEX.json。");
            string packet=s.ToString();ScanSensitive(packet);
            Active.PacketHash=Hash(packet);
            pending["RELAY_PACKET.md"]=packet;pending["RELAY_PACKET.json"]=Metadata();
            string prefix="ARCHIVE/"+State.PacketId;
            pending[prefix+".md"]=packet;pending[prefix+".json"]=Metadata();
            pending[prefix+".summary.md"]=pending["CONTEXT_SUMMARY.md"];
            pending[prefix+".index.json"]=pending["CONTEXT_INDEX.json"];
        }
        private void CheckArchive() {
            Require(Regex.IsMatch(State.PacketId??"",@"^N-\d+-[a-f0-9]{32}$"),"归档编号不合法。");
            string prefix="ARCHIVE/"+State.PacketId;
            Require(Hash(ReadText(Local(prefix+".md")))==Active.PacketHash &&
                Hash(ReadText(Local(prefix+".summary.md")))==State.SummaryHash &&
                Hash(ReadText(Local(prefix+".index.json")))==State.ManifestHash &&
                ReadText(Local(prefix+(Active.HumanConfirmed?".confirmed.json":".json")))==Metadata(),"历史接力包发生了变化。");
        }
        private List<Snapshot.FileData> ValidateBundle() {
            Require(Active!=null && !String.IsNullOrEmpty(Active.PacketHash) && Hash(Packet)==Active.PacketHash &&
                ReadText(Local("RELAY_PACKET.json"))==Metadata(),"接力包或目标已变更，请退回重新冻结。");
            CheckArchive();
            string index=ReadText(Local("CONTEXT_INDEX.json"));
            Require(Hash(index)==State.ManifestHash && Hash(Summary)==State.SummaryHash,"上下文已变更，请退回重新冻结。");
            var files=json.Deserialize<List<Snapshot.FileData>>(index);
            Require(RenderIndex(files)==Index,"索引展示文件已变更。");
            ValidateSnapshot(files);
            return files;
        }
        private void ValidateSnapshot(List<Snapshot.FileData> files) {
            string latest=Snapshot.History(root).FirstOrDefault();
            Require(Snapshot.Branch(root)==State.Branch && latest!=null && latest.StartsWith(State.Snapshot+" "),"快照或分支已变化，请核对 Git。");
            Snapshot.Match(root,files);
        }
        public void Verify() {
            using(Guard()) {
                ReloadExpected(State.Revision);
                if(State.Phase=="review" || (State.Phase=="ready" && State.ApprovedHashes.Count>0))ValidateBundle();
                if(State.Phase=="working")CheckIntake();
            }
        }
        public string[] History() {return Snapshot.History(root);}
        public string ReadSnapshot(string sha,int index) {
            Require(History().Any(h=>h.StartsWith(sha+" ")) && index>=0 && index<Names.Length,"无效的快照或文档。");
            return Snapshot.Read(root,sha,".workbench/"+Names[index]);
        }
        internal object CompareSource(string sha,string file,string baseline) {
            var list=History();
            int index=Array.FindIndex(list,h=>h.StartsWith(sha+" ",StringComparison.Ordinal));
            Require(sha!=null && sha.Length==40 && index>=0,"无效的快照。");
            if(baseline!=null)Require(baseline.Length==40 && index+1<list.Length && list[index+1].StartsWith(baseline+" ",StringComparison.Ordinal),"请选择该项目相邻的快照。");
            return Snapshot.CompareSource(root,sha,file,baseline,CheckFile);
        }
        public string[] ReadSnapshotDocs(string sha,out string[] history) {
            history=History();
            Require(history.Any(h=>h.StartsWith(sha+" ")),"无效的快照或文档。");
            return Snapshot.ReadMany(root,sha,Names.Select(n=>".workbench/"+n).ToArray());
        }
    }
    public sealed partial class Project {
        public string Guide(bool closing) {
            string revision=State.Revision;
            using(Guard()) {
                ReloadExpected(revision);
                RequireOwner();
                if(!closing)CheckIntake();
                return ComposePrompt(closing);
            }
        }
    }
}
