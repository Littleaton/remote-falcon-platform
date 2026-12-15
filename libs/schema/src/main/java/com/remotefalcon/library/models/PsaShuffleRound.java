package com.remotefalcon.library.models;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class PsaShuffleRound {
    private String revision;
    private List<String> order;
    private int nextIndex;
    private String last;
}
