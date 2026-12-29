@echo off
chcp 65001 >nul
cd /d "%~dp0"
set REPO=https://github.com/swotszx-creator/qipin.git
where git >nul 2>nul || (echo Git is not installed. Get it from https://git-scm.com/download/win & goto fail)
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & goto fail)
node scripts\validate.mjs || goto fail
if not exist .git git init -b main || goto fail
git config core.quotepath false
git config core.longpaths true
git config user.name >nul || git config user.name "swotszx-creator"
git config user.email >nul || git config user.email "swotszx-creator@users.noreply.github.com"
git remote get-url origin >nul 2>nul || git remote add origin %REPO%
git add -A || goto fail
git ls-files "data/*.csv" "data/*.xlsx" | findstr . && (echo Raw result files must not be uploaded. & goto fail)
git diff --cached --quiet || git commit -q -m "Update site and data" || goto fail
git push -u origin main || goto fail
echo.
echo Done. Progress: https://github.com/swotszx-creator/qipin/actions
pause
exit /b 0
:fail
echo.
echo Stopped. Please send the text above to Claude.
pause
exit /b 1
