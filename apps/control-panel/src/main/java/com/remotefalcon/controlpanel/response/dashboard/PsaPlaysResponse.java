package com.remotefalcon.controlpanel.response.dashboard;

import java.util.List;

public record PsaPlaysResponse(List<Play> plays, int total) {
    public record Play(String name, long reportedAtMs) {
    }
}
