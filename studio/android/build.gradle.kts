plugins {
    id("com.android.application") version "9.5.3"
    id("org.jetbrains.kotlin.plugin.compose") version "2.5.0"
}

android {
    namespace = "studio.doglog"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "studio.doglog"
        minSdk = 28
        targetSdk = 36
        versionCode = providers.gradleProperty("versionCode").orNull?.toInt() ?: 1
        versionName = "2.0.0"
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            manifestPlaceholders["label"] = "Studio Dev"
            manifestPlaceholders["links"] = "false"
        }
        release {
            manifestPlaceholders["label"] = "DogLog Studio"
            manifestPlaceholders["links"] = "true"
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    buildFeatures { compose = true }
    sourceSets["main"].assets.srcDir("build/renderer")
    sourceSets["main"].jniLibs.srcDir("build/jni")
}

kotlin { compilerOptions { optIn.add("androidx.compose.material3.ExperimentalMaterial3ExpressiveApi") } }

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3:1.5.0")
    implementation("androidx.compose.material3.adaptive:adaptive-layout")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.1")
    testImplementation("junit:junit:4.13.2")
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
