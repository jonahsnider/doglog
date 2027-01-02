plugins {
    id("com.android.application") version "9.5.3"
    id("io.sentry.android.gradle") version "6.30.0"
    id("org.jetbrains.kotlin.plugin.compose") version "2.5.0"
}

sentry {
    org.set("jonah-snider")
    projectName.set("doglog-studio")
    autoInstallation.enabled.set(false)
    tracingInstrumentation.enabled.set(false)
    ignoredBuildTypes.set(setOf("debug"))
    autoUploadProguardMapping.set(
        providers.environmentVariable("SENTRY_AUTH_TOKEN").map { it.isNotBlank() }.orElse(false)
    )
}

android {
    namespace = "studio.doglog"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "studio.doglog"
        // Match the ABIs built by build-native.sh, even when dependencies ship more.
        ndk { abiFilters += setOf("arm64-v8a", "x86_64") }
        minSdk = 28
        targetSdk = 36
        versionCode = providers.gradleProperty("versionCode").orNull?.toInt() ?: 1
        versionName = "2.0.0"
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            manifestPlaceholders["label"] = "Studio Dev"
            manifestPlaceholders["launcherLabel"] = "Studio Dev"
            manifestPlaceholders["links"] = "false"
        }
        release {
            manifestPlaceholders["label"] = "DogLog Studio"
            manifestPlaceholders["launcherLabel"] = "DogLog"
            manifestPlaceholders["links"] = "true"
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    sourceSets["main"].assets.srcDir("build/renderer")
    sourceSets["main"].jniLibs.srcDir("build/jni")
}

kotlin { compilerOptions { optIn.add("androidx.compose.material3.ExperimentalMaterial3ExpressiveApi") } }

dependencies {
    implementation("io.sentry:sentry-android:8.69.1")
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3:1.5.0")
    implementation("androidx.compose.material3.adaptive:adaptive-layout")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.1")
    testImplementation("junit:junit:4.13.2")
    // Android stubs org.json in local tests.
    testImplementation("org.json:json:20251224")
}

tasks.named("preBuild") {
    doFirst {
        for (asset in
            listOf(
                "renderer/embed/index.html",
                "renderer/icons/dashboard.png",
                "jni/arm64-v8a/libstudio.so",
                "jni/x86_64/libstudio.so",
            )) {
            check(file("build/$asset").isFile) {
                "Run pnpm android:generate in studio before building."
            }
        }
    }
}
