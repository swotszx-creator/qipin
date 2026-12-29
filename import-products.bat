@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul && (set PY=py) || (set PY=python)
%PY% -m pip install --quiet openpyxl || goto end
set /p N=How many rows to check now? 0 = all [500]: 
if "%N%"=="" set N=500
%PY% scripts\import_products.py --limit %N%
node scripts\build.mjs
:end
pause
