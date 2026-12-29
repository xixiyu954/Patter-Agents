using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Text;
using Relay;
internal static class ProjectTests {
  static void Expect(bool pass,string s) { if(!pass)throw new Exception(s); }
  static void Fail(Action action,string s) {try {action();}catch(Exception) {return;}throw new Exception("未拦截 "+s);}
  internal static void Run() {
    var root=Path.GetFullPath("test-"+Guid.NewGuid().ToString("N")+"-中文");
    Directory.CreateDirectory(root);
    var a=Path.Combine(root,"AGENTS.md");var c=Path.Combine(root,"CLAUDE.md");
    File.WriteAllText(a,"保留原话",Encoding.UTF8);File.WriteAllText(c,"原规则");
    var p=Project.Open(root);var second=Project.Open(root);
    Expect(File.ReadAllText(a).StartsWith("保留原话")&&File.ReadAllText(c).StartsWith("原规则")&&File.ReadAllText(c).Split('@').Length==2,"规则增补");
    Expect(p.State.Phase=="ready"&&p.State.Owner=="","初态");
    Fail(()=>p.Start("unknown"),"非法名称");
    // A second editor may read while the foreground refresh briefly owns the lock.
    var guard=Path.Combine(root,".workbench",".LOCK.guard");
    var before=p.ViewRevision;
    using(var held=new FileStream(guard,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){
      var release=Task.Run(()=>{Thread.Sleep(120);held.Dispose();});
      try { Expect(Project.Existing(root).ViewRevision==before,"短暂占用后只读刷新"); }
      finally {release.Wait();}
    }
    using(var held=new FileStream(guard,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){
      Fail(()=>p.Start("Codex"),"持续占用期间禁止领取");
    }
    Expect(Project.Existing(root).ViewRevision==before,"持续占用没有写入");
    p.Start("Codex"); Fail(()=>second.Start("Claude Code"),"过期并发");
    Expect(Project.Open(root).State.Owner=="Codex","持久化");
    Fail(()=>p.Freeze(),"未更新交接单");
    Fail(()=>p.Write(0,p.Docs[0],"## 已完成\n试验"),"空缺");
    var first=p.Docs[0];
    var h=Path.Combine(root,".workbench","HANDOFF.md");File.AppendAllText(h,"\n新内容");
    Fail(()=>p.Write(0,first,"写入"),"外部编辑冲突");
    p.Refresh();
    var content="## 已完成\n搜索\n## 改动文件\nsrc/x\n## 未解决\n无\n## 下一步\n运行测试";
    p.Write(0,p.Docs[0],content);
    Fail(()=>p.Write(0,content,content+new string('长',900)),"超限");
    Fail(()=>p.Write(2,p.Docs[2],"token = \"fake_example_private_value_987654321\""),"疑似敏感内容");
    p.Append(1,"保持单写者。");
    p.Append(1,"原文  保留。");
    Expect(p.Docs[1].Contains("D-001")&&p.Docs[1].Contains("D-002")&&p.Docs[1].Contains("原文  保留。"),"决策连续");
    p.Append(2,"记忆条目");
    var stop=p.Prompt(true);Expect(stop.Contains("HANDOFF.md")&&!stop.Contains("记忆条目"),"收尾安全");
    var sha=p.Freeze();
    Expect(sha.Length==40&&p.State.Phase=="review"&&p.State.Owner=="","释放持有人");
    Expect(p.Changes(1).Any(x=>x.StartsWith("+")&&x.Contains("D-001")),"决策差异");
    Fail(()=>Project.Open(root).Start("Claude Code"),"未审批");
    File.AppendAllText(h,"\n外部修改");
    Fail(()=>p.Approve(),"审核后变更");
    p.Revise();p.Refresh();p.Freeze();p.Approve();
    Expect(p.State.Phase=="ready","审批生效");
    File.AppendAllText(h,"\n未审核");Fail(()=>p.Start("Claude Code"),"审批过期");
    File.WriteAllText(h,p.Docs[0]);p.Start("Claude Code");
    Expect(p.Prompt(false).Contains(root)&&p.Prompt(false).Contains("抽查"),"接手指令");
    p.Release();Expect(p.State.Phase=="ready","无变更释放");
    var l=Path.Combine(root,".workbench","LOCK.json"); File.WriteAllText(l,"{}");Fail(()=>Project.Open(root),"损坏锁");
    var r=Path.GetFullPath("race-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(r);
    Project.Open(r);
    int count=0;Parallel.For(0,8,i=>{try{Project.Open(r).Start(i%2==0?"Codex":"Antigravity");Interlocked.Increment(ref count);}catch{}});
    Expect(count==1,"仅一个持有人");
    Console.WriteLine("PASS project + review + concurrency");
  }
}
