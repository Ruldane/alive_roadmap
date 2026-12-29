// Turns the daily run on or off: npm run daily:on [08:00], npm run daily:off. On Windows it is a scheduled task with the user's own rights.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const NAME = "AI roadmap daily reading", ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
const [what = "status", at = "08:00"] = process.argv.slice(2);
const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
function powershell(script: string): string {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(`$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; ${script}`, "utf16le").toString("base64")], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) { console.error("Windows refused the change to the scheduled task."); if (r.stderr) console.error(r.stderr.slice(0, 600)); process.exit(1); }
  return r.stdout.trim();
}
/** conhost --headless runs node without a black window on the screen. */
const register = `
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ${quote(`--headless "${process.execPath}" --env-file-if-exists=.env src/daily.ts`)} -WorkingDirectory ${quote(ROOT)}
$trigger = New-ScheduledTaskTrigger -Daily -At ${quote(at)}
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
$null = Register-ScheduledTask -TaskName ${quote(NAME)} -Description 'Counts the job market once a week, and asks Claude Code for a few articles each day. Turn it off with: npm run daily:off' -Action $action -Trigger $trigger -Settings $settings -RunLevel Limited -Force`;
const read = `$t = Get-ScheduledTask -TaskName ${quote(NAME)} -ErrorAction SilentlyContinue; if ($t) { $i = $t | Get-ScheduledTaskInfo; "On. Next run: $($i.NextRunTime.ToString('yyyy-MM-dd HH:mm'))." } else { 'Off.' }`;

if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) { console.error("Give the time as 08:00."); process.exit(1); }
if (process.platform !== "win32") {
  const [h, m] = at.split(":").map(Number);
  console.log(`On this system, add this line with "crontab -e" (or remove it to stop):\n${m} ${h} * * * cd "${ROOT}" && "${process.execPath}" --env-file-if-exists=.env src/daily.ts`);
} else if (what === "on") { powershell(register); console.log(`The daily run is on. ${powershell(read)} If the computer is off at that time, it runs when it is on again.`); }
else if (what === "off") { powershell(`$t = Get-ScheduledTask -TaskName ${quote(NAME)} -ErrorAction SilentlyContinue; if ($t) { $t | Unregister-ScheduledTask -Confirm:$false }`); console.log("The daily run is off. Articles still come while the app is open."); }
else console.log(powershell(read));
