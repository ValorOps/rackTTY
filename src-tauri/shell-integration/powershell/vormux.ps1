# Vormux PowerShell integration (RKTTY-10), for local PowerShell 7 and
# Windows PowerShell 5.1 sessions on Windows.
#
# Vormux starts PowerShell as `pwsh -NoLogo -NoExit -EncodedCommand <this file>`,
# so your profile loads first, as usual, and then this runs. Nothing is
# written to disk and your profile is not changed. To turn it off, set
# VORMUX_SHELL_INTEGRATION=0 before starting Vormux.
#
# It prints the same markers as the zsh and bash integration:
#   ESC ] 133 ; A BEL                 a prompt is about to be shown
#   ESC ] 133 ; C ; cmdline=... BEL   a command is starting
#   ESC ] 133 ; D ; n BEL             the command finished with exit status n
#   ESC ] 7 ; file://host/C:/path BEL the current folder
#
# Written for Windows PowerShell 5.1 too: no `e escapes, no ?? or ternaries.

if (-not $Global:__VormuxLoaded) {
  $Global:__VormuxLoaded = $true
  $Global:__VormuxRunning = $false
  $Global:__VormuxEsc = [string][char]27
  $Global:__VormuxBel = [string][char]7
  $Global:__VormuxPrompt = $function:prompt

  # The "command started" marker needs PSReadLine. Without it the heartbeat
  # would read a running command as idle, so only the folder is reported.
  $Global:__VormuxMarkers = $null -ne $function:PSConsoleHostReadLine

  function Global:__VormuxOsc([string]$body) {
    $Global:__VormuxEsc + ']' + $body + $Global:__VormuxBel
  }

  function Global:prompt {
    # First, while $? still describes the command that just ran.
    $ok = $?
    $code = $Global:LASTEXITCODE
    $out = ''
    if ($Global:__VormuxMarkers -and $Global:__VormuxRunning) {
      $status = 0
      if (-not $ok) {
        $status = 1
        if ($code -is [int] -and $code -ne 0) { $status = $code }
      }
      $out += __VormuxOsc "133;D;$status"
      $Global:__VormuxRunning = $false
    }
    $loc = $ExecutionContext.SessionState.Path.CurrentLocation
    if ($loc.Provider.Name -eq 'FileSystem') {
      $path = $loc.ProviderPath.Replace('%', '%25').Replace('\', '/')
      if (-not $path.StartsWith('/')) { $path = '/' + $path }
      $out += __VormuxOsc ('7;file://' + $env:COMPUTERNAME + $path)
    }
    if ($Global:__VormuxMarkers) { $out += __VormuxOsc '133;A' }
    $rest = ''
    if ($Global:__VormuxPrompt) { $rest = & $Global:__VormuxPrompt }
    else { $rest = 'PS ' + $loc.Path + '> ' }
    $out + (@($rest) -join '')
  }

  if ($Global:__VormuxMarkers) {
    $Global:__VormuxReadLine = $function:PSConsoleHostReadLine
    function Global:PSConsoleHostReadLine {
      $line = [string]($Global:__VormuxReadLine.Invoke() -join '')
      if ($line.Trim().Length -gt 0) {
        $Global:__VormuxRunning = $true
        $clean = $line -replace '[\x00-\x1f\x7f]', ' '
        [Console]::Write((__VormuxOsc "133;C;cmdline=$clean"))
      }
      $line
    }
  }
}
