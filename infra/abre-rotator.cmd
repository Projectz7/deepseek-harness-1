@echo off
curl -s -o nul http://127.0.0.1:3082/health
if not errorlevel 1 exit /b 0
start "" /min node "C:\Users\Dell - SV\Documents\Default Project\z-fora-do-github\nim-rotator.mjs"
