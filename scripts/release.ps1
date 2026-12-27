[CmdletBinding(DefaultParameterSetName = 'Bump')]
param(
    [Parameter(ParameterSetName = 'Bump')]
    [ValidateSet('patch','minor','major')]
    [string]$Bump = 'patch',
    [Parameter(Mandatory, ParameterSetName = 'Version')]
    [string]$Version,
    [int]$Change,
    [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$parameters = @('release')
if ($Version) { $parameters += "--version=$Version" }
else { $parameters += "--bump=$Bump" }
if ($Change) { $parameters += "--change=$Change" }
if ($DryRun) { $parameters += '--dry-run' }
& node (Join-Path $PSScriptRoot 'deliver.cjs') @parameters
if ($LASTEXITCODE) { throw 'Release failed. See the preceding message.' }
