plugins {
    id("com.android.application") version "9.2.1" apply false
    // The Android plugin has Kotlin built in, but its default compiler is older than the
    // Kotlin the Firebase AI libraries are built with. Putting a newer one on the classpath raises it.
    id("org.jetbrains.kotlin.android") version "2.3.21" apply false
    id("com.google.gms.google-services") version "4.5.0" apply false
}
