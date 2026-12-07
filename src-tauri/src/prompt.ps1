$global:__CoTermOriginalPrompt = $function:prompt
function global:prompt {
    $renderedPrompt = & $global:__CoTermOriginalPrompt
    $directory = $ExecutionContext.SessionState.Path.CurrentFileSystemLocation.Path
    [Console]::Write(([string][char]27 + ']9;9;' + $directory + [char]7))
    $renderedPrompt
}
