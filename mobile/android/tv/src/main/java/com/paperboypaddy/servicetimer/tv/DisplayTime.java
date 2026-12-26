package com.paperboypaddy.servicetimer.tv;

/** One monotonic time sample for the countdown, connection status and pairing prompts. */
final class DisplayTime {
    final long age;
    final boolean lost;
    private final long promptAge;

    DisplayTime(boolean local, long requested, long sampledAt, long now) {
        age = Math.max(0, now - sampledAt);
        // The midpoint estimates countdown time. A prompt could be as old as the request.
        promptAge = local ? age : Math.max(0, now - requested);
        lost = !local && DisplayResponse.expired(requested, now);
    }

    // Estimate when the kiosk read its clock, including half of the trip to the TV.
    static long midpoint(long sent, long received) {
        return sent + (received - sent) / 2;
    }

    long remaining(Long deadline, long kioskNow, long paused) {
        return deadline == null ? paused : deadline - kioskNow - age;
    }

    boolean visible(long ttl) {
        return !lost && promptAge < ttl;
    }
}
