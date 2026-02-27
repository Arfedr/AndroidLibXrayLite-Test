import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

plugins {
    id("com.android.application")
    kotlin("android")
}

android {
    namespace = "com.example.v2raylitetest"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.example.v2raylitetest"
        minSdk = 21
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"

        externalNativeBuild {
            cmake {}
        }

        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            ndk {
                debugSymbolLevel = "FULL"
            }
        }

        debug {
            isMinifyEnabled = false
            ndk {
                debugSymbolLevel = "FULL"
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }

    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.14"
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
        jniLibs {
            keepDebugSymbols += setOf(
                "**/libhev-tun-jni.so",
                "**/libxray.so"
            )
        }
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
        }
    }

}

val gomobileTarget = "android/arm64,android/arm,android/amd64"
val gomobileAndroidApi = "21"
val goBuildRoot = rootDir
val generatedAarDir = layout.buildDirectory.dir("gomobile")
val generatedDebugAar = generatedAarDir.map { it.file("libv2ray-debug.aar") }
val generatedReleaseAar = generatedAarDir.map { it.file("libv2ray-release.aar") }
val symbolsDir = layout.buildDirectory.dir("gomobile/symbols")
val appAar = project.layout.projectDirectory.file("libs/libv2ray.aar")

fun buildStamp(variant: String): String {
    val ts = DateTimeFormatter.ofPattern("yyyyMMddHHmmss")
        .withZone(ZoneOffset.UTC)
        .format(Instant.now())
    return "$variant-$ts"
}

fun hostToolsDir(): File {
    val ndkDir = android.ndkDirectory
    return File(ndkDir, "toolchains/llvm/prebuilt/windows-x86_64/bin")
}

tasks.register<Exec>("ensureGoMobile") {
    workingDir = goBuildRoot
    commandLine("go", "install", "golang.org/x/mobile/cmd/gomobile@latest")
}

tasks.register<Exec>("gomobileInit") {
    dependsOn("ensureGoMobile")
    workingDir = goBuildRoot
    commandLine("gomobile", "init")
}

tasks.register<Exec>("buildGoJniDebug") {
    dependsOn("gomobileInit")
    workingDir = goBuildRoot
    val outAar = generatedDebugAar.get().asFile
    outputs.file(outAar)

    doFirst {
        outAar.parentFile.mkdirs()
    }

    commandLine(
        "gomobile", "bind",
        "-v",
        "-target=$gomobileTarget",
        "-androidapi", gomobileAndroidApi,
        "-gcflags", "all=-N -l",
        "-ldflags", "-X libv2ray.BuildStamp=${buildStamp("debug")}",
        "-o", outAar.absolutePath,
        "./"
    )

    doLast {
        val exploded = generatedAarDir.get().dir("debug-exploded").asFile
        if (exploded.exists()) {
            exploded.deleteRecursively()
        }
        exploded.mkdirs()

        copy {
            from(zipTree(outAar))
            into(exploded)
        }

        copy {
            from(File(exploded, "jni")) {
                include("**/libgojni.so")
            }
            into(symbolsDir.get().dir("debug/jni"))
        }

        val stripExe = File(hostToolsDir(), "llvm-strip.exe")
        File(exploded, "jni").walkTopDown()
            .filter { it.isFile && it.name == "libgojni.so" }
            .forEach { so ->
                exec {
                    commandLine(
                        stripExe.absolutePath,
                        "--strip-debug",
                        so.absolutePath
                    )
                }
            }

        if (appAar.asFile.exists()) {
            appAar.asFile.delete()
        }
        ant.withGroovyBuilder {
            "zip"(
                "destfile" to appAar.asFile.absolutePath,
                "basedir" to exploded.absolutePath
            )
        }
    }
}

tasks.register<Exec>("buildGoJniRelease") {
    dependsOn("gomobileInit")
    workingDir = goBuildRoot
    val outAar = generatedReleaseAar.get().asFile
    outputs.file(outAar)

    doFirst {
        outAar.parentFile.mkdirs()
    }

    commandLine(
        "gomobile", "bind",
        "-v",
        "-target=$gomobileTarget",
        "-androidapi", gomobileAndroidApi,
        "-ldflags", "-X libv2ray.BuildStamp=${buildStamp("release")}",
        "-o", outAar.absolutePath,
        "./"
    )

    doLast {
        val stripExe = File(hostToolsDir(), "llvm-strip.exe")
        val releaseRoot = symbolsDir.get().dir("release")
        val unstrippedRoot = releaseRoot.dir("unstripped").asFile

        copy {
            from(zipTree(outAar)) {
                include("jni/**/libgojni.so")
            }
            into(unstrippedRoot)
        }

        unstrippedRoot.walkTopDown()
            .filter { it.isFile && it.name == "libgojni.so" }
            .forEach { input ->
                val relative = input.relativeTo(unstrippedRoot).path
                val stripped = releaseRoot.file("stripped/$relative").asFile
                stripped.parentFile.mkdirs()
                exec {
                    commandLine(
                        stripExe.absolutePath,
                        "--strip-debug",
                        "-o",
                        stripped.absolutePath,
                        input.absolutePath
                    )
                }
            }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.06.00"))

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.activity:activity-compose:1.9.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.webkit:webkit:1.11.0")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation(files("libs/libv2ray.aar"))
}
