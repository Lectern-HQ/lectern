# 13. The graphics chip on Windows: Vulkan, loaded at run time

Status: accepted, 2026-12-03 (#350). Not yet timed against the CPU build on a real PC: that is done with the next installer, built once the open changes are merged.

## Context

Until 0.4.x the Windows whisper-cli ran on the CPU only. Most student laptops have Intel or AMD graphics built in, some an NVIDIA chip. whisper.cpp's Vulkan backend runs on all three, with the same model ([ggml Vulkan backend](https://github.com/ggml-org/whisper.cpp/tree/master/ggml/src/ggml-vulkan)).

What we found at the pinned commit (d1be6fd):

- ggml-vulkan calls Vulkan through Vulkan-Hpp's dynamic dispatcher, but fills it from the `vkGetInstanceProcAddr` of the import library (`ggml_vk_instance_init`). A few calls are also made as plain C functions (`vkCmdCopyBuffer`, `vkGetPhysicalDeviceFeatures2`, `vkGetDeviceProcAddr`). Linked as it is, whisper-cli imports `vulkan-1.dll` when the program starts. On a PC without that file, Windows refuses to start it ("vulkan-1.dll was not found") before whisper.cpp can fall back.
- `vulkan-1.dll` is the Vulkan loader. The Intel, AMD and NVIDIA drivers install it in System32 on Windows 10 and 11 ([LunarG: loader on Windows](https://github.com/KhronosGroup/Vulkan-Loader/blob/main/docs/LoaderInterfaceArchitecture.md)). It must never be shipped with an app. Older PCs and virtual machines with only Microsoft's basic display driver lack it.
- When the loader is present but no driver or device works, ggml handles it: `ggml_backend_vk_reg` catches the error and reports no Vulkan, and whisper.cpp prints `no GPU found` and uses the CPU (`whisper_backend_init_gpu`). Model memory that cannot be allocated on the chip is not handled: whisper-cli stops with `failed to initialize whisper context`.
- ggml's supported way to load a backend late is `GGML_BACKEND_DL`. It needs `BUILD_SHARED_LIBS` (ggml/src/CMakeLists.txt), so whisper-cli would become a folder of DLLs, with a different layout on Windows and macOS.
- MinGW can delay-load a DLL (a `dlltool --output-delaylib` import library), but a missing DLL then raises a Windows (SEH) exception at the first call, not a C++ exception that ggml's `catch` would see.
- Vulkan-Hpp has its own run-time loader, `vk::detail::DynamicLoader` ([Vulkan-Hpp README](https://github.com/KhronosGroup/Vulkan-Hpp)). It calls `LoadLibraryA("vulkan-1.dll")` and throws `std::runtime_error` when the file is missing, which `ggml_backend_vk_reg` catches.
- MSYS2 has every build input: `vulkan-headers`, `vulkan-loader` (only for its import library), `shaderc` (glslc) and `spirv-headers`.

## Decision

- Build the Windows whisper-cli with `-DGGML_VULKAN=ON`, static as before, with MinGW from MSYS2.
- Apply a small patch (`app/sidecars/patches/whisper-vulkan-loader.patch`, listed in tools.json): `VK_NO_PROTOTYPES`, so no call can go straight to `vulkan-1.dll`; the plain C calls go through the dispatcher; and `ggml_vk_instance_init` loads `vulkan-1.dll` with `DynamicLoader`. A Vulkan 1.0 loader, which lacks `vkEnumerateInstanceVersion`, is treated as too old instead of being called.
- `build.mjs` refuses a whisper-cli whose import table still names `vulkan-1.dll` (tools.json `loadedAtRunTime`).
- If whisper-cli fails after choosing a graphics chip (its error output says `whisper_backend_init_gpu: using <chip> backend`, `uses_gpu`), Lectern runs it once more with `--no-gpu` (`Whisper::transcribe`, the only place). That covers model memory the chip cannot hold and a driver that fails. A run that failed on the CPU is not repeated. Nothing is shown to the user; the job only takes longer.

## Consequences

- One self-contained installer: no Vulkan SDK or extra DLL on the user's PC. A PC without a usable chip or driver transcribes on the CPU with the same output as before.
- Same model on the chip and on the CPU. The text can differ in small details between the two, because floating-point sums are done in another order. It is not identical to the CPU build.
- whisper-cli is larger, because the compiled shaders are built in.
- The patch must be checked at each whisper.cpp update: if it no longer applies, the Windows build stops.
- The notices of the Vulkan and SPIR-V headers built into whisper-cli are shipped in `licenses/` (MIT for Vulkan-Headers, which is under Apache-2.0 or MIT).
- A failure on a PC whose chip was used is run twice before it is reported, even when the chip was not the cause (a damaged recording). On the CPU it is reported at once.
- The retry depends on that whisper.cpp log line: if an update changes it, the retry silently stops happening (the unit test for `uses_gpu` names the expected line).
- Revisit if upstream ggml loads Vulkan at run time itself (then drop the patch), or if `GGML_BACKEND_DL` becomes worth a folder tool (for example to ship several CPU variants).
