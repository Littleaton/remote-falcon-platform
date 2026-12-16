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
import com.remotefalcon.library.models.SongPlayback;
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
public class SongPlaybackRepository {
  private static final Logger LOG = Logger.getLogger(SongPlaybackRepository.class);

  @Inject
  MongoClient mongoClient;

  @ConfigProperty(name = "quarkus.mongodb.database")
  String database;

  private MongoCollection<Document> collection() {
    return mongoClient.getDatabase(database).getCollection(SongPlayback.COLLECTION);
  }

  void ensureExpiryIndex(@Observes StartupEvent event) {
    try {
      collection().createIndex(Indexes.ascending("updatedAt"),
          new IndexOptions().name("song_playback_expiry").expireAfter(2L, TimeUnit.DAYS));
    } catch (MongoException error) {
      LOG.warn("Could not ensure the song playback expiry index", error);
    }
  }

  public void recordHandoff(ObjectId showId, String song, String receipt) {
    Bson show = Filters.eq("_id", showId);
    if (receipt == null) {
      collection().updateOne(Filters.and(show, Filters.exists("handoff")), Updates.unset("handoff"));
      return;
    }

    // The queue response is a delivery attempt. Only a later playback report
    // can turn it into a play for this receipt.
    Document handoff = new Document("song", literal(song.trim().toLowerCase(Locale.ROOT)))
        .append("receipt", literal(receipt)).append("sentAt", "$$NOW");
    update(show, List.of(new Document("$set", new Document("handoff", handoff).append("updatedAt", "$$NOW"))), true);
  }

  public void recordReport(ObjectId showId, String song, boolean audienceSong) {
    Document current = literal(song.toLowerCase(Locale.ROOT));
    Document changed = new Document("$ne", List.of(new Document("$ifNull", List.of("$currentSong", "")), current));
    Document saved = new Document("$ifNull", List.of("$plays", List.of()));
    Document changes = new Document("currentSong", current).append("updatedAt", "$$NOW");

    if (audienceSong) {
      long windowMs = TimeUnit.MINUTES.toMillis(SongPlayback.HANDOFF_TIMEOUT_MINUTES);
      Document isHandoff = new Document("$and", List.of(
          new Document("$eq", List.of("$handoff.song", current)),
          new Document("$gte", List.of("$handoff.sentAt", new Document("$subtract", List.of("$$NOW", windowMs))))));
      Document play = new Document("name", literal(song)).append("reportedAt", "$$NOW")
          .append("receipt", new Document("$cond", List.of(isHandoff, "$handoff.receipt", "")));
      Document recent = new Document("$slice", List.of(
          new Document("$concatArrays", List.of(List.of(play), saved)), SongPlayback.SAVED_PLAYS));
      changes.append("plays", new Document("$cond", List.of(changed, recent, saved)));
      changes.append("handoff", new Document("$cond", List.of(changed, "$$REMOVE", "$handoff")));
    } else if (song.isEmpty()) {
      changes.append("handoff", "$$REMOVE");
    }

    // Report comparison and history write share a single atomic update. A
    // duplicate now-playing report cannot consume a receipt for a later play.
    update(Filters.eq("_id", showId), List.of(new Document("$set", changes)), audienceSong);
  }

  private void update(Bson show, List<Bson> pipeline, boolean upsert) {
    try {
      collection().updateOne(show, pipeline, new UpdateOptions().upsert(upsert));
    } catch (MongoWriteException error) {
      if (!upsert || error.getError().getCategory() != ErrorCategory.DUPLICATE_KEY) {
        throw error;
      }
      collection().updateOne(show, pipeline);
    }
  }

  private static Document literal(String value) {
    return new Document("$literal", value);
  }
}
