@echo off
rem Wazuh Active Response wrapper. Wazuh writes the JSON message to stdin, which PowerShell inherits.
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0vigilance_ar.ps1" -Action forensics
exit /b %ERRORLEVEL%
