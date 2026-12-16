package com.remotefalcon.controlpanel.repository;

import com.remotefalcon.controlpanel.response.dashboard.PsaPlaysResponse;
import com.remotefalcon.library.models.PsaPlayHistory;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.data.mongo.DataMongoTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.MongoDBContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.util.Date;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@DataMongoTest
@Import(PsaPlayHistoryRepository.class)
@Testcontainers
class PsaPlayHistoryRepositoryTest {
    @Container
    static MongoDBContainer mongo = new MongoDBContainer("mongo:7.0");

    @DynamicPropertySource
    static void mongoProps(DynamicPropertyRegistry registry) {
        registry.add("spring.data.mongodb.uri", mongo::getReplicaSetUrl);
    }

    @Autowired
    MongoTemplate mongoTemplate;

    @Autowired
    PsaPlayHistoryRepository repository;

    @Test
    void readsOnlyTheShowsDateRangeAndPagesMostRecentFirst() {
        ObjectId showId = new ObjectId();
        Instant start = Instant.parse("2026-12-16T01:00:00Z");
        Instant end = start.plusSeconds(3600);
        mongoTemplate.getCollection(PsaPlayHistory.COLLECTION).insertMany(List.of(
                new Document("_id", showId).append("plays", List.of(
                        play("After range", end.plusSeconds(1)),
                        play("Busy Car", end), play("Santa joke", start), play("Before range", start.minusSeconds(1)))),
                new Document("_id", new ObjectId()).append("plays", List.of(play("Another show", end)))));

        assertThat(repository.findPlays(showId.toHexString(), start.toEpochMilli(), end.toEpochMilli(), 0, 1))
                .isEqualTo(new PsaPlaysResponse(List.of(new PsaPlaysResponse.Play("Busy Car", end.toEpochMilli())), 2));
        assertThat(repository.findPlays(showId.toHexString(), start.toEpochMilli(), end.toEpochMilli(), 1, 1))
                .isEqualTo(new PsaPlaysResponse(List.of(new PsaPlaysResponse.Play("Santa joke", start.toEpochMilli())), 2));
        assertThat(repository.findPlays(new ObjectId().toHexString(), start.toEpochMilli(), end.toEpochMilli(), 0, 1))
                .isEqualTo(new PsaPlaysResponse(List.of(), 0));
    }

    private Document play(String name, Instant reportedAt) {
        return new Document("name", name).append("reportedAt", Date.from(reportedAt));
    }
}
