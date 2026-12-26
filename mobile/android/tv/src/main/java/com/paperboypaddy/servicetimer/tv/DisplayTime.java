package com.paperboypaddy.servicetimer.tv;

/** One monotonic time sample for the countdown, connection status and pairing prompts. */
final class DisplayTime {
    final long age;
    final boolean lost;

    DisplayTime(boolean local, long sampledAt, long now) {
        age = Math.max(0, now - sampledAt);
        lost = !local && age >= 10_000;
    }

    // Estimate when the kiosk read its clock, including half of the trip to the TV.
    static long midpoint(long sent, long received) {
        return sent + (received - sent) / 2;
    }

    long remaining(Long deadline, long kioskNow, long paused) {
        return deadline == null ? paused : deadline - kioskNow - age;
    }

    boolean visible(long ttl) {
        return !lost && age < ttl;
    }
}
