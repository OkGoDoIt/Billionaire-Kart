{
  "targets": [{
    "target_name": "bkwin",
    "sources": ["bkwin.cc"],
    "defines!": ["_HAS_EXCEPTIONS=0"],
    "defines": ["NAPI_VERSION=8", "UNICODE", "_UNICODE", "WINVER=0x0A00", "_WIN32_WINNT=0x0A00", "NTDDI_VERSION=0x0A000006", "_HAS_EXCEPTIONS=1", "WIN32_LEAN_AND_MEAN", "NOMINMAX"],
    "libraries": ["windowsapp.lib", "netapi32.lib", "secur32.lib", "advapi32.lib", "user32.lib", "shlwapi.lib", "shcore.lib", "powrprof.lib", "shell32.lib", "ole32.lib", "uuid.lib"],
    "msvs_settings": {
      "VCCLCompilerTool": { "ExceptionHandling": 1, "AdditionalOptions": ["/utf-8", "/W3", "/permissive-"] }
    }
  }]
}
