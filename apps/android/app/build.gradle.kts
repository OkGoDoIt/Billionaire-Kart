import java.io.File
import javax.inject.Inject

plugins {
    id("com.android.application") // AGP 9 has Kotlin built in: no kotlin-android plugin
}

// The game's server, for every release build. Debug builds may point at a local server instead (section 3.4 / 10.2).
val releaseLiveOrigin = "https://billionaire-kart.okgodoit.com"
val debugOriginPattern = Regex("^http://localhost:\\d{2,5}$")

// Whether the app may update its own copy of the game (docs/native/offline-updates.md): -PbkGameUpdates=false for a build
// that only ever runs the one it came with.
// Only the direct flavor asks: the one for Google Play never may.
val bkGameUpdates = providers.gradleProperty("bkGameUpdates").orNull != "false"

// Debug-only overrides, read from Gradle properties: -PbkLiveUrl=http://localhost:5210
// -PbkStartPath=/apps/shared/probe.html. They reach BuildConfig of the debug build type only.
val bkLiveUrl = providers.gradleProperty("bkLiveUrl").orNull?.trim()?.trimEnd('/')
if (bkLiveUrl != null && !debugOriginPattern.matches(bkLiveUrl)) {
    throw GradleException("bkLiveUrl must look like http://localhost:5210 (got '$bkLiveUrl')")
}
val bkStartPath = providers.gradleProperty("bkStartPath").orNull?.trim()
if (bkStartPath != null && !bkStartPath.startsWith("/")) {
    throw GradleException("bkStartPath must start with / (got '$bkStartPath')")
}

fun quoted(s: String) = "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

// versionCode: Play refuses a second upload with the same code. -PbkVersionCode or BK_VERSION_CODE sets it; otherwise
// the number of commits on HEAD, which only grows on main (a shallow clone counts 1: release builds need full history).
val repoRootPath = rootProject.layout.projectDirectory.dir("../..").asFile.path
val bkVersionCode = (providers.gradleProperty("bkVersionCode").orNull ?: System.getenv("BK_VERSION_CODE"))?.trim()
    ?: providers.exec { commandLine("git", "-C", repoRootPath, "rev-list", "--count", "HEAD") }.standardOutput.asText.get().trim()
val versionCodeValue = bkVersionCode.toIntOrNull()?.takeIf { it in 1..2_100_000_000 }
    ?: throw GradleException("versionCode must be a whole number from 1 to 2100000000 (got '$bkVersionCode')")

// Play takes the release bundle (bundleRelease). Without the signing key Gradle would still write app-release.aab, and
// Play would refuse it at upload; the build fails instead, unless -PbkAllowUnsigned=true says an unsigned bundle is
// wanted. assembleDirectRelease needs no key: its APK is then named app-direct-release-unsigned.apk, and the Apps workflow builds it
// to run R8 and lint.
val bkAllowUnsigned = providers.gradleProperty("bkAllowUnsigned").orNull == "true"

android {
    namespace = "com.okgodoit.billionairekart"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.okgodoit.billionairekart"
        minSdk = 26
        targetSdk = 36
        versionCode = versionCodeValue
        versionName = "1.0.0"
        buildConfigField("String", "LIVE_ORIGIN", quoted(releaseLiveOrigin))
        buildConfigField("boolean", "GAME_UPDATES", bkGameUpdates.toString())
        buildConfigField("String", "START_PATH", quoted(""))
    }

    // Two ways to a player, with one app id, so on a device one takes the other's place, and they share the save.
    //   direct  the download from the website: the game as the website has it, which keeps itself up to date
    //   play    Google Play: the same game, changed only by the store. -PbkPlayEdition=store builds it with the edition in
    //           editions/store (docs/native/app-store-edition.md) instead, should Google refuse the original.
    flavorDimensions += "channel"
    productFlavors {
        create("direct") {
            dimension = "channel"
            isDefault = true
            buildConfigField("String", "STORE", quoted("direct"))
        }
        create("play") {
            dimension = "channel"
            buildConfigField("String", "STORE", quoted("play"))
            buildConfigField("boolean", "GAME_UPDATES", "false")
        }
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
    implementation("com.google.zxing:core:3.5.4") // offline reader for one player-selected picture, both flavors
    "playImplementation"("com.google.android.gms:play-services-code-scanner:16.1.0")
    constraints {
        "playImplementation"("androidx.fragment:fragment:1.9.2") {
            because("Play services brings in Fragment 1.0.0, which predates the Activity Result APIs")
        }
    }
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}

/* The bundled copy of the game: `tools/build-site.mjs <dir> --stamp --app` copies the committed HEAD (never the working
   tree) into build/generated/<task>/site with version.txt and bundle.json, and never copies assets/bliss.jpg. That
   folder becomes an assets source folder, served at https://appassets.androidplatform.net by SiteAssets. Nothing
   generated is committed. The copy depends only on HEAD, so the task is up to date while HEAD is unchanged. */
abstract class BuildSiteTask : DefaultTask() {
    @get:Inject abstract val execOps: ExecOperations
    @get:OutputDirectory abstract val outputDir: DirectoryProperty
    @get:Internal abstract val repoRoot: DirectoryProperty
    @get:Input abstract val head: Property<String>
    /** An edition of the game (editions/), or "" for the game itself. */
    @get:Input abstract val edition: Property<String>

    @TaskAction
    fun run() {
        val root = repoRoot.get().asFile
        val site = File(outputDir.get().asFile, "site")
        val path = listOfNotNull(System.getenv("PATH"), "/opt/homebrew/bin", "/usr/local/bin").joinToString(":")
        execOps.exec {
            workingDir(root)
            // Android Studio's PATH may not include Homebrew's node: its folders come last, so a node already on
            // PATH (the one CI selects, or a version manager's) is the one that runs.
            environment("PATH", path)
            val kind = if (edition.get().isEmpty()) listOf("--app") else listOf("--edition", edition.get())
            commandLine(listOf("node", File(root, "tools/build-site.mjs").path, site.path, "--stamp") + kind)
        }
        // an edition has to pass its quick check, as the App Store's does
        if (edition.get().isNotEmpty()) execOps.exec {
            workingDir(root)
            environment("PATH", path)
            commandLine("node", File(root, "tools/edition-check.mjs").path, edition.get(), "--quick", "--built", site.path)
        }
        check(!File(site, "assets/bliss.jpg").exists()) { "assets/bliss.jpg must never ship" }
        check(File(site, "version.txt").readText().trim() == head.get()) { "stamped copy does not match HEAD" }
    }
}

abstract class CheckReleaseSigningTask : DefaultTask() {
    @get:Input abstract val signed: Property<Boolean>
    @get:Input abstract val allowUnsigned: Property<Boolean>

    @TaskAction
    fun run() {
        if (!signed.get() && !allowUnsigned.get()) throw GradleException(
            "No release signing key: set bkKeystore, bkKeystorePassword, bkKeyAlias, and bkKeyPassword in " +
                "~/.gradle/gradle.properties (or BK_KEYSTORE and the other BK_ variables), or pass -PbkAllowUnsigned=true " +
                "for an unsigned local bundle."
        )
    }
}

val checkReleaseSigning = tasks.register<CheckReleaseSigningTask>("checkReleaseSigning") {
    signed.set(android.signingConfigs.findByName("release") != null)
    allowUnsigned.set(bkAllowUnsigned)
}
// signPlayReleaseBundle writes outputs/bundle/playRelease/app-play-release.aab, so a refused build leaves no file there.
tasks.matching { it.name == "signPlayReleaseBundle" || it.name == "signDirectReleaseBundle" }.configureEach { dependsOn(checkReleaseSigning) }

val repoRootDir = rootProject.layout.projectDirectory.dir("../..")
val gitHead = providers.exec {
    commandLine("git", "-C", repoRootDir.asFile.path, "rev-parse", "HEAD")
}.standardOutput.asText.map { it.trim() }

fun buildSite(name: String, editionName: String) = tasks.register<BuildSiteTask>(name) {
    repoRoot.set(repoRootDir)
    head.set(gitHead)
    edition.set(editionName)
    outputDir.set(layout.buildDirectory.dir("generated/$name"))
}
val buildSite = buildSite("buildSite", "")
val buildStoreSite = buildSite("buildStoreSite", "store")
val playEdition = providers.gradleProperty("bkPlayEdition").orNull ?: ""
if (playEdition !in listOf("", "store")) throw GradleException("bkPlayEdition is store or left out (got '$playEdition')")

// String resources for Android-owned controls (including before WebView is available).
abstract class LocalizeTask : DefaultTask() {
    @get:Inject abstract val execOps: ExecOperations
    @get:OutputDirectory abstract val outputDir: DirectoryProperty
    @get:Internal abstract val repoRoot: DirectoryProperty

    @TaskAction
    fun run() {
        val out = outputDir.get().asFile
        out.deleteRecursively()
        execOps.exec {
            workingDir(repoRoot.get().asFile)
            environment("PATH", listOfNotNull(System.getenv("PATH"), "/opt/homebrew/bin", "/usr/local/bin").joinToString(":"))
            commandLine("node", "tools/i18n/native.mjs", "--android", out.path)
        }
    }
}

val localizeShell = tasks.register<LocalizeTask>("localizeShell") {
    repoRoot.set(repoRootDir)
    inputs.files(fileTree(repoRootDir) {
        include("tools/i18n/native.mjs", "src/i18n/index.js", "i18n/locales/*/*.json", "apps/android/app/src/main/res/values/strings.xml")
    })
    outputDir.set(layout.buildDirectory.dir("generated/localizeShell"))
}

androidComponents {
    onVariants { variant ->
        val site = if (variant.flavorName == "play" && playEdition == "store") buildStoreSite else buildSite
        variant.sources.assets?.addGeneratedSourceDirectory(site, BuildSiteTask::outputDir)
        variant.sources.res?.addGeneratedSourceDirectory(localizeShell, LocalizeTask::outputDir)
    }
}
