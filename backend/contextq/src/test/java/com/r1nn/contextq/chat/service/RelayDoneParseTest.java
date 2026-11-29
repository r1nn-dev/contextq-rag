package com.r1nn.contextq.chat.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.r1nn.contextq.chat.domain.MessageStatus;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.codec.ServerSentEvent;
import tools.jackson.databind.json.JsonMapper;

/**
 * An unreadable {@code done} must still end the stream with exactly one terminal event and store
 * the answer at once (INV-06, policy §10.2). The relay routes the exception to {@link
 * RelaySession#fail}, as {@code ChatRelayService} does with {@code onErrorResume}.
 */
class RelayDoneParseTest {

  private final ChatMessageService messages = mock(ChatMessageService.class);

  @Test
  void unknownStatusAfterTokensEndsAsPartialError() {
    RelaySession session = session();
    session.handle(ServerSentEvent.builder("{\"event\":\"token\",\"t\":\"받은 답\"}").build());

    List<ServerSentEvent<String>> events = relay(session, "{\"event\":\"done\",\"status\":\"X\"}");

    assertThat(events).hasSize(1);
    assertThat(events.getFirst().data())
        .contains("\"event\":\"error\"")
        .contains("\"code\":\"AI_UNAVAILABLE\"")
        .contains("\"partial\":true");
    verify(messages).finish(eq(1L), eq(MessageStatus.PARTIAL), any());
    assertThat(session.endIfOpen()).isEmpty(); // no second terminal event
  }

  @Test
  void nonTerminalStatusWithoutTokensEndsAsFailed() {
    RelaySession session = session();

    List<ServerSentEvent<String>> events =
        relay(session, "{\"event\":\"done\",\"status\":\"STREAMING\"}");

    assertThat(events).hasSize(1);
    assertThat(events.getFirst().data()).contains("\"partial\":false");
    verify(messages).finish(eq(1L), eq(MessageStatus.FAILED), any());
  }

  /** Mirrors {@code concatMapIterable(session::handle).onErrorResume(session::fail)}. */
  private static List<ServerSentEvent<String>> relay(RelaySession session, String done) {
    ServerSentEvent<String> event = ServerSentEvent.builder(done).build();
    assertThatThrownBy(() -> session.handle(event)).isInstanceOf(IllegalArgumentException.class);
    return session.fail(new IllegalArgumentException("unreadable done"));
  }

  private RelaySession session() {
    return new RelaySession(
        new MemberAnswerRecorder(messages, new PersistFailureRegistry(), 9L, 1L, "req"),
        JsonMapper.builder().build(),
        "req",
        "langchain_v03");
  }
}
