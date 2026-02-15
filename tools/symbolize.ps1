param(
    [Parameter(Mandatory = $true)]
    [string]$SoPath,

    [Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)]
    [string[]]$Offsets,

    [string]$NdkRoot = "$env:LOCALAPPDATA\Android\Sdk\ndk"
)

if (-not (Test-Path $SoPath)) {
    Write-Error "SO file not found: $SoPath"
    exit 1
}

if (-not (Test-Path $NdkRoot)) {
    Write-Error "NDK root not found: $NdkRoot"
    exit 1
}

$ndkDir = Get-ChildItem $NdkRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1
if (-not $ndkDir) {
    Write-Error "No NDK versions found in $NdkRoot"
    exit 1
}

$addr2line = Join-Path $ndkDir.FullName "toolchains\llvm\prebuilt\windows-x86_64\bin\llvm-addr2line.exe"
if (-not (Test-Path $addr2line)) {
    Write-Error "llvm-addr2line not found: $addr2line"
    exit 1
}

Write-Host "Using llvm-addr2line: $addr2line"
Write-Host "SO: $SoPath"
Write-Host "Offsets: $($Offsets -join ', ')"

& $addr2line -C -f -i -p -e $SoPath @Offsets
