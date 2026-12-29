using System;
using System.IO;
using System.Linq;
using Relay;

internal static class RegressionTests
{
    const string Handoff = "## 已完成\n完成现场核对\n## 改动文件\nsource.txt\n## 未解决\n无\n## 下一步\n运行回归";

    static void Expect(bool ok, string message)
    {
        if (!ok) throw new Exception("Regression: " + message);
    }

    static void Reject(Action action, string message)
    {
        try { action(); }
        catch (InvalidOperationException) { return; }
        throw new Exception("未拦截 " + message);
    }

    static Project NewProject(string suffix)
    {
        string root = Path.GetFullPath("relay-regression-" + suffix + "-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        File.WriteAllText(Path.Combine(root, "source.txt"), "原始现场");
        return Project.Open(root);
    }

    static void StartHandoff(Project project)
    {
        project.Begin("Antigravity", "回归任务", "");
        project.Write(0, project.Docs[0], Handoff);
        project.Transfer("Codex", "quota_reached", "已完成一半", "先核对现场", "");
        project.Confirm(project.Active.PacketHash);
        project.Start("Codex");
    }

    internal static void Run()
    {
        // A valid archive path must not fail because of its temporary file's suffix.
        string deep = Path.GetFullPath("relay-long-" + Guid.NewGuid().ToString("N"));
        if (deep.Length < 170) deep = deep.PadRight(170, 'x');
        Directory.CreateDirectory(deep);
        File.WriteAllText(Path.Combine(deep, "source.txt"), "原始现场");
        StartHandoff(Project.Open(deep));
        var reopened = Project.Existing(deep);
        Expect(reopened.State.Owner == "Codex" && reopened.Docs[0] == Handoff, "深目录交接及重开");
        Console.WriteLine("PASS long project path handoff and reopen");

        var release = NewProject("release");
        release.Begin("Codex", "源文件冻结", "");
        File.WriteAllText(Path.Combine(release.Root, "source.txt"), "未冻结的改动");
        Reject(() => release.Release(), "普通源文件改动绕过冻结");
        Expect(release.State.Owner == "Codex" && release.State.Phase == "working", "拒绝后仍保留当前写者");
        File.WriteAllText(Path.Combine(release.Root,"source.txt"),"原始现场");
        var temp=Path.Combine(release.Root,"new.txt");
        File.WriteAllText(temp,"新文件");
        Reject(()=>Project.Existing(release.Root).Release(),"重开后新增文件");
        File.Delete(temp);
        File.Move(Path.Combine(release.Root,"source.txt"),temp);
        Reject(()=>release.Release(),"文件重命名");
        File.Delete(temp);
        Reject(()=>release.Release(),"源文件删除");

        var blocked = NewProject("blocked");
        blocked.Begin("Antigravity", "阻塞接力", "");
        blocked.Write(0, blocked.Docs[0], Handoff);
        blocked.Block("缺少样本");
        blocked.Transfer("Codex", "quota_reached", "带阻塞交接", "先补样本", "");
        blocked.Confirm(blocked.Active.PacketHash);
        blocked.Start("Codex");
        Expect(blocked.Active.Status == "blocked", "阻塞节点必须保持阻塞状态");
        blocked.Write(0,blocked.Docs[0],Handoff+"\n第二轮");
        Reject(() => blocked.Finish("不应完成"), "阻塞节点完成");
        blocked.Resolve();
        Reject(()=>blocked.Finish("还未核验"),"只有解除没有核验");

        var intake = NewProject("intake");
        StartHandoff(intake);
        File.WriteAllText(Path.Combine(intake.Root, "source.txt"), "接手前已漂移");
        Reject(()=>Project.Existing(intake.Root).Verify(),"工作中校验漏过漂移");
        Reject(()=>intake.Prompt(false),"提示预览漏过漂移");
        Reject(() => intake.Guide(false), "接手前现场漂移");
        Reject(() => intake.RecordCheck("现场与快照不一致", true), "漂移现场通过首项核验");
        Reject(() => intake.Finish("没有首项核验"), "没有首项核验就结项");
        File.WriteAllText(Path.Combine(intake.Root,"source.txt"),"原始现场");
        intake.Reindex();
        intake.Verify();
        intake.RecordCheck("已核对原文",true);
        File.AppendAllText(Path.Combine(intake.Root,"source.txt"),"工作改动");
        intake.Write(0,intake.Docs[0],Handoff+"\n修改完成");
        intake.RecordCheck("复查不符",false);
        intake.Resolve();
        Reject(()=>intake.Finish("补充测试"),"旧通过记录掩盖失败");
        intake.RecordCheck("重新核验通过",true);
        intake.Finish("复测");
        intake.Confirm(intake.Active.PacketHash);
        Expect(intake.Active.Status=="done" && String.IsNullOrEmpty(intake.Active.Blocker),"恢复后完成");

        var decisions = NewProject("decisions");
        decisions.Begin("Codex", "决策账本", "");
        decisions.Append(1, "保留原始约束");
        string original = decisions.Docs[1];
        Reject(() => decisions.Write(1, original, original.Replace("保留原始约束", "擅自改写")), "改写已记录决策");
        Reject(() => decisions.Write(1, original, original.Replace("D-001 保留原始约束", "")), "删除已记录决策");
        Expect(decisions.Docs[1] == original, "拒绝决策修改后原文不变");

        var messages = NewProject("messages");
        messages.Begin("Antigravity", "传话副本", "");
        messages.Message("Codex", "请核对副本中的传话");
        var copy = Project.CopyProject(messages.Root, "regression-copy");
        copy.Start("Codex");
        Expect(copy.Events.Any(e => e.Kind == "message"), "副本传话进入事件记录");
        Expect(copy.Guide(false).Contains("MESSAGES"), "接手提示包含副本收件箱");
        Expect(copy.Events.Any(e=>e.To=="Codex" && e.Payload.Contains("请核对副本中的传话")),"导入传话可见原文");
        Expect(Project.Existing(copy.Root).Events.Count(e=>e.Kind=="message")==1,"重复导入收件箱");
        string log=Path.Combine(copy.Root,".workbench","EVENTS.jsonl");
        var originalLog=File.ReadAllText(log);
        File.WriteAllText(log,originalLog.Replace("{\"Id\":","{\"Kind\":\"forged\",\"Id\":"));
        Reject(()=>Project.Existing(copy.Root),"日志重复字段");

        var chain=NewProject("pending");
        chain.Begin("Antigravity","完整传话检索","");
        chain.Message("Claude Code","越过四十条的首条传话");
        for(int i=0;i<42;i++)chain.Message("Codex","消息编号 "+i.ToString("000"));
        var serializer=new System.Web.Script.Serialization.JavaScriptSerializer();
        string firstPage=serializer.Serialize(chain.Lookup("project","","",0));
        string secondPage=serializer.Serialize(chain.Lookup("project","","",40));
        Expect(!firstPage.Contains("首条传话")&&secondPage.Contains("首条传话")&&secondPage.Contains("\"total\":43"),"历史分页");
        Expect(serializer.Serialize(chain.Lookup("branch","首条 传话","Claude Code",0)).Contains("越过四十条"),"历史检索");
        chain.Write(0,chain.Docs[0],Handoff);
        chain.Transfer("Codex","switch","阶段交接","检查证据","");
        Expect(chain.Packet.Contains("省略 34 条") && !chain.Packet.Contains("消息编号 033") &&
            chain.Packet.Contains("消息编号 034") && chain.Packet.Contains("消息编号 041") &&
            !chain.Packet.Contains("首条传话"),"长消息截取与接收人隔离");
        Console.WriteLine("PASS 43-message search + pagination + 8 latest scoped excerpts");
        var notes=NewProject("markdown");
        notes.Begin("Codex","多行记忆","");
        notes.Append(2,"~~~js\n// 保持格式\n~~~");
        notes.Append(2,"代码块之后");
        notes.Append(1,"协议要求\n## 补充条件\n- 不得改变格式");
        notes.Reindex();
        Expect(notes.Summary.Contains("代码块之后") && notes.Summary.Contains("## 补充条件"),"多行记忆和决策原文");
        Console.WriteLine("PASS fenced memory + multiline decision context");

        Console.WriteLine("PASS regression fixes catch audit findings");
    }
}
