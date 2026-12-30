// Local beta bootstrapper. The resource is a Git archive of the independent source repository.
using System;
using System.IO;
using System.Reflection;
using System.Collections.Generic;
using System.IO.Compression;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;

class Setup {
    static void CheckDirectory(string path) {
        if (Directory.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException();
    }
    static int Main(string[] args) {
        bool verify = args.Length == 1 && args[0] == "--verify";
        bool offline = args.Length == 1 && args[0] == "--offline";
        if (args.Length != 0 && !verify && !offline) return 2;
        try {
            string baseDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LocalLedgerBeta");
            string root = Path.Combine(baseDir, "app-1.1.0-beta.1");
            string pwsh = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "PowerShell", "7", "pwsh.exe");
            using (Stream contents = Assembly.GetExecutingAssembly().GetManifestResourceStream("source.zip")) {
                using (SHA256 sum = SHA256.Create()) {
                    if (BitConverter.ToString(sum.ComputeHash(contents)).Replace("-", "") != "ARCHIVE_DIGEST") throw new InvalidDataException();
                }
                contents.Position = 0;
                using (var source = new ZipArchive(contents, ZipArchiveMode.Read)) {
                    var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    foreach(var entry in source.Entries) {
                        string file = Path.GetFullPath(Path.Combine(root,entry.FullName));
                        if (!file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                            || entry.FullName.Contains(":") || !seen.Add(file) || entry.Length > 8*1024*1024) throw new InvalidDataException();
                    }
                    foreach (var required in new[]{"Setup.ps1","package.json","pnpm-lock.yaml","PRIVACY.md","NOTICES.md","scripts/home.ps1","scripts/owner-rehearsal.ps1"})
                        if(source.GetEntry(required)==null) throw new InvalidDataException();
                    if (verify) { Console.WriteLine("Embedded source and setup files verified. Entries: "+seen.Count); return 0; }
                    Console.WriteLine("Local Ledger Beta | Windows setup\nNo professional security audit. Not financial advice.\nSetup needs PowerShell 7, Docker Desktop, Edge, Node 24 and pnpm 10.\nA Windows-user installation will be extracted first. Setup will ask before downloading dependencies, trusting the local certificate or creating an account.\nPress Enter to continue, or close this window.");
                    Console.ReadLine();
                    if (!File.Exists(pwsh)) { Console.WriteLine("Install PowerShell 7 first."); throw new IOException(); }
                    CheckDirectory(baseDir); CheckDirectory(root);
                    if (Directory.Exists(root) || Directory.Exists(Path.Combine(baseDir,"desktop"))) {
                        Console.WriteLine("An earlier setup exists. Use its shortcut or review its Setup.ps1. No files replaced.");
                        throw new IOException();
                    }
                    Directory.CreateDirectory(root);
                    foreach(var entry in source.Entries) {
                        if (String.IsNullOrEmpty(entry.Name)) continue;
                        string file=Path.Combine(root,entry.FullName);
                        Directory.CreateDirectory(Path.GetDirectoryName(file));
                        entry.ExtractToFile(file,false);
                    }
                }
            }
            var start=new ProcessStartInfo(pwsh,"-NoProfile -File \""+Path.Combine(root,"Setup.ps1")+"\""+(offline?" -Offline":"")) { WorkingDirectory=root,UseShellExecute=false };
            using (var setup=Process.Start(start)) {
                setup.WaitForExit();
                if(setup.ExitCode!=0) throw new IOException();
            }
            return 0;
        } catch {
            Console.Error.WriteLine("Setup stopped. Preserve existing files. Review the prerequisites and setup guide.");
            if (!verify && !Console.IsInputRedirected) Console.ReadLine();
            return 1;
        }
    }
}
