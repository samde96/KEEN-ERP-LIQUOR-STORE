package com.company.fashionpos.mpesa;

import java.io.IOException;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.ForkJoinPool;
import java.util.function.Supplier;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Component
public class MpesaEvents {
  private final ConcurrentHashMap<String, Set<SseEmitter>> subscribers = new ConcurrentHashMap<>();
  private final Supplier<SseEmitter> emitterFactory;
  private final Executor executor;

  public MpesaEvents() {
    this(() -> new SseEmitter(60000L), ForkJoinPool.commonPool());
  }

  MpesaEvents(Supplier<SseEmitter> emitterFactory, Executor executor) {
    this.emitterFactory = emitterFactory;
    this.executor = executor;
  }

  public SseEmitter subscribe(String topic) {
    SseEmitter emitter = emitterFactory.get();
    Set<SseEmitter> listeners = subscribers.compute(topic, (key, current) -> {
      Set<SseEmitter> next = current == null ? ConcurrentHashMap.newKeySet() : current;
      next.add(emitter);
      return next;
    });
    Runnable remove = () -> remove(topic, listeners, emitter);
    emitter.onCompletion(remove);
    emitter.onTimeout(() -> {
      remove.run();
      try { emitter.complete(); } catch (IllegalStateException ignored) { /* Already closed. */ }
    });
    emitter.onError(error -> remove.run());
    try {
      emitter.send(SseEmitter.event().name("ready").data("ready"));
    } catch (IOException | IllegalStateException error) {
      // A failed send is handled by the servlet container; completing it again can
      // dispatch an error after the response has already become unusable.
      remove.run();
    }
    return emitter;
  }

  public void notifyPayment(UUID id) { publish("payment:" + id); }
  public void notifyTill(UUID organization, UUID branch) { publish("till:" + organization + ":" + branch); }

  private void remove(String topic, Set<SseEmitter> listeners, SseEmitter emitter) {
    subscribers.computeIfPresent(topic, (key, current) -> {
      if (current != listeners) return current;
      current.remove(emitter);
      return current.isEmpty() ? null : current;
    });
  }

  private void publish(String topic) {
    Set<SseEmitter> listeners = subscribers.get(topic);
    if (listeners == null || listeners.isEmpty()) return;
    for (SseEmitter emitter : listeners) {
      executor.execute(() -> {
        try {
          emitter.send(SseEmitter.event().name("changed").data("changed"));
        } catch (IOException | IllegalStateException error) {
          remove(topic, listeners, emitter);
        }
      });
    }
  }
}
