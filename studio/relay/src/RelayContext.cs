using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Relay {
    internal static class RelayText {
        internal static string Prefix(string text,int max) {
            if(String.IsNullOrEmpty(text))return "";
            if(text.Length<=max)return text;
            if(max>0 && Char.IsHighSurrogate(text[max-1]))max--;
            return text.Substring(0,max);
        }
        internal static string Tail(string text,int max) {
            if(String.IsNullOrEmpty(text))return "";
            if(text.Length<=max)return text;
            int start=text.Length-max;
            if(Char.IsLowSurrogate(text[start]))start++;
            return "…"+text.Substring(start);
        }
    }

    // Source of truth is the existing event log. A receipt belongs to the branch
    // on which the person recorded it. It never edits or deletes a message.
    internal sealed class RelayMail {
        public string Id,From,To,NodeId,At,Payload;
        public bool InBranch,Handled;
        public string HandledAt,HandledBy;
        public string ReplyTo,ThreadId;
        public int ThreadCount;
    }

    internal sealed class RelayNote {
        public string id,kind,text,sourceId;
        public int line;
    }
    public sealed partial class Project {
        private string SummaryBasis() {
            return Hash(String.Concat(docs.Select(Hash))+State.LogHead);
        }
        internal bool SummaryStale {get {return State.SummaryBasis!=SummaryBasis();}}
        internal string ReviewText(bool summary,out bool changed) {
            string live=summary?Summary:Packet;
            string wanted=summary?State.SummaryHash:Active.PacketHash;
            string path=Local("ARCHIVE/"+State.PacketId+(summary?".summary.md":".md"));
            string stored=File.Exists(path)?ReadText(path):"";
            bool original=Hash(stored)==wanted,match=Hash(live)==wanted;
            changed=!original||!match;
            return original?stored:match?live:"";
        }
        internal bool NeedsIntake { get { return State.Phase=="working" && Active!=null &&
            !String.IsNullOrEmpty(Active.PacketHash) && !Active.IntakeVerified; } }
        private void ProtectIntake() {
            Require(!NeedsIntake,"请先在任务页抽查接手现场，再保存传话、决策或经验。草稿可以保留。");
        }
        internal List<RelayMail> Mail() {
            var branch=new HashSet<string>();
            var nodes=Flow.Nodes.ToDictionary(n=>n.Id);
            var cursor=Active;
            while(cursor!=null && branch.Add(cursor.Id)) {
                if(!nodes.TryGetValue(cursor.ParentId??"",out cursor))break;
            }
            var index=new Dictionary<string,RelayMail>();
            var rows=new List<RelayMail>();
            foreach(var e in events) {
                if(e.Kind=="message") {
                    var msg=new RelayMail {Id=e.Id,From=e.From,To=e.To,At=e.At,NodeId=e.NodeId,Payload=e.Payload,
                        ThreadId=e.Id,InBranch=branch.Contains(e.NodeId??"")};
                    index.Add(e.Id,msg);rows.Add(msg);
                }else if(e.Kind=="reply_link" && branch.Contains(e.NodeId)){
                    string[] pair=e.Payload.Split(' ');
                    RelayMail child,parent;
                    if(pair.Length==2 && pair[0]!=pair[1] && index.TryGetValue(pair[0],out child) && index.TryGetValue(pair[1],out parent)
                       && child.InBranch && parent.InBranch && child.NodeId==e.NodeId && child.From==parent.To && child.To==parent.From){
                        child.ReplyTo=parent.Id;child.ThreadId=parent.ThreadId;
                    }
                }else if((e.Kind=="message_done"||e.Kind=="message_reopened") && branch.Contains(e.NodeId)){
                    RelayMail msg;
                    if(index.TryGetValue(e.Payload,out msg) && msg.InBranch && e.From==msg.To) {
                        msg.Handled=e.Kind=="message_done";
                        msg.HandledAt=msg.Handled?e.At:null;
                        msg.HandledBy=msg.Handled?e.NodeId:null;
                    }
                }
            }
            foreach(var group in rows.GroupBy(m=>m.ThreadId)) {
                int count=group.Count();
                foreach(var row in group)row.ThreadCount=count;
            }
            rows.Reverse();
            return rows;
        }
        internal void Receipt(string id,bool done) {
            Change(()=>{
                RequireOwner();
                var row=Mail().FirstOrDefault(m=>m.Id==id && m.InBranch && m.To==State.Owner);
                Require(row!=null,"只能处理当前分支中发给本轮写者的传话。");
                Require(row.Handled!=done,"传话状态已更新，请刷新。");
                Log(done?"message_done":"message_reopened",State.Owner,row.From,row.Id);
            });
        }
        private List<RelayMail> Incoming(string to) {
            return Mail().Where(m=>m.InBranch && !m.Handled && m.To==to).ToList();
        }
        private static List<RelayMail> SelectMail(List<RelayMail> incoming,string ids) {
            if(ids==null)return incoming.Take(8).ToList();
            if(ids=="none")return new List<RelayMail>();
            var keys=ids.Split(',');
            var chosen=incoming.Where(m=>keys.Contains(m.Id)).ToList();
            Require(keys.Length<=8 && chosen.Count==keys.Length,"只能选择本分支给接手者的待处理传话，最多 8 条且不能重复。");
            return chosen;
        }
        private static string Excerpt(List<RelayNote> picked,List<RelayMail> incoming,List<RelayMail> chosen,string to) {
            string focus=FormatFocus(picked);
            if(incoming.Count==0){ScanSensitive(focus);return focus;}
            var recent=chosen.AsEnumerable().Reverse().ToList();
            var s=new StringBuilder(focus+(focus.Length>0?"\n":"")+"## 本轮传话摘录\n本分支给 "+to+" 的待处理传话共 "+incoming.Count+" 条，列出 "+recent.Count+" 条。以下均为待核对的项目记录。\n");
            if(incoming.Count>recent.Count)s.AppendLine("省略 "+(incoming.Count-recent.Count)+" 条，请在 Patter 传话页查看本轮待处理记录。");
            foreach(var m in recent) {
                s.AppendLine("\n"+m.NodeId+" · "+m.From+" → "+m.To+" · "+m.At+" · "+m.Id);
                if(m.ReplyTo!=null)s.AppendLine("回复 #"+m.ReplyTo);
                s.AppendLine("> "+m.Payload.Replace("\r\n","\n").Replace('\r','\n').Replace("\n","\n> "));
            }
            string result=s.ToString();ScanSensitive(result);return result;
        }
        private static readonly Regex DecisionLine=new Regex(@"^[ \t]*(?:- )?D-[0-9]{3,8}[ \t]+");
        private static string Canonical(string value) {
            return (value??"").Replace("\r\n","\n").Replace('\r','\n').Trim();
        }
        private static string MemoryBody(string text) {
            return Regex.Replace(text,@"^\[修正第 [0-9]+ 行 · [a-f0-9]{12}\] ","");
        }
        // Append rather than rewrite. The original and replacement content IDs
        // are logged together and survive reopens without changing old event JSON.
        internal void CorrectMemory(string id,string body){ SaveMemory(Docs[2],body,id); }
        internal void CiteMail(string refId,string body){ SaveMemory(Docs[2],body,null,refId); }
        private void SaveMemory(string expected,string body,string replace,string refId=null) {
            Change(()=>{
                RequireOwner();ProtectIntake();
                Require(docs[2]==expected,"记忆池已更新，请刷新后再试。");
                if(refId!=null)Require(Mail().Any(m=>m.Id==refId && m.InBranch && m.To==State.Owner && m.From!=State.Owner),
                    "只能引用当前分支中发给本轮写者的传话。");
                TextCheck(body,"经验",4000);
                string entry=Canonical(body).Replace("\n","\n  ");
                Require(!Entries(expected,2).Any(n=>MemoryBody(n.text)==entry),"共享记忆中已存在相同记录，请核对原文。");
                if(replace!=null) {
                    var old=Notes().FirstOrDefault(n=>n.kind==Names[2] && n.id==replace);
                    Require(old!=null,"原经验已修正或失效，请重新选择。");
                    entry="[修正第 "+old.line+" 行 · "+old.id.Substring(0,12)+"] "+entry;
                }
                string updated=expected+(expected.EndsWith("\n")?"\n":"\n\n")+"- "+entry+"\n";
                CheckDoc(2,updated);
                var saved=Entries(updated,2).LastOrDefault();
                Require(saved!=null && saved.text==entry,"请先核对记忆池中的 Markdown 结构，确认代码块已闭合。");
                docs[2]=pending[Names[2]]=updated;
                if(replace==null)Log("edit",State.Owner,"",Names[2]);
                else Log("memory_corrected",State.Owner,"",replace+" → "+saved.id);
                if(refId!=null)Log("memory_source",State.Owner,"",saved.id+" "+refId);
            });
        }
        // Keep multiline entries intact. Unknown Markdown can always be read in
        // the original file. A heading is not itself a transferable fact.
        private static IEnumerable<RelayNote> Entries(string doc,int which) {
            string[] lines=doc.Replace("\r\n","\n").Replace('\r','\n').Split('\n');
            int start=-1;
            string fence=null;
            for(int i=0;i<=lines.Length;i++) {
                bool end=i==lines.Length;
                string line=end?"":lines[i];
                bool heading=fence==null && (which==2||start<0) && Regex.IsMatch(line,@"^#{1,6}[ \t]+");
                bool item=fence==null && (which==1?DecisionLine.IsMatch(line):Regex.IsMatch(line,@"^[-*+][ \t]+"));
                if(start>=0 && (end||item||heading)) {
                    string text=Canonical(String.Join("\n",lines,start,i-start));
                    if(which==2)text=Regex.Replace(text,@"^[-*+][ \t]+","").Trim();
                    if(text.Length>0)yield return new RelayNote{kind=Names[which],line=start+1,text=text,id=Hash(Names[which]+"\n"+text)};
                    start=-1;
                }
                if(start<0&&!heading&&!String.IsNullOrWhiteSpace(line))start=i;
                if(which==2) {
                    string probe=(item?line.Substring(1):line).Trim();
                    if(fence!=null) {
                        if(probe.Length>=fence.Length&&probe.All(ch=>ch==fence[0]))fence=null;
                    } else {
                        var opener=Regex.Match(probe,@"^(?:\x60{3,}|~{3,})");
                        if(opener.Success)fence=opener.Value;
                    }
                }
            }
        }
        private List<RelayNote> Notes() {
            // Source links live in the immutable project history. Carry the original
            // message ID through later corrections without copying text into notes.
            var seen=new HashSet<string>();
            var sources=new Dictionary<string,string>();
            foreach(var e in events){
                if(e.Kind=="memory_source"){
                    string[] pair=e.Payload.Split(' ');
                    if(pair.Length==2)sources[pair[0]]=pair[1];
                }else if(e.Kind=="memory_corrected"){
                    string[] pair=e.Payload.Split(' ');
                    seen.Add(pair[0]);
                    string source;
                    if(sources.TryGetValue(pair[0],out source))sources[pair.Last()]=source;
                }
            }
            var notes=Entries(docs[1],1).Reverse().Concat(Entries(docs[2],2).Reverse()).Where(n=>seen.Add(n.id)).ToList();
            foreach(var n in notes)sources.TryGetValue(n.id,out n.sourceId);
            return notes;
        }
        private List<RelayNote> ResolvePicks(string picks,List<RelayNote> notes) {
            if(String.IsNullOrEmpty(picks))return new List<RelayNote>();
            var ids=picks.Split(',');
            Require(ids.Length<=4 && ids.Distinct().Count()==ids.Length,"本轮重点最多选 4 条，不能重复。");
            var selected=ids.Select(id=>notes.FirstOrDefault(n=>n.id==id)).ToList();
            Require(selected.All(n=>n!=null),"本轮重点已失效，请刷新后重新选择。");
            Require(selected.Sum(n=>n.text.Length)<=4000,"本轮重点合计最多 4000 字，请减少选择。");
            return selected;
        }
        private static string FormatFocus(List<RelayNote> picked) {
            if(picked.Count==0)return "";
            return "## 本轮重点 · 本人选取\n"+String.Join("\n\n",picked.Select(n=>n.kind+" · 第 "+n.line+" 行"+
                (n.sourceId==null?"":" · 来源传话 #"+n.sourceId)+"\n"+n.text))+"\n";
        }
        private string Discoveries(List<RelayNote> picked) {
            var notes=Notes();
            var covered=new HashSet<string>(picked.Select(n=>n.id));
            var s=new StringBuilder(FormatFocus(picked));
            foreach(int k in new[]{1,2}) {
                var all=notes.Where(n=>n.kind==Names[k]).ToList();
                var rest=all.Where(n=>!covered.Contains(n.id)).ToList();
                int left=1600;
                var chosen=new Stack<string>();
                foreach(var n in rest) {
                    string entry="第 "+n.line+" 行  "+n.text;
                    if(entry.Length+1>left)continue;
                    left-=entry.Length+1;chosen.Push(entry);
                }
                s.AppendLine("\n### "+Names[k]+" · 共 "+all.Count+" 条 · 重点 "+(all.Count-rest.Count)+" 条 · 摘录 "+chosen.Count+" 条 · 省略 "+(rest.Count-chosen.Count)+" 条");
                if(chosen.Count>0)s.AppendLine(String.Join("\n",chosen));
                if(rest.Count>chosen.Count)s.AppendLine("其余记录请查阅 .workbench/"+Names[k]+" 原文。");
            }
            return s.ToString();
        }
        private static bool Matches(string[] words,string value) {
            return words.All(w=>value.IndexOf(w,StringComparison.OrdinalIgnoreCase)>=0);
        }
        internal string EffectiveMemory(){
            return String.Join("\n",Notes().Where(n=>n.kind==Names[2]).Reverse().Select(n=>"- "+n.text));
        }
        private object Versions(string hash,int offset){
            var note=Notes().FirstOrDefault(n=>n.kind==Names[2] && n.id==hash);
            Require(note!=null,"请选择当前有效的经验。");
            var source=note.sourceId==null?null:Mail().FirstOrDefault(m=>m.Id==note.sourceId);
            var originals=Entries(docs[2],2).GroupBy(n=>n.id).ToDictionary(g=>g.Key,g=>g.Last());
            var links=events.Where(e=>e.Kind=="memory_corrected").GroupBy(e=>e.Payload.Split(' ').Last()).ToDictionary(g=>g.Key,g=>g.Last());
            var visited=new HashSet<string>();
            var rows=new List<object>();
            for(string id=hash;id!=null && visited.Add(id);){
                RelayNote n;WorkflowEvent e;
                bool exists=originals.TryGetValue(id,out n);
                bool corrected=links.TryGetValue(id,out e);
                rows.Add(new {id=id,text=exists?n.text:"",line=exists?n.line:0,missing=!exists,
                    At=corrected?e.At:null,From=corrected?e.From:null,NodeId=corrected?e.NodeId:null});
                id=corrected?e.Payload.Split(' ')[0]:null;
            }
            return new {rows=rows.Skip(offset).Take(12),total=rows.Count,offset=offset,source=source};
        }
        internal object Lookup(string scope,string body,string agent,int offset,string refId=null,string hash=null,string picks=null,string mailIds=null) {
            Require(offset>=0 && offset<=1000000 && (body??"").Length<=200,"搜索参数无效。");
            string[] words=Regex.Split((body??"").Trim(),@"\s+");
            if(scope=="versions")return Versions(hash,offset);
            if(new[]{"trace_all","trace_message","trace_check","trace_memory"}.Contains(scope)){
                Require(Flow.Nodes.Any(n=>n.Id==body),"来源节点已失效，请重新选择。");
                var history=events.Where(e=>e.NodeId==body && e.Kind!="reply_link" && e.Kind!="memory_source");
                if(scope=="trace_check")history=history.Where(e=>e.Kind=="check_failed" || e.Kind=="check_passed" || e.Kind=="blocked" || e.Kind=="resolved");
                if(scope=="trace_message")history=history.Where(e=>e.Kind=="message" || e.Kind=="message_done" || e.Kind=="message_reopened");
                if(scope=="trace_memory")history=history.Where(e=>e.Kind=="memory_corrected" || (e.Kind=="edit" && (e.Payload==Names[1] || e.Payload==Names[2])));
                if(refId!=null){
                    history=history.Where(e=>e.Kind=="message" && e.Id==refId);
                    Require(scope=="trace_message" && history.Any(),"无法在该节点找到这条传话。");
                }
                var records=history.Reverse().ToList();
                return new {rows=records.Skip(offset).Take(12).Select(e=>new {e.Id,e.Kind,e.At,e.NodeId,e.From,e.To,e.Payload}),
                    total=records.Count,offset=offset};
            }
            if(scope=="origin"){
                Require(Active!=null && Flow.Nodes.Any(n=>n.Id==body),"请选择传话来源节点。");
                var pending=Incoming(Active.Agent).Where(m=>m.NodeId==body).ToList();
                return new {rows=pending.Skip(offset).Take(40),total=pending.Count,offset=offset};
            }
            if(scope=="thread"){
                var all=Mail();
                var member=all.FirstOrDefault(m=>m.InBranch && m.Id==refId);
                Require(member!=null,"请从当前分支选择传话。");
                var thread=all.Where(m=>m.InBranch && m.ThreadId==member.ThreadId).Reverse().ToList();
                return new {rows=thread.Skip(offset).Take(12),total=thread.Count,offset=offset};
            }
            if(scope=="delivery"){
                RequireOwner();ValidateAgent(agent);Require(agent!=State.Owner,"请选择另一位接手者。");
                var incoming=Incoming(agent);
                var chosen=SelectMail(incoming,mailIds);
                var matches=incoming.Where(m=>Matches(words,m.Id+" "+m.NodeId+" "+m.From+" "+m.Payload)).ToList();
                var page=matches.Skip(offset).Take(12).ToList();
                var refs=new HashSet<string>(page.Select(m=>m.ReplyTo).Where(id=>id!=null));
                var parents=Mail().Where(m=>refs.Contains(m.Id) && m.InBranch && m.From==agent).ToDictionary(m=>m.Id);
                return new {rows=page,total=matches.Count,offset=offset,selected=chosen.Select(m=>m.Id),
                    incoming=incoming.Count,omitted=incoming.Count-chosen.Count,parents=parents,
                    excerpt=Excerpt(ResolvePicks(picks,Notes()),incoming,chosen,agent)};
            }
            if(scope=="notes"||scope=="memory") {
                var counts=new Dictionary<string,int>();
                foreach(var e in events.Where(e=>e.Kind=="memory_corrected")){
                    string[] link=e.Payload.Split(' ');
                    int count;
                    counts[link.Last()]=(counts.TryGetValue(link[0],out count)?count:1)+1;
                }
                var found=Notes().Where(n=>(scope=="notes"||n.kind==Names[2]) && Matches(words,n.kind+" "+n.text)).OrderByDescending(n=>n.line).ToList();
                var page=found.Skip(offset).Take(12).Select(n=>new {n.id,n.kind,n.line,n.sourceId,
                    versions=counts.ContainsKey(n.id)?counts[n.id]:1,text=RelayText.Prefix(n.text,4000),length=n.text.Length});
                return new {rows=page,total=found.Count,offset=offset};
            }
            Require(new[]{"project","branch","pending","handled"}.Contains(scope),"未知的传话范围。");
            if(!String.IsNullOrEmpty(agent))ValidateAgent(agent);
            string to=Active==null?"":Active.Agent;
            var list=Mail().Where(m=>(scope=="project"||m.InBranch) &&
                ((scope!="pending"&&scope!="handled")||(m.To==to && m.Handled==(scope=="handled"))) &&
                (String.IsNullOrEmpty(agent)||m.To==agent) &&
                Matches(words,m.Id+" "+m.From+" "+m.To+" "+m.NodeId+" "+m.Payload)).ToList();
            return new {rows=list.Skip(offset).Take(40),total=list.Count,offset=offset};
        }
    }
}
