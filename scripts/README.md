# Scripts

## `security-smoke.ps1`

Run a local security regression pass against a running Mineradio desktop instance:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-smoke.ps1
```

It checks:

- homepage CSP/security headers
- cross-origin API rejection
- localhost/private proxy blocking
- POST-only update endpoints
- invalid cookie rejection
- localhost-only listener binding
