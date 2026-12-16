package com.remotefalcon.library.models;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.ToString;
import org.eclipse.microprofile.graphql.Ignore;
import org.eclipse.microprofile.graphql.Type;

@Type
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Request {
    private Sequence sequence;
    private Integer position;
    private String viewerRequested;
    private Boolean ownerRequested;
    @Ignore
    @JsonIgnore
    @ToString.Exclude
    private String queueRequesterKey;
    @Ignore
    @JsonIgnore
    @ToString.Exclude
    private String playbackReceipt;
}
