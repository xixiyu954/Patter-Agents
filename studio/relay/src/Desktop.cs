using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace Relay
{
    public sealed class ClientWindow
    {
        public IntPtr Handle { get; private set; }
        public string Title { get; private set; }
        public string Agent { get; private set; }
        internal ClientWindow(IntPtr handle, string title, string agent) { Handle = handle; Title = title; Agent = agent; }
        public override string ToString() { return String.IsNullOrWhiteSpace(Title) ? Agent + "（未命名窗口）" : Title; }
    }

    internal static class Desktop
    {
        private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lparam);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lparam);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hwnd, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hwnd, int command);
        [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hwnd, int index);
        [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);
        [StructLayout(LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }
        private const uint SWP_NOZORDER = 0x0004, SWP_NOACTIVATE = 0x0010, SWP_SHOWWINDOW = 0x0040;
        private const int SW_RESTORE = 9, GWL_EXSTYLE = -20, WS_EX_TOOLWINDOW = 0x00000080, DWMWA_CLOAKED = 14;

        private static string Normalize(string agent)
        {
            if (agent == "Antigravity" || agent == "Codex" || agent == "Claude Code") return agent;
            throw new InvalidOperationException("不支持的官方客户端名称。");
        }

        [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] private static extern bool QueryFullProcessImageName(IntPtr process,int flags,StringBuilder name,ref int length);
        [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
        [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window,uint flags);
        [StructLayout(LayoutKind.Sequential)] private struct MonitorInfo {public int size;public RECT monitor,work;public uint flags;}
        [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
        private static string WindowPath(IntPtr hwnd) {
            uint pid;GetWindowThreadProcessId(hwnd,out pid);
            var handle=OpenProcess(0x1000,false,pid); // PROCESS_QUERY_LIMITED_INFORMATION
            if(handle==IntPtr.Zero)return "";
            try {
                int n=2048;var sb=new StringBuilder(n);
                return QueryFullProcessImageName(handle,0,sb,ref n)?sb.ToString():"";
            } finally { CloseHandle(handle); }
        }
        internal static bool Matches(string path,string agent) {
            Normalize(agent);
            string p=(path??"").ToLowerInvariant();
            if(agent=="Codex")return p.Contains(@"\windowsapps\openai.codex_") && (p.EndsWith(@"\codex.exe") || p.EndsWith(@"\chatgpt.exe"));
            if(agent=="Antigravity")return p.EndsWith(@"\antigravity\antigravity.exe") || p.EndsWith(@"\google antigravity\antigravity.exe");
            return (p.Contains(@"\claude\") || p.Contains(@"\anthropicclaude\") || p.Contains(@"\windowsapps\claude_") || p.Contains(@"\windowsapps\anthropic.claude_")) &&
                (p.EndsWith(@"\claude.exe") || p.EndsWith(@"\claude desktop.exe"));
        }
        private static bool VisibleAppWindow(IntPtr hwnd) {
            if(!IsWindowVisible(hwnd))return false;
            if((GetWindowLong(hwnd,GWL_EXSTYLE) & WS_EX_TOOLWINDOW)!=0)return false;
            int cloaked=0;
            if(DwmGetWindowAttribute(hwnd,DWMWA_CLOAKED,out cloaked,sizeof(int))==0 && cloaked!=0)return false;
            return true;
        }
        internal static List<ClientWindow> Windows(string agent) {
            Normalize(agent);
            var result=new List<ClientWindow>();
            EnumWindows((hwnd,unused)=>{
                if(!VisibleAppWindow(hwnd) || !Matches(WindowPath(hwnd),agent))return true;
                var title=new StringBuilder(512);
                if(GetWindowText(hwnd,title,title.Capacity)>0)result.Add(new ClientWindow(hwnd,title.ToString(),agent));
                return true;
            },IntPtr.Zero);
            return result;
        }
        private static bool Current(ClientWindow w) {
            return w!=null && VisibleAppWindow(w.Handle) && Matches(WindowPath(w.Handle),w.Agent);
        }

        internal static bool Focus(ClientWindow window)
        {
            if (!Current(window)) return false;
            try { if (IsIconic(window.Handle)) ShowWindow(window.Handle, SW_RESTORE); return SetForegroundWindow(window.Handle); } catch { return false; }
        }

        [StructLayout(LayoutKind.Sequential)] private struct Placement {
            public int size,flags,show,minX,minY,maxX,maxY;
            public RECT normal;
        }
        [DllImport("user32.dll")] private static extern bool GetWindowPlacement(IntPtr window,ref Placement position);
        [DllImport("user32.dll")] private static extern bool SetWindowPlacement(IntPtr window,ref Placement position);
        [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        private static string CapturePosition(IntPtr h) {
            var place=new Placement{size=Marshal.SizeOf(typeof(Placement))};
            if(!GetWindowPlacement(h,ref place))throw new InvalidOperationException("无法读取窗口位置。");
            return new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(place);
        }
        private static bool PutBack(IntPtr h,string text) {
            var place=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Placement>(text);
            if(!SetWindowPlacement(h,ref place))return false;
            // A worker started with windowsHide can inherit SW_HIDE for its
            // first show operation, even when the placement requested SW_NORMAL.
            // Only the previously visible window we just moved may be shown.
            if(place.show!=0&&!IsWindowVisible(h))ShowWindow(h,place.show);
            return place.show==0||IsWindowVisible(h);
        }
        // Only the trusted Patter main process retains or supplies placement data.
        internal static string TilePair(ClientWindow client,IntPtr owner,int minimum) {
            if(!Current(client)||owner==IntPtr.Zero||!IsWindowVisible(owner))throw new InvalidOperationException("请检查目标窗口。");
            SetThreadDpiAwarenessContext(new IntPtr(-4));
            var info=new MonitorInfo{size=Marshal.SizeOf(typeof(MonitorInfo))};
            if(!GetMonitorInfo(MonitorFromWindow(owner,2),ref info))throw new InvalidOperationException("无法读取当前屏幕。");
            var r=info.work;
            int width=r.Right-r.Left,height=r.Bottom-r.Top,left=Math.Max(minimum,width/2);
            if(width-left<480)throw new InvalidOperationException("屏幕宽度不足，请使用切换窗口。");
            string saved=CapturePosition(owner)+"\n"+CapturePosition(client.Handle);
            foreach(IntPtr h in new[]{owner,client.Handle})if(IsZoomed(h)||IsIconic(h))ShowWindow(h,SW_RESTORE);
            const uint flags=SWP_NOZORDER|SWP_NOACTIVATE|SWP_SHOWWINDOW;
            // Windows can enlarge a requested rectangle to satisfy WM_GETMINMAXINFO.
            // Electron's minimum client size need not include the resize frame.
            // Use the accepted physical edge for the second window, then check
            // that the client's own minimum did not push it beyond the work area.
            RECT first,second;
            if(!SetWindowPos(owner,IntPtr.Zero,r.Left,r.Top,left,height,flags)||
               !GetWindowRect(owner,out first)||first.Left<r.Left||first.Right>r.Right-480||
               !Current(client)||
               !SetWindowPos(client.Handle,IntPtr.Zero,first.Right,r.Top,r.Right-first.Right,height,flags)||
               !GetWindowRect(client.Handle,out second)||second.Left<first.Right||second.Right>r.Right||
               first.Bottom>r.Bottom||second.Bottom>r.Bottom||first.Top<r.Top||second.Top<r.Top){
                ResetPair(client,owner,saved);
                throw new InvalidOperationException("窗口无法在当前屏幕内并排，已尝试还原。请检查最小尺寸和窗口权限。");
            }
            return saved;
        }
        internal static void ResetPair(ClientWindow client,IntPtr owner,string saved) {
            SetThreadDpiAwarenessContext(new IntPtr(-4));
            var rows=saved.Split('\n');
            bool ok=PutBack(owner,rows[0]);
            if(Current(client))ok=PutBack(client.Handle,rows[1])&&ok;
            if(!ok)throw new InvalidOperationException("部分窗口未能还原，请手动调整。");
        }
    }
}
