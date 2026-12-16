package com.remotefalcon.controlpanel.repository;

import com.remotefalcon.controlpanel.response.dashboard.PsaPlaysResponse;
import com.remotefalcon.library.models.PsaPlayHistory;
import lombok.RequiredArgsConstructor;
import org.bson.Document;
import org.bson.types.ObjectId;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.stereotype.Repository;

import java.util.Date;
import java.util.List;

@Repository
@RequiredArgsConstructor
public class PsaPlayHistoryRepository {
    private final MongoTemplate mongoTemplate;

    public PsaPlaysResponse findPlays(String showId, long startDate, long endDate, int offset, int limit) {
        Document inRange = new Document("$and", List.of(
                new Document("$gte", List.of("$$play.reportedAt", new Date(startDate))),
                new Document("$lte", List.of("$$play.reportedAt", new Date(endDate)))));
        Document filtered = new Document("$filter", new Document("input", "$plays")
                .append("as", "play").append("cond", inRange));
        Document page = mongoTemplate.getCollection(PsaPlayHistory.COLLECTION).aggregate(List.of(
                new Document("$match", new Document("_id", new ObjectId(showId))),
                new Document("$project", new Document("plays", filtered)),
                new Document("$project", new Document("_id", 0)
                        .append("total", new Document("$size", "$plays"))
                        .append("plays", new Document("$slice", List.of("$plays", offset, limit)))))).first();

        if (page == null) {
            return new PsaPlaysResponse(List.of(), 0);
        }
        List<PsaPlaysResponse.Play> plays = page.getList("plays", Document.class).stream()
                .map(event -> new PsaPlaysResponse.Play(event.getString("name"), event.getDate("reportedAt").getTime()))
                .toList();
        return new PsaPlaysResponse(plays, page.getInteger("total"));
    }
}
