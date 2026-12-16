package com.remotefalcon.library.util;

import com.remotefalcon.library.models.JukeboxQueuePsa;
import com.remotefalcon.library.models.PsaSequence;
import com.remotefalcon.library.models.PsaShuffleRound;
import com.remotefalcon.library.models.Sequence;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

class PsaRotationTest {
    @Test
    void singlePicksFinishEachRoundWithoutRepeatingThePreviousOrderOrBoundaryClip() {
        List<PsaSequence> psas = List.of(psa("Santa"), psa("Elf"), psa("Reindeer"));
        PsaShuffleRound state = null;
        List<String> previous = List.of();
        for (int round = 0; round < 12; round++) {
            List<String> played = new ArrayList<>();
            for (int pick = 0; pick < psas.size(); pick++) {
                PsaRotation.Selection selection = PsaRotation.shuffle(psas, state, false);
                played.add(selection.psas().get(0).getName());
                state = selection.round();
            }
            assertEquals(Set.of("Santa", "Elf", "Reindeer"), Set.copyOf(played));
            if (!previous.isEmpty()) {
                assertNotEquals(previous.get(previous.size() - 1), played.get(0));
                assertNotEquals(previous, played);
            }
            previous = played;
        }
    }

    @Test
    void twoPsasAlternateBetweenBursts() {
        List<PsaSequence> psas = List.of(psa("Santa"), psa("Elf"));
        PsaRotation.Selection first = PsaRotation.shuffle(psas, null, true);
        PsaRotation.Selection second = PsaRotation.shuffle(psas, first.round(), true);
        assertEquals(2, first.psas().size());
        assertNotEquals(first.psas().get(1), second.psas().get(0));
    }

    @Test
    void switchingShuffleOffResumesTheSavedManualOrder() {
        PsaSequence santa = psa("Santa");
        santa.setOrder(0);
        santa.setLastPlayed(LocalDateTime.of(2026, 12, 14, 19, 0));
        PsaSequence elf = psa("Elf");
        elf.setOrder(1);
        elf.setLastPlayed(santa.getLastPlayed().plusMinutes(1));
        PsaSequence reindeer = psa("Reindeer");
        reindeer.setOrder(2);
        reindeer.setLastPlayed(santa.getLastPlayed().plusSeconds(30));

        List<PsaSequence> candidates = List.of(elf, reindeer, santa);
        assertEquals(reindeer, PsaRotation.nextInManualOrder(candidates, false).orElseThrow());
        assertEquals(santa, PsaRotation.nextInManualOrder(candidates, null).orElseThrow());
    }

    @Test
    void removedClipsAreSkippedAndAnOverrideConsumesItsUpcomingSlot() {
        PsaShuffleRound previous = new PsaShuffleRound("1", List.of("santa", "elf", "reindeer", "snowman"), 1, "santa");
        PsaShuffleRound afterOverride = PsaRotation.playNext(previous, "Snowman");
        PsaRotation.Selection next = PsaRotation.shuffle(List.of(psa("Santa"), psa("Reindeer"), psa("Snowman")),
                afterOverride, false);
        assertEquals(List.of("Reindeer"), next.psas().stream().map(PsaSequence::getName).toList());
        assertEquals(3, next.round().getNextIndex());
    }

    @Test
    void shuffleExcludesBusyCarDisabledAndUnavailableClips() {
        List<PsaSequence> candidates = List.of(psa("Santa"), psa("Elf"), psa("Busy Car"), psa("Snowman"),
                PsaSequence.builder().name("Reindeer").enabled(false).build());
        List<Sequence> synced = List.of(Sequence.builder().name("Santa").active(true).build(),
                Sequence.builder().name("Busy Car").active(true).build(),
                Sequence.builder().name("Reindeer").active(true).build(),
                Sequence.builder().name("Snowman").active(false).build());
        List<PsaSequence> playable = PsaRotation.playable(candidates, new JukeboxQueuePsa("Busy Car", 3), synced);
        assertEquals(List.of("Santa"), playable.stream().map(PsaSequence::getName).toList());
        PsaRotation.Selection only = PsaRotation.shuffle(playable, null, false);
        assertEquals(playable, PsaRotation.shuffle(playable, only.round(), false).psas());
    }

    private PsaSequence psa(String name) {
        return PsaSequence.builder().name(name).enabled(true).build();
    }
}
