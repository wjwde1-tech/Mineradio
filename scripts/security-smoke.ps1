param(
  [string]$BaseUrl = "http://127.0.0.1:3000"
)

$ErrorActionPreference = "Stop"

function Write-Check($name, $ok, $detail) {
  $prefix = if ($ok) { "[PASS]" } else { "[FAIL]" }
  Write-Host "$prefix $name - $detail"
  if (-not $ok) {
    $script:Failed = $true
  }
}

function Invoke-JsonRequest {
  param(
    [string]$Method,
    [string]$Url,
    [hashtable]$Headers,
    [string]$Body
  )

  $params = @{
    Method = $Method
    Uri = $Url
    Headers = $Headers
    UseBasicParsing = $true
  }
  if ($Body -ne $null -and $Method -notin @("GET", "HEAD")) {
    $params["Body"] = $Body
    $params["ContentType"] = "application/json"
  }

  try {
    $response = Invoke-WebRequest @params
    return [pscustomobject]@{
      StatusCode = [int]$response.StatusCode
      Content = [string]$response.Content
      Headers = $response.Headers
    }
  } catch {
    $resp = $_.Exception.Response
    if ($resp) {
      $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
      $content = $reader.ReadToEnd()
      return [pscustomobject]@{
        StatusCode = [int]$resp.StatusCode
        Content = [string]$content
        Headers = $resp.Headers
      }
    }
    throw
  }
}

$script:Failed = $false

$homeResp = Invoke-JsonRequest -Method "GET" -Url "$BaseUrl/" -Headers @{} -Body $null
Write-Check "CSP header" ($homeResp.Headers["Content-Security-Policy"] -match "default-src 'self'") "homepage must emit CSP"

$crossOriginResp = Invoke-JsonRequest -Method "GET" -Url "$BaseUrl/api/app/version" -Headers @{ Origin = "https://evil.example" } -Body $null
Write-Check "Cross-origin API block" ($crossOriginResp.StatusCode -eq 403 -and $crossOriginResp.Content -match "FORBIDDEN_CROSS_ORIGIN") "foreign Origin should be rejected"

$proxyResp = Invoke-JsonRequest -Method "GET" -Url "$BaseUrl/api/cover?url=http://127.0.0.1:3000/api/app/version" -Headers @{} -Body $null
Write-Check "Private proxy block" ($proxyResp.StatusCode -eq 403 -and $proxyResp.Content -match "PROXY_PRIVATE_ADDRESS_BLOCKED") "proxy must not reach localhost"

$methodResp = Invoke-JsonRequest -Method "GET" -Url "$BaseUrl/api/update/download" -Headers @{ Origin = $BaseUrl } -Body $null
Write-Check "POST-only update API" ($methodResp.StatusCode -eq 405) "download start must reject GET"

$cookieResp = Invoke-JsonRequest -Method "POST" -Url "$BaseUrl/api/login/cookie" -Headers @{ Origin = $BaseUrl } -Body '{"cookie":"foo=bar"}'
Write-Check "Invalid login cookie reject" ($cookieResp.StatusCode -eq 400 -and $cookieResp.Content -match "INVALID_NETEASE_COOKIE") "garbage cookie must not be accepted"

$listener = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq ([uri]$BaseUrl).Port }
$localhostOnly = $listener -and @($listener | Select-Object -ExpandProperty LocalAddress | Sort-Object -Unique) -eq @("127.0.0.1")
Write-Check "Localhost bind" $localhostOnly "service should only listen on 127.0.0.1"

if ($script:Failed) {
  exit 1
}

Write-Host "All security smoke checks passed."
