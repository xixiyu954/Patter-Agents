using System;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using Relay;

internal static class DecisionTests {
    static void Check(bool ok,string message) { if(!ok)throw new Exception("Decisions: "+message); }
    static void Reject(Action action,string message) {
        try { action(); } catch(InvalidOperationException){return;}
        throw new Exception("Decisions: accepted "+message);
    }
    internal static void Run() {
        string root=Path.GetFullPath("decisions");
        var p=Project.Open(root);
        string file=Path.Combine(root,".workbench","DECISIONS.md");
        string backup=Path.Combine(root,".workbench","DECISIONS.last.md");
        p.Start("Codex");
        string initial=p.Docs[1];
        string verbatim="  保留 前后空格   \r\n  和第二行  ";
        p.Append(1,verbatim);
        string prior=File.ReadAllText(file);
        Check(prior.StartsWith(initial,StringComparison.Ordinal) && prior.Contains("D-001 "+verbatim+"\n"),"lost exact wording");
        foreach(var tail in new[]{"改写末行\nD-002 测试","D-001 重复","D-003 跳号","D-002  ","D-002 空\nD-001 重用","D-002 甲\nD-003 乙","D-002 甲\rD-001 乙","D-002 甲\nD-000000001 乙"}) {
            Reject(()=>p.Write(1,prior,prior+tail),"invalid suffix "+tail);
        }
        Check(File.ReadAllText(file)==prior && File.ReadAllText(backup)==prior,"rejection changed saved text");
        File.WriteAllText(file,prior.Replace("保留","篡改"));
        Reject(()=>p.Refresh(),"external replacement");
        Reject(()=>Project.Existing(root),"external replacement after restart");
        Reject(()=>Project.CopyProject(root,"copy"),"copy of rewritten ledger");
        Check(!Directory.Exists(root+"-copy") && File.ReadAllText(file).Contains("篡改"),"conflict was overwritten or copied");
        File.WriteAllText(file,initial);
        Reject(()=>p.Append(1,"回收编号"),"external truncation");
        Reject(()=>p.Freeze(),"truncated ledger freeze");
        File.Copy(backup,file,true);
        p.Refresh();
        File.AppendAllText(file,"\r\nD-002 外部追加\r\n\r\n- D-003 第二条");
        p.Refresh();
        string external=p.Docs[1];
        p.Append(1,"继续编号");
        Check(p.Docs[1].StartsWith(external+"\n",StringComparison.Ordinal) && p.Docs[1].Contains("D-004 继续编号"),"external numbering");
        string original=p.Docs[1];
        File.WriteAllText(backup,"伪造的副本");
        Reject(()=>Project.Existing(root),"corrupt mirror");
        File.WriteAllText(backup,original);
        p.Write(0,p.Docs[0],"## 已完成\n核对\n## 改动文件\n无\n## 未解决\n无\n## 下一步\n继续");
        p.Freeze();
        File.AppendAllText(file,"\nD-005 未审核");
        Reject(()=>p.Approve(),"append while under review");
        File.WriteAllText(file,original);
        p.Approve();
        // Emulate 1.2 project state. Its reviewed snapshot remains authoritative.
        string lockPath=Path.Combine(root,".workbench","LOCK.json");
        var serializer=new JavaScriptSerializer();
        var state=serializer.Deserialize<Dictionary<string,object>>(File.ReadAllText(lockPath));
        state.Remove("DecisionHash");
        File.WriteAllText(lockPath,serializer.Serialize(state));
        File.Delete(backup);
        File.WriteAllText(file,initial);
        Reject(()=>Project.Existing(root),"legacy approved ledger altered");
        File.WriteAllText(file,original);
        var upgraded=Project.Existing(root);
        upgraded.Start("Claude Code");
        upgraded.Append(1,"升级后继续");
        Check(upgraded.Docs[1].Contains("D-005 升级后继续") && File.ReadAllText(backup)==upgraded.Docs[1],"upgrade");
        Console.WriteLine("PASS decisions + external edits + restore + old project upgrade");
    }
}
