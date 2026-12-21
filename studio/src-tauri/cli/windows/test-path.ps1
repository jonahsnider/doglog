$ErrorActionPreference = 'Stop'
$subKey = "Software\DogLogPathTest-$([guid]::NewGuid())"
$root = [Microsoft.Win32.Registry]::CurrentUser
$key = $root.CreateSubKey($subKey)
$script = Join-Path $PSScriptRoot 'update-path.ps1'
$bin = 'C:\DogLog Studio\bin'

function Assert-Path($expected, $kind) {
    $actual = $key.GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
    if ($actual -cne $expected -or $key.GetValueKind('Path') -ne $kind) {
        throw "Expected $kind PATH '$expected', got '$actual'"
    }
}

try {
    & $script Remove $bin $subKey
    if ($key.GetValueNames() -contains 'Path') { throw 'Created PATH on uninstall' }
    & $script Add $bin $subKey
    Assert-Path $bin ExpandString
    & $script Remove $bin $subKey
    Assert-Path '' ExpandString

    foreach ($kind in 'String', 'ExpandString') {
        $original = ('%USERPROFILE%\tools;' * 200) + "$bin-old;;C:\other$bin;"
        $key.SetValue('Path', $original, $kind)
        & $script Add $bin $subKey
        & $script Add $bin.ToUpperInvariant() $subKey
        Assert-Path "$original;$bin" $kind
        & $script Remove $bin $subKey
        Assert-Path $original $kind
    }

    $original = 'x' * 32760
    $key.SetValue('Path', $original, 'String')
    try {
        & $script Add $bin $subKey
    } catch {
        Assert-Path $original String
        return
    }
    throw 'Expected an oversized addition to fail'
} finally {
    $key.Dispose()
    $root.DeleteSubKey($subKey)
}
