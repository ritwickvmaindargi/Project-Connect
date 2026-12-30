plugins { id("com.android.application") }

android {
    namespace = "com.procohort.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.procohort.app" // permanent: it can never change once the app is on Google Play
        minSdk = 24
        targetSdk = 36
        versionCode = 1 // raise by 1 for every upload to Google Play
        versionName = "1.0.0"
    }
    // Release builds come out unsigned; they are signed outside the repository (README.md).
    lint { abortOnError = true }
}

dependencies { implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.6.2") }
