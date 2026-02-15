# AndroidLibXrayLite

## Build requirements
- JDK 17
- Android SDK + NDK
- Go
- gomobile

## Go/JNI pipeline
- `:app:buildGoJniDebug` builds `libv2ray.aar` with debug-friendly Go settings:
  - no `-s -w`
  - `-gcflags "all=-N -l"`
  - build stamp in `Libv2ray.checkVersionX()`
- `:app:buildGoJniRelease` builds release AAR and also saves:
  - unstripped libs: `app/build/gomobile/symbols/release/unstripped/.../libgojni.so`
  - stripped libs: `app/build/gomobile/symbols/release/stripped/.../libgojni.so`
- Debug build is wired into `preDebugBuild`, so `assembleDebug` always refreshes `app/libs/libv2ray.aar`.

## Useful commands
1. Build app debug:
   - `.\gradlew.bat :app:assembleDebug`
2. Build only Go/JNI debug AAR:
   - `.\gradlew.bat :app:buildGoJniDebug`
3. Build Go/JNI release symbols:
   - `.\gradlew.bat :app:buildGoJniRelease`
4. Symbolize tombstone offsets:
   - `powershell -ExecutionPolicy Bypass -File tools/symbolize.ps1 app\build\gomobile\symbols\debug\jni\arm64-v8a\libgojni.so 0x5fcab8 0x5fd0ec`
