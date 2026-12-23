---
"@tapflowio/android-agent": patch
"@tapflowio/ios-agent": patch
---

Flow and MCP text input now uses simulator keyboard events. It supports printable ASCII with a confirmed English (US) QWERTY layout; Android emulators also require the gRPC keyboard channel. Unsupported text, layouts, and unavailable or failed input channels return an explicit error without a paste or direct text-setting fallback.
