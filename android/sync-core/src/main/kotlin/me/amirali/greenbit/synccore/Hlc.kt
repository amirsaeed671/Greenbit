package me.amirali.greenbit.synccore

/**
 * Hybrid logical clock, identical to src/core/hlc.ts:
 * `<ms base36, 9 chars>:<counter base36, 4 chars>:<deviceId>`, compared as plain strings.
 */
data class Clock(val ms: Long, val counter: Long, val device: String) {
    fun encode(): String = "${ms.toString(36).padStart(9, '0')}:${counter.toString(36).padStart(4, '0')}:$device"

    /** Local event: advance past the wall clock and the last stamp. */
    fun tick(now: Long): Clock = if (now > ms) Clock(now, 0, device) else Clock(ms, counter + 1, device)

    /** Remote stamp observed: never fall behind it. */
    fun receive(remote: String, now: Long): Clock {
        val r = decode(remote)
        val m = maxOf(ms, r.ms, now)
        val c = when {
            m == ms && m == r.ms -> maxOf(counter, r.counter) + 1
            m == ms -> counter + 1
            m == r.ms -> r.counter + 1
            else -> 0
        }
        return Clock(m, c, device)
    }

    companion object {
        fun decode(s: String): Clock {
            val parts = s.split(":")
            return Clock(parts[0].toLong(36), parts[1].toLong(36), parts.drop(2).joinToString(":"))
        }

        fun newer(a: String?, b: String?): Boolean = (a ?: "") > (b ?: "")
    }
}
