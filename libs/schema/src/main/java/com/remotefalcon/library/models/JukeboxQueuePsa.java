package com.remotefalcon.library.models;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@AllArgsConstructor
@NoArgsConstructor
public class JukeboxQueuePsa {
    public static final int DEFAULT_THRESHOLD = 3;

    private String sequenceName;
    private Integer threshold;

    public int effectiveThreshold() {
        return threshold == null ? DEFAULT_THRESHOLD : threshold;
    }
}
