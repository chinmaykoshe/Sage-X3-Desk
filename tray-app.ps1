# Sage X3 Desk - Windows System Tray & Server Control Panel
# Runs silently in the Windows notification area (system tray) with zero CMD popups.
# Left-click or right-click the X3 tray icon to Start/Stop/Restart the server and view live CMD logs.

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# â”€â”€ Single-instance Mutex so multiple start.bat runs don't duplicate tray icons â”€â”€
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "SageX3DeskTrayAppMutex", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogsDir = Join-Path $RootDir "logs"
if (-not (Test-Path $LogsDir)) { New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null }

$StartupShortcutPath = Join-Path ([Environment]::GetFolderPath("Startup")) "Sage X3 Desk.lnk"

# â”€â”€ Helper: Generate branded "X3" System Tray Icon dynamically â”€â”€
function New-X3TrayIcon {
    param([bool]$Online = $true)
    $bmp = New-Object System.Drawing.Bitmap(32, 32)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    # Dark rounded badge (#171717)
    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 23, 23, 23))
    $g.FillRectangle($bgBrush, 1, 1, 30, 30)

    # Border
    $borderColor = if ($Online) { [System.Drawing.Color]::FromArgb(255, 198, 243, 107) } else { [System.Drawing.Color]::FromArgb(255, 244, 63, 94) }
    $pen = New-Object System.Drawing.Pen($borderColor, 2)
    $g.DrawRectangle($pen, 1, 1, 29, 29)

    # "X3" Text in #C6F36B
    $font = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold)
    $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 198, 243, 107))
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $g.DrawString("X3", $font, $textBrush, (New-Object System.Drawing.RectangleF(0, 1, 32, 30)), $sf)

    # Small status dot in top-right
    $dotBrush = New-Object System.Drawing.SolidBrush($borderColor)
    $g.FillEllipse($dotBrush, 23, 2, 7, 7)

    $hIcon = $bmp.GetHicon()
    $icon = [System.Drawing.Icon]::FromHandle($hIcon)
    $g.Dispose()
    return $icon
}

function Test-LocalPort {
    param([int]$Port)
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(250, $false)
        if ($ok -and $client.Connected) {
            $client.Close()
            return $true
        }
        $client.Close()
        return $false
    } catch {
        return $false
    }
}

function Run-HiddenNodeScript {
    param([string]$ScriptName)
    $node = Get-Command "node.exe" -ErrorAction SilentlyContinue
    if (-not $node) { $node = Get-Command "node" -ErrorAction SilentlyContinue }
    if (-not $node) {
        Add-Content -Path (Join-Path $LogsDir "startup.log") -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Node.js was not found in PATH."
        return
    }
    $scriptPath = Join-Path $RootDir $ScriptName
    $outputPath = Join-Path $LogsDir "startup-run.log"
    $errorPath = Join-Path $LogsDir "startup-error.log"
    try {
        Start-Process -FilePath $node.Source -ArgumentList ('"' + $scriptPath + '"') `
            -WorkingDirectory $RootDir -WindowStyle Hidden `
            -RedirectStandardOutput $outputPath -RedirectStandardError $errorPath | Out-Null
    } catch {
        Add-Content -Path (Join-Path $LogsDir "startup.log") -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Could not start ${ScriptName}: $($_.Exception.Message)"
    }
}

function Stop-ServerProcesses {
    $node = Get-Command "node.exe" -ErrorAction SilentlyContinue
    if (-not $node) { $node = Get-Command "node" -ErrorAction SilentlyContinue }
    if (-not $node) { return }
    $scriptPath = Join-Path $RootDir "stop-managed.cjs"
    $outputPath = Join-Path $LogsDir "stop-run.log"
    $errorPath = Join-Path $LogsDir "stop-error.log"
    try {
        $p = Start-Process -FilePath $node.Source -ArgumentList ('"' + $scriptPath + '"') `
            -WorkingDirectory $RootDir -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $outputPath -RedirectStandardError $errorPath
        $p.WaitForExit(12000) | Out-Null
    } catch {
        Add-Content -Path (Join-Path $LogsDir "startup.log") -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Could not stop owned services: $($_.Exception.Message)"
    }
}

function Start-ServerProcesses {
    Run-HiddenNodeScript "start-bg.cjs"
}

function Restart-ServerProcesses {
    if ($form.Visible) {
        $statusLbl.Text = "Performing clean complete restart of all services..."
        $statusLbl.ForeColor = [System.Drawing.Color]::FromArgb(255, 251, 191, 36)
        $btnRestart.Enabled = $false
        $btnStart.Enabled = $false
        $btnStop.Enabled = $false
        $form.Refresh()
    }
    Add-Content -Path (Join-Path $LogsDir "startup.log") -Value "`r`n=== CLEAN COMPLETE RESTART ($(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) ===" -ErrorAction SilentlyContinue
    Add-Content -Path (Join-Path $LogsDir "backend.log") -Value "`r`n=== CLEAN COMPLETE RESTART ($(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) ===" -ErrorAction SilentlyContinue
    Stop-ServerProcesses
    Start-ServerProcesses
    # Wait briefly for port 5001 to come back up so UI reflects ONLINE immediately
    for ($i = 0; $i -lt 12; $i++) {
        Start-Sleep -Milliseconds 350
        if (Test-LocalPort 5001) { break }
    }
    if ($form.Visible) { $btnRestart.Enabled = $true }
    Refresh-StatusAndLogs
}

$iconOnline = New-X3TrayIcon -Online $true
$iconOffline = New-X3TrayIcon -Online $false

# â”€â”€ Build Modern Dark Control Panel Form â”€â”€
$form = New-Object System.Windows.Forms.Form
$form.Text = "Sage X3 Desk - Server Control & Live Logs"
$form.Size = New-Object System.Drawing.Size(780, 560)
$form.MinimumSize = New-Object System.Drawing.Size(640, 440)
$form.StartPosition = "CenterScreen"
$form.BackColor = [System.Drawing.Color]::FromArgb(255, 9, 13, 22)
$form.ForeColor = [System.Drawing.Color]::FromArgb(255, 226, 232, 240)
$form.Icon = $iconOnline
$form.Font = New-Object System.Drawing.Font("Segoe UI", 9)

# Header panel
$headerPanel = New-Object System.Windows.Forms.Panel
$headerPanel.Dock = "Top"
$headerPanel.Height = 64
$headerPanel.BackColor = [System.Drawing.Color]::FromArgb(255, 15, 23, 42)
$headerPanel.Padding = New-Object System.Windows.Forms.Padding(16, 10, 16, 10)
$form.Controls.Add($headerPanel)

$titleLbl = New-Object System.Windows.Forms.Label
$titleLbl.Text = "X3  Sage X3 Desk - Server Control Panel"
$titleLbl.Font = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold)
$titleLbl.ForeColor = [System.Drawing.Color]::FromArgb(255, 198, 243, 107)
$titleLbl.AutoSize = $true
$titleLbl.Location = New-Object System.Drawing.Point(16, 10)
$headerPanel.Controls.Add($titleLbl)

$statusLbl = New-Object System.Windows.Forms.Label
$statusLbl.Text = "Checking services..."
$statusLbl.Font = New-Object System.Drawing.Font("Consolas", 9)
$statusLbl.ForeColor = [System.Drawing.Color]::FromArgb(255, 148, 163, 184)
$statusLbl.AutoSize = $true
$statusLbl.Location = New-Object System.Drawing.Point(18, 36)
$headerPanel.Controls.Add($statusLbl)

# Controls toolbar
$ctrlPanel = New-Object System.Windows.Forms.Panel
$ctrlPanel.Dock = "Top"
$ctrlPanel.Height = 52
$ctrlPanel.BackColor = [System.Drawing.Color]::FromArgb(255, 11, 17, 32)
$form.Controls.Add($ctrlPanel)

function New-StyledButton {
    param([string]$Text, [int]$X, [int]$W, $BackColor, $ForeColor)
    $btn = New-Object System.Windows.Forms.Button
    $btn.Text = $Text
    $btn.Location = New-Object System.Drawing.Point($X, 10)
    $btn.Size = New-Object System.Drawing.Size($W, 32)
    $btn.FlatStyle = "Flat"
    $btn.FlatAppearance.BorderSize = 1
    $btn.FlatAppearance.BorderColor = [System.Drawing.Color]::FromArgb(255, 51, 65, 85)
    $btn.BackColor = $BackColor
    $btn.ForeColor = $ForeColor
    $btn.Font = New-Object System.Drawing.Font("Segoe UI", 9, [System.Drawing.FontStyle]::Bold)
    $btn.Cursor = [System.Windows.Forms.Cursors]::Hand
    return $btn
}

$btnStart = New-StyledButton "Turn ON Server" 16 125 ([System.Drawing.Color]::FromArgb(255, 22, 163, 74)) ([System.Drawing.Color]::White)
$btnStop = New-StyledButton "Turn OFF Server" 149 125 ([System.Drawing.Color]::FromArgb(255, 225, 29, 72)) ([System.Drawing.Color]::White)
$btnRestart = New-StyledButton "Restart" 282 88 ([System.Drawing.Color]::FromArgb(255, 30, 41, 59)) ([System.Drawing.Color]::FromArgb(255, 198, 243, 107))
$ctrlPanel.Controls.AddRange(@($btnStart, $btnStop, $btnRestart))

# Log file selector buttons
$script:ActiveLogFile = "backend.log"
$btnLogBackend = New-StyledButton "backend.log" 390 95 ([System.Drawing.Color]::FromArgb(255, 30, 41, 59)) ([System.Drawing.Color]::FromArgb(255, 198, 243, 107))
$btnLogStartup = New-StyledButton "startup.log" 491 95 ([System.Drawing.Color]::FromArgb(255, 15, 23, 42)) ([System.Drawing.Color]::FromArgb(255, 148, 163, 184))
$btnLogAi = New-StyledButton "ai.log" 592 70 ([System.Drawing.Color]::FromArgb(255, 15, 23, 42)) ([System.Drawing.Color]::FromArgb(255, 148, 163, 184))
$btnClearLog = New-StyledButton "Clear" 670 80 ([System.Drawing.Color]::FromArgb(255, 15, 23, 42)) ([System.Drawing.Color]::FromArgb(255, 248, 113, 113))
$ctrlPanel.Controls.AddRange(@($btnLogBackend, $btnLogStartup, $btnLogAi, $btnClearLog))

# Footer bar (Auto-start toggle + Tailscale info)
$footerPanel = New-Object System.Windows.Forms.Panel
$footerPanel.Dock = "Bottom"
$footerPanel.Height = 36
$footerPanel.BackColor = [System.Drawing.Color]::FromArgb(255, 15, 23, 42)
$form.Controls.Add($footerPanel)

$chkAutostart = New-Object System.Windows.Forms.CheckBox
$chkAutostart.Text = "Run automatically when Windows starts"
$chkAutostart.AutoSize = $true
$chkAutostart.Location = New-Object System.Drawing.Point(16, 9)
$chkAutostart.ForeColor = [System.Drawing.Color]::FromArgb(255, 203, 213, 225)
$chkAutostart.Checked = Test-Path $StartupShortcutPath
$footerPanel.Controls.Add($chkAutostart)

$hintLbl = New-Object System.Windows.Forms.Label
$hintLbl.Text = "Closing this window stops the Sage X3 Desk services."
$hintLbl.AutoSize = $true
$hintLbl.Location = New-Object System.Drawing.Point(370, 10)
$hintLbl.ForeColor = [System.Drawing.Color]::FromArgb(255, 100, 116, 139)
$footerPanel.Controls.Add($hintLbl)

# Live CMD Log TextBox
$logBox = New-Object System.Windows.Forms.TextBox
$logBox.Dock = "Fill"
$logBox.Multiline = $true
$logBox.ReadOnly = $true
$logBox.ScrollBars = "Vertical"
$logBox.WordWrap = $true
$logBox.BackColor = [System.Drawing.Color]::FromArgb(255, 6, 9, 15)
$logBox.ForeColor = [System.Drawing.Color]::FromArgb(255, 226, 232, 240)
$logBox.Font = New-Object System.Drawing.Font("Consolas", 9.5)
$logBox.BorderStyle = "None"
$form.Controls.Add($logBox)
$logBox.BringToFront()

# â”€â”€ System Tray Icon & Context Menu â”€â”€
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $iconOnline
$tray.Text = "Sage X3 Desk Server"
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $menu.Items.Add("Open Server Control Panel")
$miOpen.Font = New-Object System.Drawing.Font("Segoe UI", 9, [System.Drawing.FontStyle]::Bold)
$menu.Items.Add("-") | Out-Null
$miStart = $menu.Items.Add("Turn ON Server")
$miStop = $menu.Items.Add("Turn OFF Server")
$miRestart = $menu.Items.Add("Restart Server")
$menu.Items.Add("-") | Out-Null
$miExit = $menu.Items.Add("Exit and Stop Sage X3 Desk")
$tray.ContextMenuStrip = $menu

function Show-ControlPanel {
    Refresh-StatusAndLogs
    if (-not $form.Visible) { $form.Show() }
    if ($form.WindowState -eq "Minimized") { $form.WindowState = "Normal" }
    $form.Activate()
}

$script:LastLogSnapshot = ""
function Refresh-StatusAndLogs {
    $apiUp = Test-LocalPort 5001
    $dbUp = Test-LocalPort 27017
    $aiUp = Test-LocalPort 11434

    $tray.Icon = if ($apiUp) { $iconOnline } else { $iconOffline }
    $tray.Text = if ($apiUp) { "Sage X3 Desk - ONLINE (:5001)" } else { "Sage X3 Desk - OFFLINE" }

    $apiTxt = if ($apiUp) { "API :5001 [ON]" } else { "API :5001 [OFF]" }
    $dbTxt = if ($dbUp) { "MongoDB :27017 [ON]" } else { "MongoDB :27017 [OFF]" }
    $aiTxt = if ($aiUp) { "Ollama AI :11434 [ON]" } else { "Ollama AI :11434 [OFF]" }
    $statusLbl.Text = "$apiTxt   |   $dbTxt   |   $aiTxt"
    $statusLbl.ForeColor = if ($apiUp -and $dbUp) {
        [System.Drawing.Color]::FromArgb(255, 198, 243, 107)
    } elseif ($apiUp) {
        [System.Drawing.Color]::FromArgb(255, 251, 191, 36)
    } else {
        [System.Drawing.Color]::FromArgb(255, 248, 113, 113)
    }

    $btnStart.Enabled = -not $apiUp
    $btnStop.Enabled = $apiUp

    if ($form.Visible) {
        $targetLog = Join-Path $LogsDir $script:ActiveLogFile
        if (Test-Path $targetLog) {
            try {
                $lines = Get-Content $targetLog -Tail 180 -ErrorAction SilentlyContinue
                $rawText = ($lines -join "`r`n")
                # Strip ANSI color escape codes (ESC[...m from morgan dev logs) for clean display in PowerShell 5.1
                $esc = [char]27
                $text = [System.Text.RegularExpressions.Regex]::Replace($rawText, "$esc\[[0-9;]*[A-Za-z]", "")
                if ($text -ne $script:LastLogSnapshot) {
                    $script:LastLogSnapshot = $text
                    $logBox.Text = $text
                    $logBox.SelectionStart = $logBox.Text.Length
                    $logBox.ScrollToCaret()
                }
            } catch {}
        } else {
            $logBox.Text = "($($script:ActiveLogFile) has no output yet)"
        }
    }
}

function Set-LogTab {
    param([string]$FileName)
    $script:ActiveLogFile = $FileName
    $script:LastLogSnapshot = ""
    foreach ($pair in @(
        @{ Btn = $btnLogBackend; Name = "backend.log" },
        @{ Btn = $btnLogStartup; Name = "startup-run.log" },
        @{ Btn = $btnLogAi; Name = "ai.log" }
    )) {
        if ($pair.Name -eq $FileName) {
            $pair.Btn.BackColor = [System.Drawing.Color]::FromArgb(255, 30, 41, 59)
            $pair.Btn.ForeColor = [System.Drawing.Color]::FromArgb(255, 198, 243, 107)
        } else {
            $pair.Btn.BackColor = [System.Drawing.Color]::FromArgb(255, 15, 23, 42)
            $pair.Btn.ForeColor = [System.Drawing.Color]::FromArgb(255, 148, 163, 184)
        }
    }
    Refresh-StatusAndLogs
}

# â”€â”€ Event Handlers â”€â”€
$tray.Add_MouseClick({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        Show-ControlPanel
    }
})

$miOpen.Add_Click({ Show-ControlPanel })
$miStart.Add_Click({ Start-ServerProcesses; Start-Sleep -Milliseconds 600; Refresh-StatusAndLogs })
$miStop.Add_Click({ Stop-ServerProcesses; Refresh-StatusAndLogs })
$miRestart.Add_Click({ Restart-ServerProcesses; Start-Sleep -Milliseconds 600; Refresh-StatusAndLogs })

$btnStart.Add_Click({ Start-ServerProcesses; Start-Sleep -Milliseconds 600; Refresh-StatusAndLogs })
$btnStop.Add_Click({ Stop-ServerProcesses; Refresh-StatusAndLogs })
$btnRestart.Add_Click({ Restart-ServerProcesses; Start-Sleep -Milliseconds 600; Refresh-StatusAndLogs })

$btnLogBackend.Add_Click({ Set-LogTab "backend.log" })
$btnLogStartup.Add_Click({ Set-LogTab "startup-run.log" })
$btnLogAi.Add_Click({ Set-LogTab "ai.log" })
$btnClearLog.Add_Click({
    $targetLog = Join-Path $LogsDir $script:ActiveLogFile
    if (Test-Path $targetLog) { Clear-Content $targetLog -ErrorAction SilentlyContinue }
    $script:LastLogSnapshot = ""
    $logBox.Text = ""
})

$chkAutostart.Add_CheckedChanged({
    if ($chkAutostart.Checked) {
        $shell = New-Object -ComObject WScript.Shell
        $sc = $shell.CreateShortcut($StartupShortcutPath)
        $sc.TargetPath = Join-Path $RootDir "start.bat"
        $sc.WorkingDirectory = $RootDir
        $sc.WindowStyle = 7
        $sc.Save()
    } else {
        if (Test-Path $StartupShortcutPath) { Remove-Item $StartupShortcutPath -Force -ErrorAction SilentlyContinue }
    }
})

# Closing the control window exits the manager and stops only its owned processes.
$form.Add_FormClosing({
    param($s, $e)
    if ($e.CloseReason -eq [System.Windows.Forms.CloseReason]::UserClosing) {
        Stop-ServerProcesses
        $tray.Visible = $false
        $tray.Dispose()
        if ($timer) { $timer.Stop() }
        [System.Windows.Forms.Application]::Exit()
    }
})

$miExit.Add_Click({
    Stop-ServerProcesses
    $tray.Visible = $false
    $tray.Dispose()
    $timer.Stop()
    [System.Windows.Forms.Application]::Exit()
})

# Live polling timer (every 2s)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick({ Refresh-StatusAndLogs })
$timer.Start()

Refresh-StatusAndLogs
Start-ServerProcesses
[System.Windows.Forms.Application]::Run()

