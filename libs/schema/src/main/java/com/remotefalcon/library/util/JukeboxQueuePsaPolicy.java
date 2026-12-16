package com.remotefalcon.library.util;

import com.remotefalcon.library.models.JukeboxQueuePsa;
import com.remotefalcon.library.models.Request;
import org.bson.Document;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

public final class JukeboxQueuePsaPolicy {
    private JukeboxQueuePsaPolicy() {
    }

    public static String requesterKey(JukeboxQueuePsa setting, String requesterSecret, String clientIp) {
        if (setting == null || requesterSecret == null || requesterSecret.isBlank() || clientIp == null || clientIp.isBlank()) {
            return null;
        }
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(requesterSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String input = "jukebox-queue-psa:" + clientIp.strip().toLowerCase(Locale.ROOT);
            return HexFormat.of().formatHex(mac.doFinal(input.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Unable to generate a Jukebox requester key", e);
        }
    }

    public static boolean selects(JukeboxQueuePsa setting, String name) {
        return setting != null && name != null && name.equalsIgnoreCase(setting.getSequenceName());
    }

    public static boolean thresholdReached(JukeboxQueuePsa setting, List<Request> requests) {
        return setting != null && requests != null && requests.stream()
                .filter(Objects::nonNull)
                .map(Request::getQueueRequesterKey)
                .filter(key -> key != null && !key.isBlank())
                .distinct()
                .limit(setting.effectiveThreshold())
                .count() >= setting.effectiveThreshold();
    }

    // Re-evaluate the same threshold against the persisted queue in the write that
    // claims playback. A stale status poll must not claim the announcement twice.
    public static Document thresholdReachedExpression() {
        Document keys = new Document("$ifNull", List.of("$requests.queueRequesterKey", List.of()));
        Document distinct = new Document("$setDifference", List.of(keys, Arrays.asList(null, "")));
        Document threshold = new Document("$ifNull",
                List.of("$jukeboxQueuePsa.threshold", JukeboxQueuePsa.DEFAULT_THRESHOLD));
        return new Document("$gte", List.of(new Document("$size", distinct), threshold));
    }
}
