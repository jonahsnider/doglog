param(
    [ValidateSet('Add', 'Remove')][string] $Action,
    [string] $Bin,
    [string] $SubKey = 'Environment'
)

$ErrorActionPreference = 'Stop'
if (!$Bin -or $Bin.Contains(';')) { throw 'Invalid PATH entry' }

$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($SubKey, $true)
try {
    $kind = [Microsoft.Win32.RegistryValueKind]::ExpandString
    $path = ''
    if ($key.GetValueNames() -contains 'Path') {
        $kind = $key.GetValueKind('Path')
        $path = $key.GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
        if ($path -isnot [string]) { throw 'Cannot read PATH as a string' }
    }

    $entries = $path.Split(';')
    if ($Action -eq 'Add') {
        if ($entries -contains $Bin) { return }
        $updated = if ($path) { "$path;$Bin" } else { $Bin }
        if ($updated.Length -ge 32767) { throw 'PATH would exceed the Windows limit' }
    } else {
        if ($entries -notcontains $Bin) { return }
        $updated = ($entries -ne $Bin) -join ';'
    }

    $key.SetValue('Path', $updated, $kind)
} finally {
    $key.Dispose()
}
