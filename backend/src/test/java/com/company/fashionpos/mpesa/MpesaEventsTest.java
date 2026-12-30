package com.company.fashionpos.mpesa;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.io.IOException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

class MpesaEventsTest {
  @Test
  void disconnectedListenerIsRemovedWithoutCompletingBrokenResponse() throws Exception {
    SseEmitter emitter = mock(SseEmitter.class);
    doNothing().doThrow(new IOException("disconnected"))
        .when(emitter).send(any(SseEmitter.SseEventBuilder.class));
    MpesaEvents events = new MpesaEvents(() -> emitter, Runnable::run);
    UUID payment = UUID.randomUUID();

    events.subscribe("payment:" + payment);
    events.notifyPayment(payment);
    events.notifyPayment(payment);

    verify(emitter, times(2)).send(any(SseEmitter.SseEventBuilder.class));
    verify(emitter, never()).complete();
  }

  @Test
  void initialSendFailureDoesNotCompleteBrokenResponse() throws Exception {
    SseEmitter emitter = mock(SseEmitter.class);
    doThrow(new IOException("disconnected"))
        .when(emitter).send(any(SseEmitter.SseEventBuilder.class));
    MpesaEvents events = new MpesaEvents(() -> emitter, Runnable::run);
    UUID payment = UUID.randomUUID();

    events.subscribe("payment:" + payment);
    events.notifyPayment(payment);

    verify(emitter, times(1)).send(any(SseEmitter.SseEventBuilder.class));
    verify(emitter, never()).complete();
  }
}
