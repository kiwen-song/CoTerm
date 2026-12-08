$global:__CoTermOriginalPrompt = $function:prompt
function global:prompt {
    $lastSuccess = $?
    $lastCode = $global:LASTEXITCODE
    $renderedPrompt = & $global:__CoTermOriginalPrompt
    $directory = $ExecutionContext.SessionState.Path.CurrentFileSystemLocation.Path
    $esc = [string][char]27
    $bel = [string][char]7
    $code = if ($lastSuccess) { 0 } elseif ($null -ne $lastCode -and $lastCode -ne 0) { $lastCode } else { 1 }
    [Console]::Write("${esc}]9;9;${directory}${bel}${esc}]133;D;${code}${bel}")
    if ([string]::IsNullOrEmpty($renderedPrompt)) {
        $renderedPrompt = "PS $($ExecutionContext.SessionState.Path.CurrentLocation)$('>' * ($nestedPromptLevel + 1)) "
    }
    "${renderedPrompt}${esc}]133;B${bel}"
}
