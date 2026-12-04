// Greenbit's sync protocol for the Android side (plan §3.4): keys, AES-GCM + gzip, the clock,
// and the relay client. Plain Kotlin/JVM with no Android dependencies, so it builds and is tested
// anywhere with a JDK: `./gradlew -p sync-core test` (no Android SDK needed).
plugins {
    kotlin("jvm")
}

// Java 17 bytecode (what the Android app compiles to), from whichever JDK runs Gradle.
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    testImplementation(kotlin("test"))
    testImplementation("junit:junit:4.13.2")
}

tasks.test {
    // The shared vectors live at the repo root: fixtures/sync-vectors.
    systemProperty("greenbit.vectors", rootProject.projectDir.resolve("../fixtures/sync-vectors").canonicalPath.let { p ->
        if (file(p).exists()) p else projectDir.resolve("../../fixtures/sync-vectors").canonicalPath
    })
    // UPDATE_VECTORS=1 rewrites fixtures/sync-vectors/kotlin-sealed.json (checked by the web tests).
    environment("UPDATE_VECTORS", System.getenv("UPDATE_VECTORS") ?: "")
    testLogging { events("passed", "failed", "skipped"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
