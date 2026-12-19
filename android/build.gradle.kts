plugins {
    id("com.android.application") version "9.5.3"
}

// The game itself is ../app, packed as it is. Its version comes from ../package.json.
val gameVersion = Regex("\"version\": \"([^\"]+)\"").find(file("../package.json").readText())!!.groupValues[1]

android {
    namespace = "io.github.vantipng.p2ppool"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.vantipng.p2ppool" // can never change once the app is on Google Play
        minSdk = 26
        targetSdk = 36
        // Google Play wants a higher number with every upload, so GitHub's build number is used.
        versionCode = System.getenv("GITHUB_RUN_NUMBER")?.toInt() ?: 1
        versionName = gameVersion
    }

    sourceSets["main"].assets.srcDir("../app")

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Set by the GitHub build from the repository secrets; without them the release stays unsigned.
    val keyFile = System.getenv("ANDROID_KEY_FILE")
    if (keyFile != null) {
        signingConfigs.create("upload") {
            storeFile = file(keyFile)
            storeType = "pkcs12"
            storePassword = System.getenv("ANDROID_KEY_PASSWORD")
            keyAlias = "upload"
            keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
        }
        buildTypes["release"].signingConfig = signingConfigs["upload"]
    }
}
