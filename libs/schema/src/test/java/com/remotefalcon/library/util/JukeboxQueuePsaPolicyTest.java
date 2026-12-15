package com.remotefalcon.library.util;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.remotefalcon.library.models.JukeboxQueuePsa;
import com.remotefalcon.library.models.Request;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class JukeboxQueuePsaPolicyTest {
    @Test
    void defaultsToThreeDistinctQueuedRequestersAndIgnoresUnidentifiedEntries() {
        List<Request> queue = List.of(request("a"), request("a"), request("b"), request(null), request(""));
        assertThat(JukeboxQueuePsaPolicy.thresholdReached(new JukeboxQueuePsa("Busy Car", null), queue)).isFalse();
        assertThat(JukeboxQueuePsaPolicy.thresholdReached(new JukeboxQueuePsa("Busy Car", 2), queue)).isTrue();
        assertThat(JukeboxQueuePsaPolicy.thresholdReached(new JukeboxQueuePsa("Busy Car", null),
                List.of(request("a"), request("b"), request("c")))).isTrue();
    }

    @Test
    void requesterKeysAreScopedToTheShowAndAreNotInRequestJson() throws Exception {
        JukeboxQueuePsa setting = new JukeboxQueuePsa("Busy Car", 3);
        String key = JukeboxQueuePsaPolicy.requesterKey(setting, "first-show", "203.0.113.1");
        assertThat(key).isEqualTo(JukeboxQueuePsaPolicy.requesterKey(setting, "first-show", "203.0.113.1"));
        assertThat(key).isNotEqualTo(JukeboxQueuePsaPolicy.requesterKey(setting, "second-show", "203.0.113.1"));
        assertThat(JukeboxQueuePsaPolicy.requesterKey(null, "first-show", "203.0.113.1")).isNull();
        assertThat(new ObjectMapper().writeValueAsString(request(key))).doesNotContain("queueRequesterKey", key);
    }

    private static Request request(String requesterKey) {
        return Request.builder().queueRequesterKey(requesterKey).build();
    }
}
