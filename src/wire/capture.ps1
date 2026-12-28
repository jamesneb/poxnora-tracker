# Reads what the Pox Nora server sends this computer and passes it to the tracker as a pcap stream.
# Windows lets a raw socket see incoming traffic only when run as administrator, which is why the tracker starts
# this script alone with raised rights. It keeps TCP packets from the game port and drops everything else, so
# nothing this computer sends, passwords included, is ever read. It exits when the tracker closes the connection.
param([int]$Back, [string]$Token, [int]$GamePort)
$ErrorActionPreference = 'Stop'

# Windows Firewall drops incoming packets before a raw socket sees them unless the program may receive them.
# This rule lets only this PowerShell take TCP from the game port, and is removed when the helper stops; a rule
# left by a crash is replaced on the next start.
$rule = 'Pox Nora Tracker'
Remove-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue
try {
  New-NetFirewallRule -DisplayName $rule -Direction Inbound -Action Allow -Profile Any -Program (Get-Process -Id $PID).Path -Protocol TCP -RemotePort $GamePort | Out-Null
} catch { }

$client = [Net.Sockets.TcpClient]::new('127.0.0.1', $Back)
$out = $client.GetStream()
$greeting = [Text.Encoding]::ASCII.GetBytes("$Token`n")
$out.Write($greeting, 0, $greeting.Length)

$header = [byte[]]::new(24)
[BitConverter]::GetBytes([uint32]2712847316).CopyTo($header, 0)
[BitConverter]::GetBytes([uint16]2).CopyTo($header, 4)
[BitConverter]::GetBytes([uint16]4).CopyTo($header, 6)
[BitConverter]::GetBytes([uint32]65535).CopyTo($header, 16)
[BitConverter]::GetBytes([uint32]101).CopyTo($header, 20)
$out.Write($header, 0, 24)

$sockets = @{}
$on = [BitConverter]::GetBytes([int]1)
$answer = [byte[]]::new(4)

function Get-Addresses {
  [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' } |
    ForEach-Object { $_.GetIPProperties().UnicastAddresses } |
    Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } |
    ForEach-Object { $_.Address.ToString() }
}

function Update-Sockets {
  $now = @(Get-Addresses)
  foreach ($ip in @($sockets.Keys)) {
    if ($now -notcontains $ip) { $sockets[$ip].Close(); $sockets.Remove($ip) }
  }
  foreach ($ip in $now) {
    if ($sockets.ContainsKey($ip)) { continue }
    try {
      $s = [Net.Sockets.Socket]::new([Net.Sockets.AddressFamily]::InterNetwork, [Net.Sockets.SocketType]::Raw, [Net.Sockets.ProtocolType]::IP)
      $s.ReceiveBufferSize = 33554432
      $s.Bind([Net.IPEndPoint]::new([Net.IPAddress]::Parse($ip), 0))
      [void]$s.IOControl([Net.Sockets.IOControlCode]::ReceiveAll, $on, $answer)
      $sockets[$ip] = $s
    } catch { }
  }
}

$buffer = [byte[]]::new(65535)
$record = [byte[]]::new(16)
$checked = [DateTime]::MinValue
try {
  while ($true) {
    if (([DateTime]::UtcNow - $checked).TotalSeconds -ge 30) { Update-Sockets; $checked = [DateTime]::UtcNow }
    if ($client.Client.Poll(0, [Net.Sockets.SelectMode]::SelectRead) -and $client.Client.Available -eq 0) { break }
    if ($sockets.Count -eq 0) { Start-Sleep -Seconds 1; continue }
    $ready = [Collections.ArrayList]::new(@($sockets.Values))
    [Net.Sockets.Socket]::Select($ready, $null, $null, 1000000)
    foreach ($s in $ready) {
      try { $n = $s.Receive($buffer) } catch {
        foreach ($ip in @($sockets.Keys)) { if ($sockets[$ip] -eq $s) { $s.Close(); $sockets.Remove($ip) } }
        $checked = [DateTime]::MinValue
        continue
      }
      if ($n -lt 40 -or ($buffer[0] -shr 4) -ne 4 -or $buffer[9] -ne 6) { continue }
      $tcp = ($buffer[0] -band 15) * 4
      if ($tcp + 20 -gt $n -or ($buffer[$tcp] * 256 + $buffer[$tcp + 1]) -ne $GamePort) { continue }
      $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      [BitConverter]::GetBytes([uint32][Math]::Floor($ms / 1000)).CopyTo($record, 0)
      [BitConverter]::GetBytes([uint32](($ms % 1000) * 1000)).CopyTo($record, 4)
      [BitConverter]::GetBytes([uint32]$n).CopyTo($record, 8)
      [BitConverter]::GetBytes([uint32]$n).CopyTo($record, 12)
      $out.Write($record, 0, 16)
      $out.Write($buffer, 0, $n)
    }
  }
} finally {
  foreach ($s in @($sockets.Values)) { $s.Close() }
  $client.Close()
  Remove-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue
}
