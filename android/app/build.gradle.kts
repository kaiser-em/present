plugins {
    id("com.android.application")
}

// Les fichiers de l'app web (index.html, css/, js/, assets/) restent à la racine du dépôt :
// ils sont copiés dans les assets Android à chaque build, sans duplication dans le dépôt.
val webRoot: File = rootProject.projectDir.parentFile

val syncWebAssets = tasks.register<Copy>("syncWebAssets") {
    from(webRoot) {
        include("index.html", "manifest.json", "progress-data.json")
        include("css/**", "js/**", "assets/**")
    }
    into(layout.buildDirectory.dir("generated/webassets"))
}

tasks.named("preBuild").configure { dependsOn(syncWebAssets) }

android {
    namespace = "net.present.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "net.present.app"
        minSdk = 24
        targetSdk = 34
        versionCode = 3100
        versionName = "3.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/webassets"))
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.0")
}
