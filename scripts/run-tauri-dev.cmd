@echo off
setlocal

set "VCVARS="
for %%E in (BuildTools Community Professional Enterprise Preview) do (
  if exist "%ProgramFiles%\Microsoft Visual Studio\2022\%%E\VC\Auxiliary\Build\vcvars64.bat" (
    set "VCVARS=%ProgramFiles%\Microsoft Visual Studio\2022\%%E\VC\Auxiliary\Build\vcvars64.bat"
  )
)

if "%VCVARS%"=="" (
  echo vcvars64.bat was not found. Install Visual Studio Build Tools with the C++ workload.
  exit /b 1
)

call "%VCVARS%"
if errorlevel 1 exit /b %errorlevel%

cd /d "%~dp0..\apps\desktop-ui"
call npm run tauri dev
exit /b %errorlevel%
