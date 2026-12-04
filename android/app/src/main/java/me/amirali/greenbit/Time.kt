package me.amirali.greenbit

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** The same date and time strings the web app uses, in the device's local time. */
object Time {
    private val isoMs = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)
    private val hm = DateTimeFormatter.ofPattern("HH:mm")
    private val localMinute = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm")

    /** YYYY-MM-DD */
    fun today(): String = LocalDate.now().toString()
    fun tomorrow(): String = LocalDate.now().plusDays(1).toString()
    /** HH:mm */
    fun nowTime(): String = LocalDateTime.now().format(hm)
    /** Like JavaScript's toISOString(): 2026-12-09T10:00:00.000Z */
    fun nowIso(): String = isoMs.format(Instant.now())
    fun iso(ms: Long): String = isoMs.format(Instant.ofEpochMilli(ms))
    /** Local 'YYYY-MM-DDTHH:mm' */
    fun nowLocal(): String = LocalDateTime.now().format(localMinute)
    fun localAt(ms: Long): String = LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), ZoneId.systemDefault()).format(localMinute)
    fun localToMs(local: String): Long = LocalDateTime.parse(local, localMinute).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    fun nextMidnightMs(): Long = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
}
