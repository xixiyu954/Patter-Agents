using System;
using System.IO;
using System.Linq;
using System.Text;
using Relay;

internal static class WorkflowTests
{
    static void Expect(bool yes, string message) { if (!yes) throw new Exception("Workflow: " + message); }
    static void Reject(Action action, string message) { try { action(); } catch (InvalidOperationException) { return; } throw new Exception("未拦截 " + message); }
    internal const string Handoff = "## 已完成\n修复登录\n## 改动文件\nREADME.md\n## 未解决\n回归环境\n## 下一步\n核对错误处理";
    internal static void Run()
    {
        CheckLongHistory();
        string root = Path.GetFullPath("relay-中文 空格");
        Directory.CreateDirectory(root);
        string wb = Path.Combine(root, ".workbench");
        string readme = Path.Combine(root, "README.md");
        File.WriteAllText(readme, "# 项目\n");
        foreach (var name in new[]{".env", ".claude/info.md",".codex/run.md",".gemini/info.md","a/.ssh/x","node_modules/deep/test.md","notes/hidden.md","excluded.md"}) {
            string f=Path.Combine(root,name); Directory.CreateDirectory(Path.GetDirectoryName(f)); File.WriteAllText(f, "# PRIVATE_MARKER");
        }
        File.WriteAllText(Path.Combine(root,".gitignore"),"excluded.md\n");
        File.WriteAllText(Path.Combine(root,"notes/.gitignore"),"hidden.md\n");
        var p=Project.Open(root);
        Expect(p.Active==null && p.State.Phase=="ready","新项目不能假装已开工");
        p.Begin("Antigravity","重构登录","");
        var stale=Project.Open(root);
        Expect(p.Active.Status=="working" && p.Active.Agent==p.State.Owner, "持有者同步");
        Reject(()=>p.Message("Codex","token = fake"),"敏感传话");
        Reject(()=>p.Progress(55,"token = demo"),"敏感说明");
        Expect(!File.ReadAllText(Path.Combine(wb,"WORKFLOW.json")).Contains("demo") && p.Active.Progress==0,"拒绝后无副作用");
        p.Progress(55,"登录已通过");
        Reject(()=>stale.Progress(20,"覆盖"), "过期窗口");
        Reject(()=>stale.Progress(20,"绕过"), "过期窗口重试");
        Reject(()=>stale.Guide(false),"旧窗口复制");
        stale.Refresh();Expect(stale.Guide(false).Contains("Antigravity"),"刷新后可用");
        p.Message("Codex","先运行测试\n再核对错误处理");
        p.Block("缺少回归环境");
        Expect(p.Active.Status=="blocked","阻塞状态");
        p.Resolve();p.Block("缺少回归环境");
        var h=Path.Combine(wb,"HANDOFF.md");
        File.WriteAllText(h,"## 已完成\n假的");
        Reject(()=>p.Freeze(),"外部交接单缺栏目");
        File.WriteAllText(h,Handoff);
        p.Append(2,"保留  中文");
        var first=p.Active.Id;
        string archive=Path.Combine(wb,"ARCHIVE");File.WriteAllText(archive,"keep");
        var frozenRevision=p.State.Revision;
        try { p.Transfer("Codex","switch","演练","核对",""); throw new Exception("不可写归档被放过"); }
        catch(IOException){} catch(InvalidOperationException){}
        Expect(p.History().Length==0 && p.State.Revision==frozenRevision && p.State.Owner=="Antigravity" && !File.Exists(Path.Combine(wb,"RELAY_PACKET.md")),"归档失败使冻结失去原子性");
        File.Delete(archive);
        p.Transfer("Codex","quota_reached","已修复登录流程","运行测试\n核对错误处理","smoke passed");
        var queued=p.Active;
        Expect(p.State.Phase=="review" && p.State.Owner=="" && queued.Status=="queued" && queued.ParentId==first && queued.Progress==55 && !queued.HumanConfirmed,"等候确认");
        Reject(()=>p.Start("Codex"),"未确认接手");
        Func<string,string> read=name=>File.ReadAllText(Path.Combine(wb,name));
        string packet=read("RELAY_PACKET.md");
        foreach (string key in new[]{"Codex","55%","quota_reached","smoke passed","核对错误处理","缺少回归环境","先运行测试",p.State.Snapshot}) Expect(packet.Contains(key),"包缺少 "+key);
        string idx=read("CONTEXT_INDEX.md");
        Expect(idx.Contains("README.md") && idx.Contains("HANDOFF.md") && !idx.Contains("PRIVATE_MARKER") && !idx.Contains("hidden.md") && !idx.Contains(".env") && !idx.Contains("CONTEXT_INDEX"), "上下文索引");
        Expect(Snapshot.Read(root,p.State.Snapshot,".claude/info.md")=="","私有目录排除");
        string summary=read("CONTEXT_SUMMARY.md");
        foreach(var key in new[]{"Task Overview","Current State","Important Discoveries","Next Steps","Context to Preserve","保留  中文"})Expect(summary.Contains(key),"五段摘要 "+key);
        string digest=p.Active.PacketHash;
        Reject(()=>p.Confirm("bad"), "确认旧版摘要");
        foreach(string name in new[]{"RELAY_PACKET.md","RELAY_PACKET.json","CONTEXT_SUMMARY.md","CONTEXT_INDEX.json","MESSAGES/codex.md"}) {
            string path=Path.Combine(wb,name);var saved=File.ReadAllBytes(path);
            File.AppendAllText(path,"altered");Reject(()=>p.Confirm(digest),"篡改 "+name);File.WriteAllBytes(path,saved);
        }
        File.AppendAllText(readme,"other");
        Reject(()=>p.Confirm(digest),"源码变更");File.WriteAllText(readme,"# 项目\n");
        p.Confirm(digest);
        Expect(p.Active.HumanConfirmed && read("RELAY_PACKET.json").Contains("\"human_confirmed\":true"),"核对同步");
        Reject(()=>p.Start("Claude Code"),"错误接手人");
        File.AppendAllText(Path.Combine(wb,"RELAY_PACKET.md"),"!");Reject(()=>p.Start("Codex"),"批准后篡改");
        p.Revise();
        Expect(p.State.Owner=="Antigravity","退回原写者");
        p.Transfer("Codex","quota_reached","修订完成","重跑","smoke passed");
        p.Confirm(p.Active.PacketHash);p.Start("Codex");
        Expect(p.Active.Agent==p.State.Owner && p.Active.Status=="blocked","阻塞接手必须保留阻塞状态");
        p.Resolve();
        p.RecordCheck("接手现场与快照一致",true);
        Expect(p.Active.Status=="working" && p.Prompt(false).Contains("抽查"),"接手");
        Reject(()=>p.Finish(""),"完成必须有证据");
        var intake=p.Guide(false);
        Expect(intake.Contains("RELAY_PACKET.md"),"开工指令缺归档");
        p.Reindex();Expect(p.Guide(false).Contains("抽查"),"重建索引后仍能复制已确认开工指令");
        File.AppendAllText(readme,"# 测试说明");File.WriteAllText(Path.Combine(root,"entry.cs"),"class Startup{}");
        p.RecordCheck("验证上一阶段索引，分页测试通过",true);
        Expect(p.Events.Any(e=>e.Kind=="check_passed"),"抽查记录");
        p.Write(0,p.Docs[0], Handoff+"\n测试通过");
        p.Finish("tests/login passed");
        Expect(p.Summary.Contains("README.md") && p.Summary.Contains("entry.cs") && p.Summary.Contains("抽查") && p.Summary.Contains("分页测试通过"),"缺少改动或抽查证据");
        p.Confirm(p.Active.PacketHash);
        Expect(p.Active.Status=="done" && p.Active.Progress==100 && p.State.Phase=="ready","结项");
        p.Begin("Claude Code","检查异常",first);
        Expect(p.Flow.Nodes[0].Children.Count>=2 && p.Active.ParentId==first,"分支");
        Expect(p.Events.Any(e=>e.Kind=="blocked" && e.Payload.Contains("缺少")) && read("WORKFLOW.md").Contains("Claude Code"),"时间线");
        Expect(Directory.GetFiles(Path.Combine(wb,"ARCHIVE"),"*.md").Length>=3,"归档不覆盖");
        var events=Path.Combine(wb,"EVENTS.jsonl");
        var lines=File.ReadAllLines(events); File.WriteAllLines(events,lines.Take(lines.Length-1));
        Reject(()=>Project.Open(root),"事件截尾");
        File.WriteAllLines(events,lines.Select(x=>x.Replace("先运行测试","这一条被改过")));
        Reject(()=>Project.Open(root),"日志篡改");
        File.WriteAllLines(events,lines);Project.Open(root).Verify();
        Console.WriteLine("PASS end-to-end transfer + branch + privacy + tamper checks");
    }
    static void CheckLongHistory(){
        string root=Path.GetFullPath("长历史");
        Directory.CreateDirectory(root);
        var project=Project.Open(root);
        project.Begin("Antigravity","验证归档","");
        project.Message("Codex","开工前核对长标题");
        string id=project.Mail().Single().Id;
        for(int i=0;i<184;i++)project.Progress(45,"完成第 "+i+" 项复核");
        project=Project.Existing(root);
        Expect(!project.Events.Reverse().Take(180).Any(e=>e.Id==id),"归档夹具必须跨过首屏限制");
        var serializer=new System.Web.Script.Serialization.JavaScriptSerializer();
        var node=project.Active.Id;
        string one=serializer.Serialize(project.Lookup("trace_message",node,null,0,id));
        Expect(one.Contains(id)&&one.Contains("开工前核对长标题"),"漏掉较早传话");
        string past=serializer.Serialize(project.Lookup("trace_all",node,null,180));
        Expect(past.Contains(id)&&past.Contains("验证归档")&&!past.Contains("完成第 183 项复核"),"分节点归档分页不正确");
        Console.WriteLine("Older node history, paging and exact message source passed after 184 updates.");
    }
}
