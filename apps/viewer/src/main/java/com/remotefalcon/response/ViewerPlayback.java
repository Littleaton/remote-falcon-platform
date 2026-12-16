package com.remotefalcon.response;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.List;

@Getter
@AllArgsConstructor
public class ViewerPlayback {
  private final List<Song> recentlyPlayed;
  private final RequestStatus request;

  @Getter
  @AllArgsConstructor
  public static class Song {
    private final String name;
    private final String displayName;
    private final String artist;
  }

  public enum Phase {
    QUEUED, SENT, PLAYING, PLAYED, UNCONFIRMED
  }

  @Getter
  @AllArgsConstructor
  public static class RequestStatus {
    private final Phase phase;
    private final Integer requestsAhead;
  }
}
