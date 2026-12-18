plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.android)
}

android {
  namespace = "th.go.police.nachaliang.italkpoc"
  compileSdk = 34

  defaultConfig {
    applicationId = "th.go.police.nachaliang.italkpoc"
    minSdk = 26
    targetSdk = 34
    versionCode = 31
    versionName = "3.1"
  }

  buildTypes {
    release {
      isMinifyEnabled = false
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  kotlinOptions {
    jvmTarget = "17"
  }
}

dependencies {
}
