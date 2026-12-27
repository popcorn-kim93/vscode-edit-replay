[CmdletBinding()]
param(
    [int]$Change,
    [string]$Message,
    [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$parameters = @('sync')
if ($Change) { $parameters += "--change=$Change" }
if ($Message) { $parameters += "--message=$Message" }
if ($DryRun) { $parameters += '--dry-run' }
& node (Join-Path $PSScriptRoot 'deliver.cjs') @parameters
if ($LASTEXITCODE) { throw 'Source synchronization failed. See the preceding message.' }
