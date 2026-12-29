@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul && (set PY=py) || (set PY=python)
%PY% -m pip install --quiet pdfplumber || goto fail
%PY% scripts\import_cn.py --selftest || goto fail
echo.
set /p N=How many companies to import now? [50]: 
if "%N%"=="" set N=50
%PY% scripts\import_cn.py --limit %N%
node scripts\build.mjs
pause
exit /b 0
:fail
echo Stopped. Please send the text above to Claude.
pause
exit /b 1
