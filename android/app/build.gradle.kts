import java.util.Properties

// Release signing reads android/keystore.properties, which is never committed.
// Without that file the release build is left unsigned and the debug build is unaffected.
val keystoreFile = rootProject.file("keystore.properties")
val keystore = Properties().apply { if (keystoreFile.exists()) keystoreFile.inputStream().use { load(it) } }

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.serialization")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
    id("com.google.gms.google-services")
}

android {
    namespace = "com.numberlens.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.numberlens.app"
        // firebase-ai-ondevice needs API 26.
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    signingConfigs {
        if (keystoreFile.exists()) {
            create("release") {
                storeFile = rootProject.file(keystore.getProperty("storeFile"))
                storePassword = keystore.getProperty("storePassword")
                keyAlias = keystore.getProperty("keyAlias")
                keyPassword = keystore.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        debug {
            // Signed with the same key as the release when that key is present, so one build can be installed
            // over the other on a test phone without wiping what the app has saved.
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
        release {
            // Not shrunk yet. R8 would cut this build well below its 15 MB, but a shrunk build has to be proven
            // on a real phone first (the Firebase and AICore libraries are reached by reflection), and it has not been.
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures {
        // BuildConfig.DEBUG picks the App Check provider.
        buildConfig = true
        // The home screen, saved bills and navigation are Jetpack Compose.
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

dependencies {
    // A Google library pulls in an old Fragment that breaks Activity Result callbacks; state a current one.
    implementation("androidx.fragment:fragment:1.8.6")
    // Firebase AI Logic, with the on-device (Gemini Nano through AICore) part.
    // The on-device artifact is not in the Firebase BoM yet, so versions are stated.
    implementation("com.google.firebase:firebase-ai:18.2.0")
    implementation("com.google.firebase:firebase-ai-ondevice:16.0.0-beta08")
    // App Check is required by Firebase AI Logic: debug provider while developing, Play Integrity in release.
    // Debug builds only: a release must not contain a provider that accepts a hand-registered token.
    debugImplementation("com.google.firebase:firebase-appcheck-debug:20.1.0")
    implementation("com.google.firebase:firebase-appcheck-playintegrity:20.1.0")

    // Structured output on both paths: the schema is generated from Reading.kt.
    ksp("com.google.firebase:firebase-ai-ksp-processor:17.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.11.0")
    // Remote Config: the cloud model name and the cloud-photo kill switch, the same keys as on the web.
    implementation(platform("com.google.firebase:firebase-bom:35.2.0"))
    implementation("com.google.firebase:firebase-config")

    implementation("androidx.activity:activity-ktx:1.12.4")
    implementation("androidx.activity:activity-compose:1.12.4")
    // Jetpack Compose with Material 3, for the app's own screens.
    implementation(platform("androidx.compose:compose-bom:2026.05.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.0")
    implementation("androidx.webkit:webkit:1.13.0")
    // The native camera screen.
    implementation("androidx.camera:camera-core:1.6.2")
    implementation("androidx.camera:camera-camera2:1.6.2")
    implementation("androidx.camera:camera-lifecycle:1.6.2")
    implementation("androidx.camera:camera-view:1.6.2")
    // Photos from a camera store their rotation separately; this reads it.
    implementation("androidx.exifinterface:exifinterface:1.4.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
}
