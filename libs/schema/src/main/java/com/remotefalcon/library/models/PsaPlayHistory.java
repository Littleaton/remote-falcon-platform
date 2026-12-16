package com.remotefalcon.library.models;

/** Storage contract shared by the FPP playback reporter and Analytics. */
public final class PsaPlayHistory {
    public static final String COLLECTION = "psaPlayHistory";
    public static final int MAX_PLAYS = 2_000;

    private PsaPlayHistory() {
    }
}
