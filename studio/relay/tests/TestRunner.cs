using System;
using Relay;

// Only the regression fixtures fork a throwaway project. Patter has no
// command that accepts an arbitrary project or copy destination.
namespace Relay {
    public sealed partial class Project {
        internal static Project CopyProject(string folder,string suffix) {
            var source=Existing(folder);
            return Open(Snapshot.Fork(source.Root,suffix,CheckFile));
        }
    }
}

internal static class TestRunner
{
    [STAThread]
    public static void Main()
    {
        try
        {
            LibGit2Sharp.GlobalSettings.NativeLibraryPath=AppDomain.CurrentDomain.BaseDirectory;
            DecisionTests.Run();
            ProjectTests.Run();
            SnapshotTests.Run();
            DesktopTests.Run();
            WorkflowTests.Run();
            RegressionTests.Run();
            Console.WriteLine("ALL TESTS PASS");
        }
        catch (Exception error)
        {
            Console.WriteLine(error.GetType().FullName);
            Console.WriteLine(error.Message);
            Console.WriteLine(error.StackTrace);
            Environment.ExitCode = 1;
        }
    }
}
