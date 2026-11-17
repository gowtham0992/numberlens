plugins {
    id("com.android.application")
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

    buildFeatures {
        // BuildConfig.DEBUG picks the App Check provider.
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

dependencies {
    // Firebase AI Logic, with the on-device (Gemini Nano through AICore) part.
    // The on-device artifact is not in the Firebase BoM yet, so versions are stated.
    implementation("com.google.firebase:firebase-ai:18.2.0")
    implementation("com.google.firebase:firebase-ai-ondevice:16.0.0-beta08")
    // App Check is required by Firebase AI Logic: debug provider while developing, Play Integrity in release.
    implementation("com.google.firebase:firebase-appcheck-debug:20.1.0")
    implementation("com.google.firebase:firebase-appcheck-playintegrity:20.1.0")

    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.0")
    implementation("androidx.webkit:webkit:1.13.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
}
