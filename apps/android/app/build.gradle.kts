import java.io.File
import java.time.Instant
import javax.inject.Inject

plugins {
    id("com.android.application") // AGP 9 has Kotlin built in: no kotlin-android plugin
}

// The live origin every release build loads. Debug builds may point at a local server instead (section 3.4 / 10.2).
val releaseLiveOrigin = "https://billionaire-kart.okgodoit.com"
val debugOriginPattern = Regex("^http://localhost:\\d{2,5}$")

// Debug-only overrides, read from Gradle properties: -PbkLiveUrl=http://localhost:5210 -PbkForceBundled=true
// -PbkStartPath=/apps/shared/probe.html. They reach BuildConfig of the debug build type only.
val bkLiveUrl = providers.gradleProperty("bkLiveUrl").orNull?.trim()?.trimEnd('/')
if (bkLiveUrl != null && !debugOriginPattern.matches(bkLiveUrl)) {
    throw GradleException("bkLiveUrl must look like http://localhost:5210 (got '$bkLiveUrl')")
}
val bkForceBundled = providers.gradleProperty("bkForceBundled").orNull == "true"
val bkStartPath = providers.gradleProperty("bkStartPath").orNull?.trim()
if (bkStartPath != null && !bkStartPath.startsWith("/")) {
    throw GradleException("bkStartPath must start with / (got '$bkStartPath')")
}

fun quoted(s: String) = "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

android {
    namespace = "com.okgodoit.billionairekart"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.okgodoit.billionairekart"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "LIVE_ORIGIN", quoted(releaseLiveOrigin))
        buildConfigField("boolean", "FORCE_BUNDLED", "false")
        buildConfigField("String", "START_PATH", quoted(""))
        buildConfigField("String", "STORE", quoted("play"))
    }

    buildFeatures { buildConfig = true }

    signingConfigs {
        // Release signing comes from ~/.gradle/gradle.properties or the environment; no key lives in the repository.
        val store = providers.gradleProperty("bkKeystore").orNull ?: System.getenv("BK_KEYSTORE")
        if (store != null) {
            create("release") {
                storeFile = File(store)
                storePassword = providers.gradleProperty("bkKeystorePassword").orNull ?: System.getenv("BK_KEYSTORE_PASSWORD")
                keyAlias = providers.gradleProperty("bkKeyAlias").orNull ?: System.getenv("BK_KEY_ALIAS")
                keyPassword = providers.gradleProperty("bkKeyPassword").orNull ?: System.getenv("BK_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "LIVE_ORIGIN", quoted(bkLiveUrl ?: releaseLiveOrigin))
            buildConfigField("boolean", "FORCE_BUNDLED", bkForceBundled.toString())
            buildConfigField("String", "START_PATH", quoted(bkStartPath ?: ""))
            buildConfigField("String", "STORE", quoted("dev"))
        }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.activity:activity:1.13.0")
    implementation("androidx.core:core:1.17.0")
    implementation("androidx.core:core-splashscreen:1.2.0")
    implementation("androidx.browser:browser:1.10.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}

/* The bundled copy of the game: tools/build-site.mjs writes the published folder into build/generated/site-assets/site,
   which becomes an assets source folder (served at https://appassets.androidplatform.net by SiteAssets). It uses
   --stamp (a copy of the committed tree with version.txt and bundle.json) when build-site.mjs knows that option;
   until then it copies the working tree and writes version.txt and bundle.json here. Nothing generated is committed. */
abstract class BuildSiteTask : DefaultTask() {
    @get:Inject abstract val execOps: ExecOperations
    @get:OutputDirectory abstract val outputDir: DirectoryProperty
    @get:Internal abstract val repoRoot: DirectoryProperty
    @get:Input abstract val head: Property<String>

    @TaskAction
    fun run() {
        val root = repoRoot.get().asFile
        val site = File(outputDir.get().asFile, "site")
        val script = File(root, "tools/build-site.mjs")
        val stamp = script.readText().contains("--stamp")
        execOps.exec {
            workingDir(root)
            // Android Studio's PATH may not include Homebrew's node.
            environment("PATH", "/opt/homebrew/bin:/usr/local/bin:" + (System.getenv("PATH") ?: ""))
            commandLine(listOf("node", script.path, site.path) + (if (stamp) listOf("--stamp") else emptyList()))
        }
        if (!stamp) {
            val sha = head.get()
            File(site, "version.txt").writeText(sha + "\n")
            File(site, "bundle.json").writeText(
                "{\"sha\":\"$sha\",\"builtAt\":\"${Instant.now()}\",\"contract\":1}\n")
        }
        // The owner's private photo is gitignored but present in working trees: it never ships.
        File(site, "assets/bliss.jpg").delete()
    }
}

val repoRootDir = rootProject.layout.projectDirectory.dir("../..")
val gitHead = providers.exec {
    commandLine("git", "-C", repoRootDir.asFile.path, "rev-parse", "HEAD")
}.standardOutput.asText.map { it.trim() }

val buildSite = tasks.register<BuildSiteTask>("buildSite") {
    repoRoot.set(repoRootDir)
    head.set(gitHead)
    outputDir.set(layout.buildDirectory.dir("generated/site-assets"))
    outputs.upToDateWhen { false } // the working-tree copy has no cheap fingerprint; copying takes seconds
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(buildSite, BuildSiteTask::outputDir)
    }
}
