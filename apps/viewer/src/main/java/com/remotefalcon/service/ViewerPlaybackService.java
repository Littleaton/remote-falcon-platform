package com.remotefalcon.service;

import com.mongodb.MongoException;
import com.mongodb.client.MongoClient;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Projections;
import com.remotefalcon.library.models.Request;
import com.remotefalcon.library.models.Sequence;
import com.remotefalcon.library.models.SongPlayback;
import com.remotefalcon.library.quarkus.entity.Show;
import com.remotefalcon.library.util.PluginQueueHelper;
import com.remotefalcon.repository.ShowRepository;
import com.remotefalcon.response.ViewerPlayback;
import com.remotefalcon.response.ViewerPlayback.Phase;
import com.remotefalcon.response.ViewerPlayback.RequestStatus;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.apache.commons.lang3.StringUtils;
import org.bson.Document;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

@ApplicationScoped
public class ViewerPlaybackService {
  private static final Logger LOG = Logger.getLogger(ViewerPlaybackService.class);
  private static final int DISPLAY_LIMIT = 5;

  @Inject
  MongoClient mongoClient;

  @Inject
  ShowRepository showRepository;

  @ConfigProperty(name = "quarkus.mongodb.database")
  String database;

  public ViewerPlayback forViewer(Show show, String receipt) {
    if (show == null || show.id == null) return null;

    try {
      Document playback = mongoClient.getDatabase(database).getCollection(SongPlayback.COLLECTION)
          .find(new Document("_id", show.id)).first();
      List<Sequence> catalog = show.getSequences();
      if (playback != null && playback.containsKey("plays")
          && show.getSequenceGroups() != null && !show.getSequenceGroups().isEmpty()) {
        // The public request catalog collapses groups to a single row. Read
        // only the display fields necessary to identify the actual tracks.
        Show fullCatalog = showRepository.mongoCollection().find(Filters.eq("_id", show.id))
            .projection(Projections.include("sequences.name", "sequences.displayName", "sequences.artist",
                "sequences.active", "sequences.visible")).first();
        if (fullCatalog != null) catalog = fullCatalog.getSequences();
      }
      return describe(show, catalog, playback, receipt, Instant.now());
    } catch (MongoException error) {
      // The now-playing card and requests still work if this extra read fails.
      LOG.debug("Could not load song playback for the viewer", error);
      return null;
    }
  }

  private ViewerPlayback describe(Show show, List<Sequence> catalog, Document playback, String receipt, Instant now) {
    List<Document> plays = playback == null ? List.of() : playback.getList("plays", Document.class, List.of());
    boolean firstIsPlaying = !plays.isEmpty() && playback != null
        && StringUtils.equalsIgnoreCase(playback.getString("currentSong"), plays.getFirst().getString("name"));
    Instant cutoff = now.minus(SongPlayback.RECENT_HOURS, ChronoUnit.HOURS);

    // Resolve through the current viewer-visible catalog. Hidden sequences,
    // PSAs and lead-ins never get surfaced by the historical list.
    Map<String, Sequence> visible = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
    for (Sequence sequence : catalog == null ? List.<Sequence>of() : catalog) {
      if (sequence != null && sequence.getName() != null && Boolean.TRUE.equals(sequence.getActive())
          && !Boolean.FALSE.equals(sequence.getVisible())) {
        visible.putIfAbsent(sequence.getName(), sequence);
      }
    }

    List<ViewerPlayback.Song> recent = new ArrayList<>();
    for (int i = firstIsPlaying ? 1 : 0; i < plays.size() && recent.size() < DISPLAY_LIMIT; i++) {
      Document play = plays.get(i);
      String name = play.getString("name");
      Sequence sequence = name == null ? null : visible.get(name);
      if (sequence != null && PluginQueueHelper.isSongLike(show, name) && isAtOrAfter(play, "reportedAt", cutoff)) {
        recent.add(new ViewerPlayback.Song(sequence.getName(), sequence.getDisplayName(), sequence.getArtist()));
      }
    }
    Document handoff = playback == null ? null : playback.get("handoff", Document.class);
    return new ViewerPlayback(recent, requestStatus(show, receipt, plays, firstIsPlaying, handoff, now, cutoff));
  }

  private RequestStatus requestStatus(Show show, String receipt, List<Document> plays, boolean firstIsPlaying,
      Document handoff, Instant now, Instant cutoff) {
    if (StringUtils.isBlank(receipt)) return null;

    List<Request> queue = show.getRequests() == null ? List.of() : show.getRequests().stream()
        .filter(request -> request != null && request.getSequence() != null)
        .filter(request -> PluginQueueHelper.isSongLike(show, request.getSequence().getName()))
        .sorted(Comparator.comparing(Request::getPosition, Comparator.nullsLast(Integer::compareTo)))
        .toList();
    for (int i = 0; i < queue.size(); i++) {
      if (receipt.equals(queue.get(i).getPlaybackReceipt())) return new RequestStatus(Phase.QUEUED, i);
    }
    for (int i = 0; i < plays.size(); i++) {
      Document play = plays.get(i);
      if (receipt.equals(play.getString("receipt")) && isAtOrAfter(play, "reportedAt", cutoff)) {
        return new RequestStatus(i == 0 && firstIsPlaying ? Phase.PLAYING : Phase.PLAYED, null);
      }
    }
    if (handoff != null && receipt.equals(handoff.getString("receipt"))
        && isAtOrAfter(handoff, "sentAt", now.minus(SongPlayback.HANDOFF_TIMEOUT_MINUTES, ChronoUnit.MINUTES))) {
      return new RequestStatus(Phase.SENT, null);
    }
    return new RequestStatus(Phase.UNCONFIRMED, null);
  }

  private static boolean isAtOrAfter(Document item, String field, Instant cutoff) {
    Date time = item.getDate(field);
    return time != null && !time.toInstant().isBefore(cutoff);
  }
}
