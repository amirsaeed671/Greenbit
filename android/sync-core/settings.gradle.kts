// Lets sync-core build on its own (no Android SDK): ./gradlew -p sync-core test
// When built as part of the Android project, android/settings.gradle includes it instead and this file is ignored.
pluginManagement {
    repositories { mavenCentral(); gradlePluginPortal() }
    plugins { kotlin("jvm") version "2.4.21" }
}
dependencyResolutionManagement { repositories { mavenCentral() } }
rootProject.name = "sync-core"
