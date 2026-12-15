package com.remotefalcon.library.util;

import com.mongodb.client.model.Filters;
import com.remotefalcon.library.models.JukeboxQueuePsa;
import com.remotefalcon.library.models.PsaSequence;
import com.remotefalcon.library.models.PsaShuffleRound;
import com.remotefalcon.library.models.Sequence;
import org.bson.conversions.Bson;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

public final class PsaRotation {
    public static final Comparator<PsaSequence> MANUAL_ORDER = Comparator
            .comparing((PsaSequence psa) -> psa.getOrder() == null ? Integer.MAX_VALUE : psa.getOrder())
            .thenComparing(PsaSequence::getName, Comparator.nullsLast(Comparator.naturalOrder()));
    public static final Comparator<PsaSequence> LEAST_RECENT = Comparator
            .comparing(PsaSequence::getLastPlayed, Comparator.nullsFirst(Comparator.naturalOrder()))
            .thenComparing(MANUAL_ORDER);

    private PsaRotation() {
    }

    public static List<PsaSequence> playable(List<PsaSequence> psas, JukeboxQueuePsa queuePsa,
                                             List<Sequence> sequences) {
        if (psas == null || sequences == null) {
            return List.of();
        }
        var availableNames = sequences.stream().filter(Objects::nonNull)
                .filter(sequence -> !Boolean.FALSE.equals(sequence.getActive()))
                .map(sequence -> key(sequence.getName())).collect(Collectors.toSet());
        return psas.stream().filter(Objects::nonNull)
                .filter(psa -> psa.getName() != null && !psa.getName().isBlank())
                .filter(psa -> !Boolean.FALSE.equals(psa.getEnabled()))
                .filter(psa -> !JukeboxQueuePsaPolicy.selects(queuePsa, psa.getName()))
                .filter(psa -> availableNames.contains(key(psa.getName())))
                .toList();
    }

    public static Selection shuffle(List<PsaSequence> candidates, PsaShuffleRound previous, boolean burst) {
        Map<String, PsaSequence> eligible = new LinkedHashMap<>();
        candidates.forEach(psa -> eligible.putIfAbsent(key(psa.getName()), psa));
        if (eligible.isEmpty()) {
            return new Selection(List.of(), previous);
        }

        List<String> order = previous == null ? List.of() : previous.getOrder();
        int cursor = previous == null ? 0 : previous.getNextIndex();
        String last = previous == null ? candidates.stream()
                .filter(psa -> psa.getLastPlayed() != null).max(LEAST_RECENT)
                .map(psa -> key(psa.getName())).orElse(null) : previous.getLast();

        List<String> next = new ArrayList<>();
        if (!burst && cursor < order.size()) {
            next.addAll(order.subList(cursor, order.size()).stream().filter(eligible::containsKey).toList());
            List<String> added = new ArrayList<>(eligible.keySet());
            added.removeAll(order);
            Collections.shuffle(added);
            next.addAll(added);
        }
        if (next.isEmpty()) {
            next.addAll(eligible.keySet());
            Collections.shuffle(next);
            if (next.size() > 1 && next.get(0).equals(last)) {
                Collections.swap(next, 0, 1);
            }
            if (next.size() > 2 && next.equals(order)) {
                Collections.swap(next, next.size() - 2, next.size() - 1);
            }
            cursor = 0;
        } else {
            next.addAll(0, order.subList(0, cursor));
        }

        int nextIndex = burst ? next.size() : cursor + 1;
        List<PsaSequence> selected = next.subList(cursor, nextIndex).stream().map(eligible::get).toList();
        return new Selection(selected, new PsaShuffleRound(UUID.randomUUID().toString(), next, nextIndex,
                next.get(nextIndex - 1)));
    }

    public static Optional<PsaSequence> nextInManualOrder(List<PsaSequence> candidates, Boolean shuffleEnabled) {
        if (shuffleEnabled == null) {
            return candidates.stream().min(LEAST_RECENT);
        }
        List<PsaSequence> ordered = candidates.stream().sorted(MANUAL_ORDER).toList();
        return ordered.stream().filter(psa -> psa.getLastPlayed() != null).max(LEAST_RECENT)
                .map(last -> ordered.get((ordered.indexOf(last) + 1) % ordered.size()))
                .or(() -> ordered.stream().findFirst());
    }

    public static PsaShuffleRound playNext(PsaShuffleRound round, String name) {
        String key = key(name);
        List<String> order = round == null ? new ArrayList<>() : new ArrayList<>(round.getOrder());
        int cursor = round == null ? 0 : round.getNextIndex();
        int index = order.indexOf(key);
        if (index >= cursor) {
            order.remove(index);
            order.add(cursor++, key);
        }
        return new PsaShuffleRound(UUID.randomUUID().toString(), order, cursor, key);
    }

    public static Bson unchangedRound(PsaShuffleRound previous) {
        return Filters.and(Filters.eq("shufflePsas", true),
                Filters.eq("psaShuffleRound.revision", previous == null ? null : previous.getRevision()));
    }

    private static String key(String name) {
        return name == null ? "" : name.toLowerCase(Locale.ROOT);
    }

    public record Selection(List<PsaSequence> psas, PsaShuffleRound round) {
    }
}
