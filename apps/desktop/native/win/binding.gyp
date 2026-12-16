{
  "targets": [{
    "target_name": "bkwin",
    "sources": ["bkwin.cc"],
    "defines": ["NAPI_VERSION=8", "UNICODE", "_UNICODE", "WINVER=0x0A00", "_WIN32_WINNT=0x0A00", "WIN32_LEAN_AND_MEAN", "NOMINMAX"],
    "libraries": ["windowsapp.lib", "netapi32.lib", "secur32.lib", "advapi32.lib", "user32.lib"],
    "msvs_settings": {
      "VCCLCompilerTool": { "ExceptionHandling": 1, "AdditionalOptions": ["/utf-8", "/W3", "/permissive-"] }
    }
  }]
}
