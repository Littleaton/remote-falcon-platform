package com.remotefalcon.plugins.api.repository;

import com.mongodb.ErrorCategory;
import com.mongodb.MongoException;
import com.mongodb.MongoWriteException;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import com.mongodb.client.model.UpdateOptions;
import com.mongodb.client.model.Updates;
import com.remotefalcon.library.models.PsaPlayHistory;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

@ApplicationScoped
public class PsaPlayHistoryRepository {
  private static final Logger LOG = Logger.getLogger(PsaPlayHistoryRepository.class);
  // Keep an inactive show's history through the next annual show season.
  private static final long INACTIVE_EXPIRY_DAYS = 400;

  @Inject
  MongoClient mongoClient;

  @ConfigProperty(name = "quarkus.mongodb.database")
  String database;

  public MongoCollection<Document> collection() {
    return mongoClient.getDatabase(database).getCollection(PsaPlayHistory.COLLECTION);
  }

  void ensureExpiryIndex(@Observes StartupEvent event) {
    try {
      collection().createIndex(Indexes.ascending("lastReportedAt"),
          new IndexOptions().name("psa_play_history_expiry").expireAfter(INACTIVE_EXPIRY_DAYS, TimeUnit.DAYS));
    } catch (MongoException error) {
      LOG.warn("Could not ensure the PSA play history expiry index", error);
    }
  }

  public void recordReport(ObjectId showId, String psaName) {
    Bson show = Filters.eq("_id", showId);
    if (psaName == null) {
      collection().updateOne(Filters.and(show, Filters.exists("currentPsa")), Updates.unset("currentPsa"));
      return;
    }

    // Updating the active PSA and adding the row together deduplicates repeated
    // or concurrent reports. Keep the log separate from full Show saves.
    Document current = new Document("$literal", psaName.toLowerCase(Locale.ROOT));
    Document started = new Document("$ne", List.of(new Document("$ifNull", List.of("$currentPsa", "")), current));
    Document plays = new Document("$ifNull", List.of("$plays", List.of()));
    Document event = new Document("name", new Document("$literal", psaName)).append("reportedAt", "$$NOW");
    Document recent = new Document("$slice", List.of(
        new Document("$concatArrays", List.of(List.of(event), plays)), PsaPlayHistory.MAX_PLAYS));
    List<Bson> update = List.of(new Document("$set", new Document("currentPsa", current)
        .append("plays", new Document("$cond", List.of(started, recent, plays)))
        .append("lastReportedAt", new Document("$cond", List.of(started, "$$NOW", "$lastReportedAt")))));
    MongoCollection<Document> history = collection();
    try {
      history.updateOne(show, update, new UpdateOptions().upsert(true));
    } catch (MongoWriteException error) {
      if (error.getError().getCategory() != ErrorCategory.DUPLICATE_KEY) {
        throw error;
      }
      // A concurrent first report may have inserted this show's document.
      history.updateOne(show, update);
    }
  }
}
